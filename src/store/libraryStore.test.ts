// @vitest-environment node
/**
 * The pure library filter/sort (`visiblePhotos`): rating/flag filtering and the
 * three sort orders, independent of IndexedDB.
 */
import { describe, expect, it } from 'vitest';
import { visiblePhotos, type LibraryPhoto } from '@/store/libraryStore';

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
});
