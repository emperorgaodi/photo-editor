import { useState } from 'react';
import styles from '@/app/AppShell.module.css';
import { useUiStore } from '@/store/uiStore';

function getInitial(id: string, defaultOpen: boolean): boolean {
  try {
    const v = localStorage.getItem(`bubble.${id}`);
    if (v !== null) return v === '1';
  } catch {
    /* noop */
  }
  return defaultOpen;
}

interface L2SectionProps {
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}

/** A collapsible sub-section inside a BubbleSection. Renders as "Label ─── ⌄". */
export function L2Section({ label, children, defaultOpen = true }: L2SectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button type="button" className={styles.l2Header} onClick={() => setOpen(!open)}>
        <span className={styles.l2HeaderLabel}>{label}</span>
        <span className={styles.l2HeaderRule} aria-hidden="true" />
        <span
          className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`}
          aria-hidden="true"
        />
      </button>
      <div className={`${styles.collapseGrid} ${open ? styles.collapseGridOpen : ''}`}>
        <div className={styles.collapseGridInner}>
          <div className={styles.l2Body}>{children}</div>
        </div>
      </div>
    </div>
  );
}

interface BubbleSectionProps {
  id: string;
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  /** False for sections with no edit effect to bypass (hides the enable dot). */
  canDisable?: boolean;
}

/**
 * A standalone glass-card section for the right panel.
 * Has a toggle dot (enabled/disabled) + collapse chevron in the header.
 * When disabled, section content is dimmed and its edit effects are bypassed
 * (Viewport.tsx reads disabledSections from uiStore and filters params).
 */
export function BubbleSection({
  id,
  label,
  children,
  defaultOpen = true,
  canDisable = true,
}: BubbleSectionProps) {
  const [open, setOpen] = useState(() => getInitial(id, defaultOpen));
  const disabledSections = useUiStore((s) => s.disabledSections);
  const toggleSection = useUiStore((s) => s.toggleSection);
  const disabled = disabledSections.includes(id);

  function handleToggleOpen() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(`bubble.${id}`, next ? '1' : '0');
    } catch {
      /* noop */
    }
  }

  return (
    <div className={styles.panelSection}>
      <div className={styles.bubbleHeader}>
        {canDisable && (
          <button
            type="button"
            className={`${styles.sectionToggleDot} ${disabled ? '' : styles.sectionToggleDotOn}`}
            title={disabled ? `Enable ${label}` : `Disable ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleSection(id);
            }}
            aria-pressed={!disabled}
            aria-label={disabled ? `Enable ${label}` : `Disable ${label}`}
          />
        )}
        <button
          type="button"
          className={styles.bubbleHeadingBtn}
          onClick={handleToggleOpen}
          aria-expanded={open}
        >
          <span className={styles.bubbleLabel}>{label}</span>
          <span
            className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>
      <div className={`${styles.collapseGrid} ${open ? styles.collapseGridOpen : ''}`}>
        <div className={styles.collapseGridInner}>
          <div className={disabled ? styles.bubbleBodyDisabled : undefined}>{children}</div>
        </div>
      </div>
    </div>
  );
}
