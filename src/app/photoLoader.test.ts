// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';
import { fitWithin, isSuperseded, PhotoLoader, type PhotoRenderer } from '@/app/photoLoader';
import { DecodeError, type DecodedImage } from '@/io/decodeImage';

function fakeBitmap(width = 60, height = 40): ImageBitmap {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap;
}

function fakeRenderer(maxTextureSize = 16384) {
  return {
    setImage: vi.fn(),
    capabilities: {
      maxTextureSize,
      hasFloatRenderTargets: true,
      renderFormat: 'rgba16f' as const,
      isP3: false,
    },
  } satisfies PhotoRenderer;
}

/** A decoder whose results the test releases explicitly, honouring abort signals. */
function controllableDecoder() {
  const pending: Array<(image: DecodedImage) => void> = [];
  const decoder = {
    decode: vi.fn(
      (file: File, signal?: AbortSignal) =>
        new Promise<DecodedImage>((resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new DecodeError('aborted', file.name, 'Decoding was cancelled.')),
          );
          pending.push(resolve);
        }),
    ),
    dispose: vi.fn(),
  };
  const finish = async (index: number, bitmap = fakeBitmap()) => {
    pending[index]?.({ bitmap, width: bitmap.width, height: bitmap.height, format: 'jpeg' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return bitmap;
  };
  return { decoder, finish };
}

function setup(renderer: ReturnType<typeof fakeRenderer> | null = fakeRenderer()) {
  const { decoder, finish } = controllableDecoder();
  const onImageSize = vi.fn();
  const createDecoder = vi.fn(() => decoder);
  const loader = new PhotoLoader({ createDecoder, onImageSize });
  loader.attachRenderer(renderer);
  return { loader, decoder, finish, onImageSize, createDecoder, renderer };
}

const photo = (name = 'photo.jpg') => new File(['x'], name);

describe('PhotoLoader', () => {
  test('decodes, uploads and reports the size, then frees the decoded pixels', async () => {
    const { loader, finish, onImageSize, renderer } = setup();

    const opening = loader.open(photo());
    const bitmap = await finish(0);
    await opening;

    expect(renderer?.setImage).toHaveBeenCalledWith('photo-1', bitmap);
    expect(onImageSize).toHaveBeenCalledWith({ width: 60, height: 40 });
    // The fitted base is now retained so content-aware-fill patches can be
    // re-composited onto it; it is freed on the next load or on dispose.
    expect(bitmap.close).not.toHaveBeenCalled();
  });

  test('creates the decoder only when the first photo is opened', async () => {
    const { loader, createDecoder, finish } = setup();
    expect(createDecoder).not.toHaveBeenCalled();

    const opening = loader.open(photo());
    await finish(0);
    await opening;

    expect(createDecoder).toHaveBeenCalledOnce();
  });

  test('opening a second photo cancels the first, and only the second is shown', async () => {
    const { loader, finish, renderer } = setup();

    const first = loader.open(photo('first.jpg'));
    const second = loader.open(photo('second.jpg'));
    await expect(first).rejects.toSatisfy(isSuperseded);
    const shown = await finish(1);
    await second;

    expect(renderer?.setImage).toHaveBeenCalledOnce();
    expect(renderer?.setImage).toHaveBeenCalledWith('photo-2', shown);
  });

  test('a decode failure leaves the current photo untouched', async () => {
    const { loader, decoder, onImageSize, renderer } = setup();
    decoder.decode.mockRejectedValueOnce(
      new DecodeError('unsupported-format', 'notes.jpg', 'Unsupported file type.'),
    );

    await expect(loader.open(photo('notes.jpg'))).rejects.toMatchObject({
      code: 'unsupported-format',
    });

    expect(renderer?.setImage).not.toHaveBeenCalled();
    expect(onImageSize).not.toHaveBeenCalled();
  });

  test('shrinks photos larger than the GPU texture limit, keeping the aspect ratio', async () => {
    const resized = fakeBitmap(4096, 2730);
    const resizeBitmap = vi.fn().mockResolvedValue(resized);
    const { decoder, finish } = controllableDecoder();
    const renderer = fakeRenderer(4096);
    const loader = new PhotoLoader({
      createDecoder: () => decoder,
      onImageSize: vi.fn(),
      resizeBitmap,
    });
    loader.attachRenderer(renderer);

    const opening = loader.open(photo());
    const original = await finish(0, fakeBitmap(6000, 4000));
    await opening;

    expect(resizeBitmap).toHaveBeenCalledWith(original, { width: 4096, height: 2730 });
    expect(renderer.setImage).toHaveBeenCalledWith('photo-1', resized);
    expect(original.close).toHaveBeenCalled();
    // The resized bitmap is the retained base now, so it is not freed here.
    expect(resized.close).not.toHaveBeenCalled();
  });

  test('a newly attached renderer is given the current photo again', async () => {
    const { loader, finish, decoder } = setup();
    const file = photo();
    const opening = loader.open(file);
    await finish(0);
    await opening;

    const replacement = fakeRenderer();
    loader.attachRenderer(replacement);
    const reloaded = await finish(1);

    expect(decoder.decode).toHaveBeenLastCalledWith(file, expect.any(AbortSignal), undefined);
    expect(replacement.setImage).toHaveBeenCalledWith('photo-1', reloaded);
  });

  test('a photo opened before the canvas exists is shown once the renderer attaches', async () => {
    const { loader, finish, onImageSize } = setup(null);

    const opening = loader.open(photo());
    await finish(0);
    await opening;
    expect(onImageSize).toHaveBeenCalledOnce();

    const renderer = fakeRenderer();
    loader.attachRenderer(renderer);
    await finish(1);
    expect(renderer.setImage).toHaveBeenCalledWith('photo-1', expect.anything());
  });

  test('dispose shuts the decoder down, and a later open starts a fresh one', async () => {
    const { loader, decoder, createDecoder, finish } = setup();
    const opening = loader.open(photo());
    await finish(0);
    await opening;

    loader.dispose();
    expect(decoder.dispose).toHaveBeenCalledOnce();

    const reopening = loader.open(photo());
    await finish(1);
    await reopening;
    expect(createDecoder).toHaveBeenCalledTimes(2);
  });
});

describe('fitWithin', () => {
  test('leaves sizes within the limit alone', () => {
    expect(fitWithin({ width: 4000, height: 3000 }, 16384)).toEqual({ width: 4000, height: 3000 });
  });

  test('scales the longer side down to the limit', () => {
    expect(fitWithin({ width: 6000, height: 4000 }, 4096)).toEqual({ width: 4096, height: 2730 });
    expect(fitWithin({ width: 3000, height: 9000 }, 4096)).toEqual({ width: 1365, height: 4096 });
  });

  test('never produces a zero-sized side', () => {
    expect(fitWithin({ width: 100000, height: 1 }, 4096)).toEqual({ width: 4096, height: 1 });
  });
});
