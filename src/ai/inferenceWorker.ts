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

const EXECUTION_PROVIDERS: ort.InferenceSession.ExecutionProviderConfig[] = ['webgpu', 'wasm'];

/** Cache so the same model is only loaded once. */
const sessionCache = new Map<string, Promise<ort.InferenceSession>>();

async function createSession(
  modelId: string,
  onProgress?: ModelProgress,
): Promise<ort.InferenceSession> {
  const bytes = await ensureModel(modelId, onProgress);
  try {
    // A copy: with the proxy worker the buffer may be transferred, and the fallback needs it intact.
    return await ort.InferenceSession.create(bytes.slice(), {
      executionProviders: EXECUTION_PROVIDERS,
      graphOptimizationLevel: 'all',
    });
  } catch (gpuErr) {
    // WebGPU unavailable or model incompatible — fall back to WASM-only.
    console.warn('[inferenceWorker] WebGPU failed, retrying with WASM:', gpuErr);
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
  return session.run(feeds);
}

/**
 * Build a float32 Tensor from a plain array, for convenience.
 */
export function float32Tensor(data: Float32Array | number[], dims: number[]): ort.Tensor {
  const arr = data instanceof Float32Array ? data : new Float32Array(data);
  return new ort.Tensor('float32', arr, dims);
}

/** Clear the session cache (useful in tests). */
export function clearSessionCache(): void {
  sessionCache.clear();
}
