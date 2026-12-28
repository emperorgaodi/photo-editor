/**
 * Gets a photo onto the GPU: decode off-thread, shrink to the GPU's texture
 * limit if needed, upload, and report the size.
 *
 * Keeps the `File`, not the decoded pixels. When a new renderer appears (context
 * restored, or the Develop module remounted) the photo is decoded again instead
 * of holding a second full-size copy in memory for a rare event.
 */
import type { Renderer } from '@/engine/renderer';
import type { Size } from '@/engine/view';
import { DecodeError } from '@/io/decodeImage';
import type { Decoder } from '@/io/decoder';
import type { RasterPatch } from '@/edits/patch';
import { composeSource, prunePatchCache } from '@/app/patchCompositor';

/** The part of the renderer the loader uses. */
export type PhotoRenderer = Pick<Renderer, 'setImage' | 'capabilities'>;

export interface PhotoLoaderDeps {
  /** Called lazily, and again after `dispose`, so a remounted app gets a live decoder. */
  createDecoder: () => Pick<Decoder, 'decode' | 'dispose'>;
  /** Receives the displayed photo's size in uploaded pixels. */
  onImageSize: (size: Size) => void;
  /** A photo could not be re-shown on a new renderer. */
  onReloadError?: (error: unknown) => void;
  /** Resizes a bitmap. Defaults to the browser's high-quality `createImageBitmap` resize. */
  resizeBitmap?: (bitmap: ImageBitmap, size: Size) => Promise<ImageBitmap>;
}

/** Largest size with the same aspect ratio whose sides fit within `maxSide`. */
export function fitWithin(size: Size, maxSide: number): Size {
  const scale = Math.min(1, maxSide / size.width, maxSide / size.height);
  return {
    width: Math.max(1, Math.floor(size.width * scale)),
    height: Math.max(1, Math.floor(size.height * scale)),
  };
}

/** Whether an error only means "a newer photo was opened instead". */
export function isSuperseded(error: unknown): boolean {
  return error instanceof DecodeError && error.code === 'aborted';
}

function resizeWithBrowser(bitmap: ImageBitmap, size: Size): Promise<ImageBitmap> {
  return createImageBitmap(bitmap, {
    resizeWidth: size.width,
    resizeHeight: size.height,
    resizeQuality: 'high',
  });
}

export class PhotoLoader {
  private decoder: Pick<Decoder, 'decode' | 'dispose'> | null = null;
  private renderer: PhotoRenderer | null = null;
  private current: { file: File; key: string } | null = null;
  private inFlight: AbortController | null = null;
  private generation = 0;
  private opened = 0;
  private lastUserQual: number | undefined = undefined;
  /** The GPU-fitted, UNpatched base bitmap, kept so patches can be re-composited. */
  private base: ImageBitmap | null = null;
  /** Content-aware-fill patches currently baked onto the shown source. */
  private patches: readonly RasterPatch[] = [];
  /** Bumped per compose so the renderer re-converts the source. */
  private patchGeneration = 0;

  constructor(private readonly deps: PhotoLoaderDeps) {}

  /**
   * Connects (or, with `null`, disconnects) the renderer. A newly connected
   * renderer is given the current photo. Pre-bound so it can be passed as a callback.
   */
  readonly attachRenderer = (renderer: PhotoRenderer | null): void => {
    this.renderer = renderer;
    const current = this.current;
    if (!renderer || !current) return;
    this.load(current.file, current.key).catch((error: unknown) => {
      if (!isSuperseded(error)) this.deps.onReloadError?.(error);
    });
  };

  /**
   * Opens a photo. Opening another before this finishes cancels this one.
   *
   * @throws {DecodeError} If the file cannot be decoded; code `aborted` if superseded.
   * @throws {TextureTooLargeError} If the GPU rejects the upload.
   */
  async open(file: File, userQual?: number): Promise<void> {
    this.lastUserQual = userQual;
    this.opened += 1;
    // A new photo starts unpatched; the caller applies its stored patches via
    // `setPatches` once the edits load.
    this.patches = [];
    await this.load(file, `photo-${this.opened}`);
  }

  /**
   * Re-decodes the current photo (e.g. after a demosaic quality change).
   * No-op if no photo is loaded.
   */
  async reopen(userQual?: number): Promise<void> {
    if (!this.current) return;
    if (userQual !== undefined) this.lastUserQual = userQual;
    // A new key, or the renderer takes the new pixels for the ones it already has.
    this.opened += 1;
    await this.load(this.current.file, `photo-${this.opened}`);
  }

  /**
   * Bakes `patches` (content-aware fill) onto the current base and re-uploads, so
   * export and the histogram — which read the renderer's source — include them.
   * No-op until a photo is loaded; the newest call wins if several race.
   */
  readonly setPatches = async (patches: readonly RasterPatch[]): Promise<void> => {
    this.patches = patches;
    prunePatchCache(patches.map((p) => p.id));
    const base = this.base;
    const renderer = this.renderer;
    const current = this.current;
    if (!base || !renderer || !current) return;
    const generation = ++this.patchGeneration;
    const composited = await composeSource(base, patches);
    if (generation !== this.patchGeneration) {
      if (composited !== base) composited.close();
      return;
    }
    try {
      renderer.setImage(`${current.key}#p${generation}`, composited);
    } finally {
      if (composited !== base) composited.close();
    }
  };

  /**
   * The current source pixels (base with patches baked in) as ImageData, for
   * content-aware fill to sample and inpaint. Null until a photo is loaded.
   */
  async getSourcePixels(): Promise<ImageData | null> {
    const base = this.base;
    if (!base) return null;
    // Compose base + existing patches so successive fills stack correctly.
    const composited = await composeSource(base, this.patches);
    const canvas = document.createElement('canvas');
    canvas.width = composited.width;
    canvas.height = composited.height;
    const ctx = canvas.getContext('2d');
    try {
      if (!ctx) return null;
      ctx.drawImage(composited, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    } finally {
      if (composited !== base) composited.close();
    }
  }

  /** Cancels any load and shuts the decoder down. A later `open` starts a new one. */
  dispose(): void {
    this.inFlight?.abort();
    this.inFlight = null;
    this.decoder?.dispose();
    this.decoder = null;
    this.base?.close();
    this.base = null;
  }

  private async load(file: File, key: string): Promise<void> {
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;
    const generation = ++this.generation;
    this.decoder ??= this.deps.createDecoder();

    const { bitmap: decoded } = await this.decoder.decode(
      file,
      controller.signal,
      this.lastUserQual,
    );
    const fitted = await this.fitToGpu(decoded);
    // Bake any current patches onto the base before upload (fill parity for export).
    const composited = await composeSource(fitted, this.patches);
    try {
      if (generation !== this.generation) {
        throw new DecodeError('aborted', file.name, 'A newer photo was opened.');
      }
      // Upload first: if the GPU rejects it, the previous photo stays current.
      this.renderer?.setImage(key, composited);
      this.current = { file, key };
      // Retain the unpatched base so patches can be re-composited later.
      if (this.base && this.base !== fitted) this.base.close();
      this.base = fitted;
      this.deps.onImageSize({ width: composited.width, height: composited.height });
    } finally {
      // The GPU holds its own copy; keep only the retained base for re-composites.
      if (composited !== fitted) composited.close();
      if (decoded !== fitted) decoded.close();
      if (this.base !== fitted) fitted.close(); // not retained (e.g. superseded)
      if (this.inFlight === controller) this.inFlight = null;
    }
  }

  private async fitToGpu(bitmap: ImageBitmap): Promise<ImageBitmap> {
    const maxSide = this.renderer?.capabilities?.maxTextureSize;
    if (!maxSide) return bitmap;
    const target = fitWithin(bitmap, maxSide);
    if (target.width === bitmap.width && target.height === bitmap.height) return bitmap;
    return (this.deps.resizeBitmap ?? resizeWithBrowser)(bitmap, target);
  }
}
