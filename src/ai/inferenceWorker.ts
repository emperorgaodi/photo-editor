/**
 * Thin onnxruntime-web wrapper (issue #47, ADR-005).
 *
 * Lazy-loads the ONNX runtime and creates an InferenceSession on first use.
 * Tries WebGPU EP (GPU-accelerated) and falls back to WASM if unavailable
 * or if creation fails.  Models live in public/models/ as .onnx files.
 */
import * as ort from 'onnxruntime-web';

export type { Tensor } from 'onnxruntime-web';

// Dev: Vite serves node_modules directly. Prod: Vite copies the WASM files to /ort/ (see vite.config.ts).
ort.env.wasm.wasmPaths = import.meta.env.DEV ? '/node_modules/onnxruntime-web/dist/' : '/ort/';

const EXECUTION_PROVIDERS: ort.InferenceSession.ExecutionProviderConfig[] = [
  'webgpu',
  'wasm',
];

/** Cache so the same model path is only loaded once. */
const sessionCache = new Map<string, Promise<ort.InferenceSession>>();

/**
 * Load (or return cached) InferenceSession for the given model path.
 *
 * @param modelPath  URL relative to origin, e.g. `/models/denoise.onnx`.
 */
export function loadSession(modelPath: string): Promise<ort.InferenceSession> {
  let pending = sessionCache.get(modelPath);
  if (!pending) {
    pending = ort.InferenceSession.create(modelPath, {
      executionProviders: EXECUTION_PROVIDERS,
      graphOptimizationLevel: 'all',
    }).catch(async (gpuErr) => {
      // WebGPU unavailable or model incompatible — fall back to WASM-only.
      console.warn('[inferenceWorker] WebGPU failed, retrying with WASM:', gpuErr);
      return ort.InferenceSession.create(modelPath, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
    });
    sessionCache.set(modelPath, pending);
  }
  return pending;
}

/**
 * Run an ONNX model with the given named feeds.
 *
 * @param modelPath  Path as for {@link loadSession}.
 * @param feeds      Named input tensors.
 * @returns          Named output tensors.
 */
export async function runInference(
  modelPath: string,
  feeds: Record<string, ort.Tensor>,
): Promise<ort.InferenceSession.OnnxValueMapType> {
  const session = await loadSession(modelPath);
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
