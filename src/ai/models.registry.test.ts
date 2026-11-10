// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODELS } from '@/ai/models';

describe('bundled model registry', () => {
  it('registers the three shipped models', () => {
    expect(Object.keys(MODELS).sort()).toEqual(['depth-anything-v2-small', 'migan', 'u2netp']);
  });

  for (const spec of Object.values(MODELS)) {
    it(`${spec.id}: file exists and matches its registered size and SHA-256`, () => {
      const bytes = readFileSync(resolve(__dirname, '../../public/models', spec.file));
      expect(bytes.length).toBe(spec.sizeBytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(spec.sha256);
      expect(spec.license).toBeTruthy();
    });
  }
});
