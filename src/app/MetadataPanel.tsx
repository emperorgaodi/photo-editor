/**
 * The Metadata panel (M6): shows the current photo's EXIF — camera, lens,
 * exposure triangle, focal length, capture date and dimensions. Hidden entirely
 * when the photo carries no EXIF (most PNGs/exports), so it never shows an empty
 * shell. Draft copy pending owner taste sign-off.
 */
import styles from '@/app/AppShell.module.css';
import type { PhotoMetadata } from '@/io/exif';
import { isEmptyMetadata } from '@/io/exif';
import { useMetadataStore } from '@/store/metadataStore';

/** The rows to show, in order: label + which metadata field it reads. */
const ROWS: ReadonlyArray<{ label: string; key: keyof PhotoMetadata }> = [
  { label: 'Camera', key: 'camera' },
  { label: 'Lens', key: 'lens' },
  { label: 'Aperture', key: 'aperture' },
  { label: 'Shutter', key: 'shutter' },
  { label: 'ISO', key: 'iso' },
  { label: 'Focal length', key: 'focalLength' },
  { label: 'Captured', key: 'captured' },
  { label: 'Dimensions', key: 'dimensions' },
];

export function MetadataPanel() {
  const metadata = useMetadataStore((state) => state.metadata);
  if (!metadata || isEmptyMetadata(metadata)) return null;

  const rows = ROWS.filter((row) => metadata[row.key] !== null);

  return (
    <section className={styles.panelSection} aria-labelledby="metadata-heading">
      <h2 id="metadata-heading" className={styles.panelHeading}>
        Metadata
      </h2>
      <dl className={styles.metaList}>
        {rows.map((row) => (
          <div key={row.key} className={styles.metaRow}>
            <dt className={styles.metaLabel}>{row.label}</dt>
            <dd className={styles.metaValue}>{metadata[row.key]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
