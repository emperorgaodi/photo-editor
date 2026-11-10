/**
 * Registry and loader for the bundled ONNX models (ADR-005).
 *
 * Models are small, permissively licensed files committed under `public/models/`.
 * `ensureModel` fetches one the first time it is needed, checks its SHA-256, keeps
 * the verified bytes in Cache Storage (so later loads, and offline use, skip the
 * network) and reports download progress. Framework-free.
 *
 * Add a model by dropping the file in `public/models/` and registering it in
 * `MODELS` with its real size and checksum.
 */

/** One bundled model. */
export interface ModelSpec {
  /** Short stable id callers use, e.g. 'u2netp'. */
  id: string;
  /** File name under `/models/`. */
  file: string;
  sizeBytes: number;
  /** Lowercase hex SHA-256 of the file. May be empty only while a model is being added. */
  sha256: string;
  license: string;
}

/**
 * Every model this build ships. Tensor contracts and sources: `public/models/MODELS.md`.
 *
 * - u2netp: input `input.1` f32 [1,3,320,320] (ImageNet-normalised); use output `1959`
 *   [1,1,320,320] (fused probability map).
 * - depth-anything-v2-small: input `pixel_values` f32 [1,3,H,W] (H, W multiples of 14, ImageNet-
 *   normalised); output `predicted_depth` (larger = nearer).
 * - migan: inputs `image` u8 [1,3,H,W], `mask` u8 [1,1,H,W]; output `result` u8 [1,3,H,W].
 */
export const MODELS: Record<string, ModelSpec> = {
  u2netp: {
    id: 'u2netp',
    file: 'u2netp.onnx',
    sizeBytes: 4574861,
    sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
    license: 'Apache-2.0',
  },
  'depth-anything-v2-small': {
    id: 'depth-anything-v2-small',
    file: 'depth-anything-v2-small-int8.onnx',
    sizeBytes: 27258801,
    sha256: '01aa7a23de3f4a0ee1a2bb9997e6918104c85a9f95dea46d27b9b3fb0c6b9001',
    license: 'Apache-2.0',
  },
  migan: {
    id: 'migan',
    file: 'migan_pipeline_v2.onnx',
    sizeBytes: 28079181,
    sha256: '6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b',
    license: 'MIT',
  },
};

/** The model is not part of this build, or could not be fetched. */
export class ModelNotAvailableError extends Error {
  override readonly name = 'ModelNotAvailableError';
}

/** The model downloaded but does not match its checksum. */
export class ModelIntegrityError extends Error {
  override readonly name = 'ModelIntegrityError';
}

/** Called with bytes received so far and the expected total. */
export type ModelProgress = (done: number, total: number) => void;

const CACHE_NAME = 'lumina-models-v1';
const MODELS_DIR = '/models/';

/** Concurrent callers for the same model share one download. */
const inflight = new Map<string, Promise<Uint8Array>>();

/**
 * The verified bytes of model `id`, from Cache Storage if present, else downloaded.
 *
 * @throws {ModelNotAvailableError} Unknown id, missing file, or a network failure.
 * @throws {ModelIntegrityError} The download does not match the registered checksum.
 */
export function ensureModel(id: string, onProgress?: ModelProgress): Promise<Uint8Array> {
  let pending = inflight.get(id);
  if (!pending) {
    pending = load(id, onProgress).finally(() => inflight.delete(id));
    inflight.set(id, pending);
  }
  return pending;
}

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME);
  } catch {
    return null; // e.g. storage blocked: models still work, just without a local copy
  }
}

async function load(id: string, onProgress?: ModelProgress): Promise<Uint8Array> {
  const spec = MODELS[id];
  if (!spec) throw new ModelNotAvailableError(`The "${id}" model is not part of this build.`);
  const url = `${MODELS_DIR}${spec.file}`;
  // Keyed by checksum so a replaced model never reads the old entry.
  const cacheKey = spec.sha256 ? `${url}?sha256=${spec.sha256}` : url;

  const cache = await openCache();
  const hit = await cache?.match(cacheKey);
  if (hit) {
    const bytes = new Uint8Array(await hit.arrayBuffer());
    onProgress?.(bytes.length, bytes.length);
    return bytes;
  }

  const bytes = await download(spec, url, onProgress);
  await verify(spec, bytes);
  try {
    await cache?.put(cacheKey, new Response(bytes as BodyInit));
  } catch {
    // A full or blocked cache only costs a re-download next time.
  }
  return bytes;
}

async function download(
  spec: ModelSpec,
  url: string,
  onProgress?: ModelProgress,
): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ModelNotAvailableError(`Could not download the ${spec.id} model (${reason}).`);
  }
  if (!response.ok) {
    throw new ModelNotAvailableError(
      `The ${spec.id} model is not available (HTTP ${response.status}).`,
    );
  }
  // A missing file on a single-page app usually comes back as the HTML shell with status 200.
  if ((response.headers.get('content-type') ?? '').includes('text/html')) {
    throw new ModelNotAvailableError(`The ${spec.id} model file is missing from this build.`);
  }

  const total = Number(response.headers.get('content-length')) || spec.sizeBytes;
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onProgress?.(bytes.length, bytes.length);
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, total);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function verify(spec: ModelSpec, bytes: Uint8Array): Promise<void> {
  if (!spec.sha256) return;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== spec.sha256.toLowerCase()) {
    throw new ModelIntegrityError(
      `The downloaded ${spec.id} model is corrupt (checksum mismatch). Reload and try again.`,
    );
  }
}
