// @vitest-environment node
import { expect, test } from 'vitest';
import { photoIdFor } from '@/library/db';
import { fromRemoteId, toRemoteId } from '@/sync/cloudSync';

test('a photo id survives the trip to the cloud in characters the cloud accepts', () => {
  const id = photoIdFor(new File(['x'], 'café ñ 写真?.jpg', { lastModified: 1 }));
  expect(toRemoteId(id)).toMatch(/^[\w-]+$/);
  expect(fromRemoteId(toRemoteId(id))).toBe(id);
});
