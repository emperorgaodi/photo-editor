// @vitest-environment node
/**
 * The pure EXIF formatter: exposure-triangle formatting and camera make/model
 * de-duplication, without needing a real image (exifr is not exercised here).
 */
import { describe, expect, it } from 'vitest';
import { formatMetadata, isEmptyMetadata } from '@/io/exif';

describe('formatMetadata', () => {
  it('formats the exposure triangle and dimensions', () => {
    const m = formatMetadata({
      Make: 'SONY',
      Model: 'ILCE-7M4',
      LensModel: 'FE 24-70mm F2.8 GM II',
      FNumber: 2.8,
      ExposureTime: 1 / 250,
      ISO: 400,
      FocalLength: 35,
      ExifImageWidth: 6000,
      ExifImageHeight: 4000,
    });
    expect(m.aperture).toBe('f/2.8');
    expect(m.shutter).toBe('1/250 s');
    expect(m.iso).toBe('ISO 400');
    expect(m.focalLength).toBe('35 mm');
    expect(m.dimensions).toBe('6000 × 4000');
    expect(m.lens).toBe('FE 24-70mm F2.8 GM II');
  });

  it('does not repeat the make when the model already includes it', () => {
    expect(formatMetadata({ Make: 'Canon', Model: 'Canon EOS R5' }).camera).toBe('Canon EOS R5');
    expect(formatMetadata({ Make: 'NIKON', Model: 'D850' }).camera).toBe('NIKON D850');
  });

  it('shows whole seconds for long exposures and falls back to ISOSpeedRatings', () => {
    const m = formatMetadata({ ExposureTime: 2, ISOSpeedRatings: 100 });
    expect(m.shutter).toBe('2 s');
    expect(m.iso).toBe('ISO 100');
  });

  it('returns all-null (empty) for tags with nothing usable', () => {
    const m = formatMetadata({});
    expect(isEmptyMetadata(m)).toBe(true);
  });
});
