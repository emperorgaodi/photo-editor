/**
 * On-device face detection for culling (M6). Lazily loads a small face model
 * (@vladmandic/face-api: tiny detector + 68 landmarks + expressions) and turns a
 * photo into a `FaceSummary` (face count, least-open eye, best smile). The pure
 * signal maths live in `edits/faceAnalysis`; this file only runs the model.
 *
 * Weights are fetched once from a CDN (`MODEL_URL`) and cached by the browser.
 * ponytail: to be fully offline, copy the package's `model/` dir into `public/`
 * and point `MODEL_URL` at it — the code is otherwise unchanged.
 */
import type * as FaceApiNs from '@vladmandic/face-api';
import {
  eyeAspectRatio,
  summarizeFaces,
  type FaceMetric,
  type FaceSummary,
} from '@/edits/faceAnalysis';

/** Where the model weights are served from (same version as the package). */
const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model';

/** Longest edge the detector runs at — faces this small still detect, and it's fast. */
const DETECT_EDGE = 640;

// face-api is imported dynamically (not at module load) so importing this file in
// Node/tests never pulls in the tfjs-node build; the browser gets the web build.
type FaceApi = typeof FaceApiNs;
let faceApiPromise: Promise<FaceApi> | null = null;

/** Loads the face-api web build and its three nets once (idempotent). */
async function ensureFaceApi(): Promise<FaceApi> {
  faceApiPromise ??= (async () => {
    const faceapi = await import('@vladmandic/face-api');
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
    ]);
    return faceapi;
  })();
  return faceApiPromise;
}

/** Draws a blob to a canvas scaled to fit `DETECT_EDGE`, for the detector. */
async function toCanvas(source: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, DETECT_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/**
 * Detects faces in `source` and returns the per-photo cull summary. Never throws
 * for a face-less or odd photo — returns an empty summary; only a failed model
 * load rejects (so the caller can surface "couldn't load the face model").
 */
export async function detectFaceSummary(source: Blob): Promise<FaceSummary> {
  const faceapi = await ensureFaceApi();
  const canvas = await toCanvas(source);
  const results = await faceapi
    .detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions())
    .withFaceLandmarks()
    .withFaceExpressions();
  const metrics: FaceMetric[] = results.map((r) => {
    const left = r.landmarks.getLeftEye().map((p) => ({ x: p.x, y: p.y }));
    const right = r.landmarks.getRightEye().map((p) => ({ x: p.x, y: p.y }));
    return {
      eyeOpenness: Math.min(eyeAspectRatio(left), eyeAspectRatio(right)),
      smile: r.expressions.happy,
    };
  });
  return summarizeFaces(metrics);
}
