import { useState } from 'react';
import type { ReactNode } from 'react';
import styles from '@/app/AppShell.module.css';

interface Props {
  label: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function PanelGroup({ label, defaultOpen = true, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={styles.panelGroup}>
      <button
        type="button"
        className={styles.panelGroupHeader}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className={styles.panelGroupLabel}>{label}</span>
        <span className={styles.panelGroupChevron} data-open={String(open)}>
          ▶
        </span>
      </button>
      {open && <div className={styles.panelGroupItems}>{children}</div>}
    </div>
  );
}
