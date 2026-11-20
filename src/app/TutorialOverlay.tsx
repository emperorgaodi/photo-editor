import { type ReactNode, useEffect, useState } from 'react';
import styles from '@/app/TutorialOverlay.module.css';
import type { AppModule } from '@/store/uiStore';

interface TutorialStep {
  text: string | ReactNode;
}

interface TutorialDef {
  icon: string;
  title: string;
  subtitle: string;
  steps: TutorialStep[];
}

const TUTORIALS: Record<AppModule, TutorialDef> = {
  print: {
    icon: '🖨',
    title: 'Print',
    subtitle: 'Lay out your edited photo on paper and see it update live',
    steps: [
      { text: 'Pick a paper size, resolution and border. The preview changes as you adjust.' },
      {
        text: 'Choose a border in mm, inches or % of the short edge, or set each side separately.',
      },
      { text: 'Press Print… for the system print dialog (it can also save a PDF), or Save file.' },
    ],
  },
  library: {
    icon: '🖼',
    title: 'Library',
    subtitle: 'Organise and browse all your photos',
    steps: [
      {
        text: (
          <>
            Click <kbd>Import</kbd> in the toolbar to add photos from a folder.
          </>
        ),
      },
      { text: 'Browse by folder in the left sidebar. Photos are sorted by date taken.' },
      {
        text: (
          <>
            Click a photo to open it. <kbd>Ctrl+click</kbd> to select multiple tiles.
          </>
        ),
      },
      { text: 'Right-click a tile for quick actions: delete, copy, or open in Develop.' },
    ],
  },
  cull: {
    icon: '✂️',
    title: 'Cull',
    subtitle: 'Quickly sift through a shoot and keep your best shots',
    steps: [
      { text: 'Choose your workflow: star photos in-place, or copy keepers to a separate folder.' },
      {
        text: (
          <>
            Pick a source folder, then step through with <kbd>←</kbd> <kbd>→</kbd>.
          </>
        ),
      },
      {
        text: (
          <>
            Press <kbd>A</kbd> or <kbd>Space</kbd> to keep / star. <kbd>S</kbd> to skip.
          </>
        ),
      },
      {
        text: (
          <>
            Use <kbd>Ctrl Z</kbd> to undo. Scroll to zoom, drag to pan, double-click to reset.
          </>
        ),
      },
    ],
  },
  develop: {
    icon: '🎛',
    title: 'Develop',
    subtitle: 'Non-destructive adjustments and retouching',
    steps: [
      {
        text: (
          <>
            Open a photo from Library, or drag a file onto the canvas. <kbd>Ctrl+E</kbd> to export.
          </>
        ),
      },
      { text: 'Use the right panel to adjust Light, Color, Tone Curve, and more.' },
      {
        text: (
          <>
            Press <kbd>\</kbd> to compare before/after. <kbd>Y</kbd> for side-by-side split.
          </>
        ),
      },
      {
        text: (
          <>
            Press <kbd>R</kbd> to crop. Use Masks &amp; AI for local adjustments.
          </>
        ),
      },
    ],
  },
};

const SEEN_KEY = (m: AppModule) => `lumina_tutorial_seen_${m}`;

export function useTutorial(module: AppModule) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(SEEN_KEY(module))) setOpen(true);
    } catch {
      /**/
    }
  }, [module]);

  function dismiss() {
    try {
      localStorage.setItem(SEEN_KEY(module), '1');
    } catch {
      /**/
    }
    setOpen(false);
  }

  return { open, show: () => setOpen(true), dismiss };
}

interface Props {
  module: AppModule;
  onClose: () => void;
}

export function TutorialOverlay({ module, onClose }: Props) {
  const def = TUTORIALS[module];
  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={`${def.title} tutorial`}
    >
      <div className={styles.card}>
        <div className={styles.header}>
          <span className={styles.icon}>{def.icon}</span>
          <div className={styles.titles}>
            <h2 className={styles.title}>{def.title}</h2>
            <p className={styles.subtitle}>{def.subtitle}</p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close tutorial"
          >
            ✕
          </button>
        </div>
        <ol className={styles.steps}>
          {def.steps.map((s, i) => (
            <li key={i} className={styles.step}>
              <span className={styles.stepNum}>{i + 1}</span>
              <span className={styles.stepText}>{s.text}</span>
            </li>
          ))}
        </ol>
        <div className={styles.footer}>
          <span className={styles.footerNote}>
            Reopen anytime via the <kbd>?</kbd> button
          </span>
          <button type="button" className={styles.gotIt} onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
