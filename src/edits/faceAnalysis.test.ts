// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CLOSED_EYE_EAR,
  eyeAspectRatio,
  hasClosedEyes,
  keeperScore,
  summarizeFaces,
  type Point,
} from '@/edits/faceAnalysis';

/** Six eye points with a given vertical opening over a fixed 20px width. */
function eye(openHeight: number): Point[] {
  return [
    { x: 0, y: 10 }, // corner
    { x: 6, y: 10 - openHeight / 2 }, // upper
    { x: 14, y: 10 - openHeight / 2 },
    { x: 20, y: 10 }, // corner
    { x: 14, y: 10 + openHeight / 2 }, // lower
    { x: 6, y: 10 + openHeight / 2 },
  ];
}

describe('eyeAspectRatio', () => {
  it('is larger for an open eye than a shut one', () => {
    expect(eyeAspectRatio(eye(8))).toBeGreaterThan(eyeAspectRatio(eye(1)));
  });
  it('reads a shut eye below the closed threshold', () => {
    expect(eyeAspectRatio(eye(0.5))).toBeLessThan(CLOSED_EYE_EAR);
  });
  it('returns 0 for malformed input', () => {
    expect(eyeAspectRatio([{ x: 0, y: 0 }])).toBe(0);
  });
});

describe('summarizeFaces', () => {
  it('reports no faces cleanly', () => {
    expect(summarizeFaces([])).toEqual({ faceCount: 0, minEyeOpenness: 1, maxSmile: 0 });
  });
  it('takes the least-open eye and the best smile', () => {
    const s = summarizeFaces([
      { eyeOpenness: 0.3, smile: 0.1 },
      { eyeOpenness: 0.05, smile: 0.9 },
    ]);
    expect(s).toEqual({ faceCount: 2, minEyeOpenness: 0.05, maxSmile: 0.9 });
  });
});

describe('hasClosedEyes / keeperScore', () => {
  it('flags a blinking face', () => {
    expect(hasClosedEyes({ faceCount: 1, minEyeOpenness: 0.1, maxSmile: 0 })).toBe(true);
    expect(hasClosedEyes({ faceCount: 1, minEyeOpenness: 0.3, maxSmile: 0 })).toBe(false);
    expect(hasClosedEyes(undefined)).toBe(false);
  });

  it('prefers an open-eyed smile over a marginally sharper closed-eye frame', () => {
    const sharpButBlinking = keeperScore(100, { faceCount: 1, minEyeOpenness: 0.1, maxSmile: 0.2 });
    const softerButSmiling = keeperScore(80, { faceCount: 1, minEyeOpenness: 0.3, maxSmile: 0.9 });
    expect(softerButSmiling).toBeGreaterThan(sharpButBlinking);
  });

  it('falls back to blur when there are no faces', () => {
    expect(keeperScore(50, { faceCount: 0, minEyeOpenness: 1, maxSmile: 0 })).toBe(50);
    expect(keeperScore(50, undefined)).toBe(50);
  });
});
