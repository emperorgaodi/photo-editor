/**
 * The Basic adjustments panel: white balance, tone and presence.
 *
 * Fully data-driven — one `Slider` per entry in `EDIT_GROUPS`, wired to
 * `editStore`. Adding a field is a row in `edits/ranges.ts`, never a new
 * component here (ARCHITECTURE §6).
 */
import styles from '@/app/AppShell.module.css';
import { EDIT_GROUPS, EDIT_RANGES } from '@/edits/ranges';
import { useEditStore } from '@/store/editStore';
import { Slider } from '@/ui/Slider';

export function BasicPanel() {
  const params = useEditStore((state) => state.params);
  const setParam = useEditStore((state) => state.setParam);

  return (
    <>
      {EDIT_GROUPS.map((group) => (
        <section
          key={group.id}
          className={styles.panelSection}
          aria-labelledby={`${group.id}-heading`}
        >
          <h2 id={`${group.id}-heading`} className={styles.panelHeading}>
            {group.label}
          </h2>
          {group.fields.map((field) => {
            const range = EDIT_RANGES[field.key];
            return (
              <Slider
                key={field.key}
                label={field.label}
                value={params[field.key]}
                min={range.min}
                max={range.max}
                step={range.step}
                defaultValue={range.default}
                format={field.format}
                onChange={(value) => setParam(field.key, value)}
              />
            );
          })}
        </section>
      ))}
    </>
  );
}
