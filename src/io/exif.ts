/**
 * EXIF / metadata extraction for the Metadata panel (M6). Parses a photo `File`
 * with `exifr` into a small, display-ready shape — camera, lens, exposure and
 * capture date. Returns `null` fields (never throws) for images with no EXIF,
 * such as most PNGs or exported files, so the panel degrades gracefully.
 */
import exifr from 'exifr';

/** Display-ready metadata for one photo. Every field may be null. */
export interface PhotoMetadata {
  /** Camera make + model, e.g. "SONY ILCE-7M4". */
  camera: string | null;
  /** Lens model, e.g. "FE 24-70mm F2.8 GM II". */
  lens: string | null;
  /** Aperture as an f-number, e.g. "f/2.8". */
  aperture: string | null;
  /** Shutter speed, e.g. "1/250 s". */
  shutter: string | null;
  /** ISO sensitivity, e.g. "ISO 400". */
  iso: string | null;
  /** Focal length, e.g. "35 mm". */
  focalLength: string | null;
  /** Capture date/time in the user's locale, or null. */
  captured: string | null;
  /** Pixel dimensions, e.g. "6000 × 4000", or null. */
  dimensions: string | null;
}

const EMPTY_METADATA: PhotoMetadata = {
  camera: null,
  lens: null,
  aperture: null,
  shutter: null,
  iso: null,
  focalLength: null,
  captured: null,
  dimensions: null,
};

/** Formats a shutter speed in seconds as a fraction (or whole seconds for long exposures). */
function formatShutter(seconds: unknown): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds >= 1) return `${Number(seconds.toFixed(1))} s`;
  return `1/${Math.round(1 / seconds)} s`;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The EXIF tag names the parser is asked for. */
const PICK_TAGS = [
  'Make',
  'Model',
  'LensModel',
  'FNumber',
  'ExposureTime',
  'ISO',
  'ISOSpeedRatings',
  'FocalLength',
  'DateTimeOriginal',
  'CreateDate',
  'ExifImageWidth',
  'ExifImageHeight',
] as const;

/**
 * Reads EXIF from `file` into a `PhotoMetadata`. Never throws: an unreadable or
 * EXIF-free file yields all-null fields.
 */
export async function readMetadata(file: Blob): Promise<PhotoMetadata> {
  try {
    const tags = (await exifr.parse(file, { tiff: true, exif: true, pick: [...PICK_TAGS] })) as
      | Record<string, unknown>
      | null
      | undefined;
    return formatMetadata(tags ?? {});
  } catch {
    return { ...EMPTY_METADATA };
  }
}

/** Maps raw EXIF tags to the display shape. Pure — the unit-testable core. */
export function formatMetadata(tags: Record<string, unknown>): PhotoMetadata {
  const make = text(tags.Make);
  const model = text(tags.Model);
  const camera =
    make && model ? (model.startsWith(make) ? model : `${make} ${model}`) : model || make;

  const aperture = num(tags.FNumber);
  const iso = num(tags.ISO) ?? num(tags.ISOSpeedRatings);
  const focal = num(tags.FocalLength);
  const width = num(tags.ExifImageWidth);
  const height = num(tags.ExifImageHeight);
  const date = tags.DateTimeOriginal ?? tags.CreateDate;
  const captured =
    date instanceof Date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : null;

  return {
    camera,
    lens: text(tags.LensModel),
    aperture: aperture !== null ? `f/${Number(aperture.toFixed(1))}` : null,
    shutter: formatShutter(tags.ExposureTime),
    iso: iso !== null ? `ISO ${Math.round(iso)}` : null,
    focalLength: focal !== null ? `${Math.round(focal)} mm` : null,
    captured,
    dimensions: width !== null && height !== null ? `${width} × ${height}` : null,
  };
}

/** True when every field is null (nothing to show). */
export function isEmptyMetadata(metadata: PhotoMetadata): boolean {
  return Object.values(metadata).every((value) => value === null);
}
