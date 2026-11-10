/**
 * Thin onnxruntime-web wrapper (issue #47, ADR-005).
 *
 * Lazy-loads the ONNX runtime and creates an InferenceSession on first use, from
 * the verified model bytes `ai/models` fetched and cached. Tries the WebGPU EP
 * (GPU-accelerated) and falls back to WASM if it is unavailable or creation fails.
 * Models are identified by their id in `MODELS`, not by a path.
 */
import * as ort from 'onnxruntime-web';
import { ensureModel, type ModelProgress } from '@/ai/models';

export type { Tensor } from 'onnxruntime-web';

// Dev: Vite serves node_modules directly. Prod: Vite copies the WASM files to /ort/ (see vite.config.ts).
ort.env.wasm.wasmPaths = import.meta.env.DEV ? '/node_modules/onnxruntime-web/dist/' : '/ort/';
// Run the WASM execution provider in onnxruntime's own worker so inference does not freeze the page.
ort.env.wasm.proxy = true;
// One thread: the multi-threaded WASM pool never finishes starting in the production build
// (init hangs; found by running the built app), and it needs cross-origin isolation anyway.
// ponytail: single-threaded WASM is slower; revisit threads once the hang is understood.
ort.env.wasm.numThreads = 1;

const EXECUTION_PROVIDERS: ort.InferenceSession.ExecutionProviderConfig[] = ['webgpu', 'wasm'];

/** Cache so the same model is only loaded once. */
const sessionCache = new Map<string, Promise<ort.InferenceSession>>();

/** Models the GPU could not run (it failed on creation or on a run): they stay on WASM. */
const wasmOnly = new Set<string>();

async function createSession(
  modelId: string,
  onProgress?: ModelProgress,
): Promise<ort.InferenceSession> {
  const bytes = await ensureModel(modelId, onProgress);
  try {
    // A copy: with the proxy worker the buffer may be transferred, and the fallback needs it intact.
    return await ort.InferenceSession.create(bytes.slice(), {
      executionProviders: wasmOnly.has(modelId) ? ['wasm'] : EXECUTION_PROVIDERS,
      graphOptimizationLevel: 'all',
    });
  } catch (gpuErr) {
    // WebGPU unavailable or model incompatible — fall back to WASM-only.
    console.warn('[inferenceWorker] WebGPU failed, retrying with WASM:', gpuErr);
    wasmOnly.add(modelId);
    return ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }
}

/**
 * Load (or return the cached) InferenceSession for a registered model.
 *
 * @param modelId  Id in `MODELS` (see `ai/models`), e.g. `u2netp`.
 * @param onProgress  Download progress, reported only when the model is fetched.
 * @throws {ModelNotAvailableError | ModelIntegrityError} From `ensureModel`.
 */
export function loadSession(
  modelId: string,
  onProgress?: ModelProgress,
): Promise<ort.InferenceSession> {
  let pending = sessionCache.get(modelId);
  if (!pending) {
    pending = createSession(modelId, onProgress).catch((error: unknown) => {
      // Don't remember a failure: the model may be added, or the network back, later.
      sessionCache.delete(modelId);
      throw error;
    });
    sessionCache.set(modelId, pending);
  }
  return pending;
}

/**
 * Run an ONNX model with the given named feeds.
 *
 * @param modelId  Id as for {@link loadSession}.
 * @param feeds    Named input tensors.
 * @returns        Named output tensors.
 */
export async function runInference(
  modelId: string,
  feeds: Record<string, ort.Tensor>,
): Promise<ort.InferenceSession.OnnxValueMapType> {
  const session = await loadSession(modelId);
  try {
    // The runtime may transfer (detach) the input buffers; a copy keeps the originals for a retry.
    return await session.run(wasmOnly.has(modelId) ? feeds : cloneFeeds(feeds));
  } catch (error) {
    // WebGPU can build a session yet lack a kernel the model needs (e.g. MaxPool ceil_mode),
    // which only shows when it runs. Rebuild on WASM once and retry.
    if (wasmOnly.has(modelId)) throw error;
    console.warn('[inferenceWorker] WebGPU run failed, retrying with WASM:', error);
    wasmOnly.add(modelId);
    sessionCache.delete(modelId);
    return (await loadSession(modelId)).run(feeds);
  }
}

function cloneFeeds(feeds: Record<string, ort.Tensor>): Record<string, ort.Tensor> {
  const copy: Record<string, ort.Tensor> = {};
  for (const [name, tensor] of Object.entries(feeds)) {
    const data = tensor.data;
    copy[name] = ArrayBuffer.isView(data)
      ? new ort.Tensor(tensor.type, (data as Float32Array).slice(), tensor.dims)
      : tensor;
  }
  return copy;
}

/**
 * Build a float32 Tensor from a plain array, for convenience.
 */
export function float32Tensor(data: Float32Array | number[], dims: number[]): ort.Tensor {
  const arr = data instanceof Float32Array ? data : new Float32Array(data);
  return new ort.Tensor('float32', arr, dims);
}

/** Build a uint8 Tensor (image bytes, masks) from a Uint8Array. */
export function uint8Tensor(data: Uint8Array, dims: number[]): ort.Tensor {
  return new ort.Tensor('uint8', data, dims);
}

/** Clear the session cache (useful in tests). */
export function clearSessionCache(): void {
  sessionCache.clear();
  wasmOnly.clear();
}
