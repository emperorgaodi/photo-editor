import { useState } from 'react';
import styles from '@/app/AppShell.module.css';

interface CollapsibleSectionProps {
  id: string;
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}

function getInitial(id: string, defaultOpen: boolean): boolean {
  try {
    const v = localStorage.getItem(`panel.${id}`);
    if (v !== null) return v === '1';
  } catch {
    /* noop */
  }
  return defaultOpen;
}

export function CollapsibleSection({
  id,
  label,
  children,
  defaultOpen = true,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(() => getInitial(id, defaultOpen));

  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(`panel.${id}`, next ? '1' : '0');
    } catch {
      /* noop */
    }
  }

  return (
    <div className={styles.collapsibleSection} aria-labelledby={`${id}-heading`}>
      <button
        type="button"
        id={`${id}-heading`}
        className={styles.collapsibleHeading}
        aria-expanded={open}
        onClick={toggle}
      >
        <span className={styles.collapsibleLabel}>{label}</span>
        <span
          className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && children}
    </div>
  );
}
