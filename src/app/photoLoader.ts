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
  async open(file: File): Promise<void> {
    this.opened += 1;
    await this.load(file, `photo-${this.opened}`);
  }

  /** Cancels any load and shuts the decoder down. A later `open` starts a new one. */
  dispose(): void {
    this.inFlight?.abort();
    this.inFlight = null;
    this.decoder?.dispose();
    this.decoder = null;
  }

  private async load(file: File, key: string): Promise<void> {
    this.inFlight?.abort();
    const controller = new AbortController();
    this.inFlight = controller;
    const generation = ++this.generation;
    this.decoder ??= this.deps.createDecoder();

    const { bitmap: decoded } = await this.decoder.decode(file, controller.signal);
    let bitmap = decoded;
    try {
      bitmap = await this.fitToGpu(decoded);
      if (generation !== this.generation) {
        throw new DecodeError('aborted', file.name, 'A newer photo was opened.');
      }
      // Upload first: if the GPU rejects it, the previous photo stays current.
      this.renderer?.setImage(key, bitmap);
      this.current = { file, key };
      this.deps.onImageSize({ width: bitmap.width, height: bitmap.height });
    } finally {
      // The GPU now holds its own copy; the File is enough to reload later.
      bitmap.close();
      decoded.close();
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
