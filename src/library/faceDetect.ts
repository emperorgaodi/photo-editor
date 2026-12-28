/**
 * On-device face detection for culling (M6). Lazily loads a small face model
 * (@vladmandic/face-api: tiny detector + 68 landmarks + expressions) and turns a
 * photo into a `FaceSummary` (face count, least-open eye, best smile). The pure
 * signal maths live in `edits/faceAnalysis`; this file only runs the model.
 *
 * The weights ship with the app: the security policy blocks other hosts, and it has to
 * work offline.
 */
import type * as FaceApiNs from '@vladmandic/face-api';
import { decodeInBackground } from '@/io/decoder';
import {
  eyeAspectRatio,
  summarizeFaces,
  type FaceMetric,
  type FaceSummary,
} from '@/edits/faceAnalysis';

/** Dev serves node_modules directly; the build copies the weights (see vite.config.ts). */
const MODEL_URL = import.meta.env.DEV ? '/node_modules/@vladmandic/face-api/model' : '/face-models';

/** Longest edge the detector runs at — faces this small still detect, and it's fast. */
const DETECT_EDGE = 640;

// face-api is imported dynamically (not at module load) so importing this file in
// Node/tests never pulls in the tfjs-node build; the browser gets the web build.
type FaceApi = typeof FaceApiNs;
let faceApiPromise: Promise<FaceApi> | null = null;

/**
 * Loads the face-api web build and its three nets once (idempotent).
 * @throws If they cannot be loaded; the next call tries again.
 */
export async function loadFaceModel(): Promise<FaceApi> {
  faceApiPromise ??= (async () => {
    const faceapi = await import('@vladmandic/face-api');
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
    ]);
    return faceapi;
  })().catch((error: unknown) => {
    faceApiPromise = null;
    throw error;
  });
  return faceApiPromise;
}

/** Draws a blob to a canvas scaled to fit `DETECT_EDGE`, for the detector. */
async function toCanvas(source: Blob, name?: string): Promise<HTMLCanvasElement> {
  const bitmap = await decodeInBackground(source, name);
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
 * for a photo without faces — returns an empty summary; it rejects if the model cannot
 * be loaded or the photo cannot be decoded.
 */
export async function detectFaceSummary(source: Blob, name?: string): Promise<FaceSummary> {
  const faceapi = await loadFaceModel();
  const canvas = await toCanvas(source, name);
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
