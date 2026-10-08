// @vitest-environment node
/**
 * The pure library filter/sort (`visiblePhotos`): rating/flag filtering and the
 * three sort orders, independent of IndexedDB.
 */
import { describe, expect, it } from 'vitest';
import {
  moveId,
  isReviewed,
  nextUnreviewedIndex,
  proposeCull,
  visiblePhotos,
  type LibraryPhoto,
} from '@/store/libraryStore';

const photos: LibraryPhoto[] = [
  { id: 'a', name: 'banana.png', updatedAt: 30, rating: 2, flag: 'pick', label: 'red' },
  { id: 'b', name: 'apple.png', updatedAt: 10, rating: 5 },
  { id: 'c', name: 'cherry.png', updatedAt: 20, flag: 'reject' },
];

describe('visiblePhotos', () => {
  it('sorts by newest updatedAt by default', () => {
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'all', label: 'all' }, 'newest').map((p) => p.id),
    ).toEqual(['a', 'c', 'b']);
  });

  it('sorts by name and by rating', () => {
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'all', label: 'all' }, 'name').map((p) => p.id),
    ).toEqual(['b', 'a', 'c']);
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'all', label: 'all' }, 'rating').map((p) => p.id),
    ).toEqual(['b', 'a', 'c']);
  });

  it('filters by minimum rating and flag', () => {
    expect(
      visiblePhotos(photos, { minRating: 3, flag: 'all', label: 'all' }, 'newest').map((p) => p.id),
    ).toEqual(['b']);
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'pick', label: 'all' }, 'newest').map(
        (p) => p.id,
      ),
    ).toEqual(['a']);
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'reject', label: 'all' }, 'newest').map(
        (p) => p.id,
      ),
    ).toEqual(['c']);
  });

  it('filters by colour label, including unlabelled', () => {
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'all', label: 'red' }, 'newest').map((p) => p.id),
    ).toEqual(['a']);
    expect(
      visiblePhotos(photos, { minRating: 0, flag: 'all', label: 'none' }, 'name').map((p) => p.id),
    ).toEqual(['b', 'c']);
  });

  it('hides blurry photos below the threshold, keeping unscored ones', () => {
    const scored: LibraryPhoto[] = [
      { id: 'sharp', name: 's.png', updatedAt: 3, blurScore: 100 },
      { id: 'blurry', name: 'b.png', updatedAt: 2, blurScore: 10 },
      { id: 'unscored', name: 'u.png', updatedAt: 1 },
    ];
    expect(
      visiblePhotos(
        scored,
        { minRating: 0, flag: 'all', label: 'all', hideBlurry: true, blurThreshold: 40 },
        'newest',
      ).map((p) => p.id),
    ).toEqual(['sharp', 'unscored']);
  });
});

describe('cull review helpers', () => {
  it('treats a flag or any rating as reviewed', () => {
    expect(isReviewed({ id: 'a', name: 'a', updatedAt: 0 })).toBe(false);
    expect(isReviewed({ id: 'a', name: 'a', updatedAt: 0, rating: 0 })).toBe(false);
    expect(isReviewed({ id: 'a', name: 'a', updatedAt: 0, rating: 3 })).toBe(true);
    expect(isReviewed({ id: 'a', name: 'a', updatedAt: 0, flag: 'reject' })).toBe(true);
  });

  it('proposes picks/rejects: sharpest of a duplicate group, rejects blurry singletons', () => {
    const photos: LibraryPhoto[] = [
      // A near-duplicate pair (dHash 1 bit apart); the sharper one wins.
      { id: 'dupA', name: 'a', updatedAt: 0, dHash: '0000000000000000', blurScore: 200 },
      { id: 'dupB', name: 'b', updatedAt: 0, dHash: '0000000000000001', blurScore: 50 },
      // A sharp singleton — left untouched.
      { id: 'keep', name: 'k', updatedAt: 0, dHash: 'ffffffffffffffff', blurScore: 300 },
      // A blurry singleton — rejected.
      { id: 'blur', name: 'z', updatedAt: 0, dHash: 'aaaaaaaaaaaaaaaa', blurScore: 5 },
      // Already flagged — respected (not in proposals).
      {
        id: 'done',
        name: 'd',
        updatedAt: 0,
        dHash: '5555555555555555',
        blurScore: 2,
        flag: 'pick',
      },
    ];
    const byId = new Map(proposeCull(photos, { blurThreshold: 40 }).map((p) => [p.id, p]));
    expect(byId.get('dupA')).toMatchObject({ flag: 'pick', reason: 'best-of-group' });
    expect(byId.get('dupB')).toMatchObject({ flag: 'reject', reason: 'duplicate' });
    expect(byId.get('blur')).toMatchObject({ flag: 'reject', reason: 'blurry' });
    expect(byId.has('keep')).toBe(false);
    expect(byId.has('done')).toBe(false);
  });

  it('finds the next unreviewed photo after an index, or -1', () => {
    const photos: LibraryPhoto[] = [
      { id: 'a', name: 'a', updatedAt: 0, rating: 4 },
      { id: 'b', name: 'b', updatedAt: 0 }, // unreviewed
      { id: 'c', name: 'c', updatedAt: 0, flag: 'pick' },
      { id: 'd', name: 'd', updatedAt: 0 }, // unreviewed
    ];
    expect(nextUnreviewedIndex(photos, -1)).toBe(1);
    expect(nextUnreviewedIndex(photos, 1)).toBe(3);
    expect(nextUnreviewedIndex(photos, 3)).toBe(-1);
  });
});

describe('moveId', () => {
  it('drops a photo into the target slot from either direction', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c']);
  });
});
