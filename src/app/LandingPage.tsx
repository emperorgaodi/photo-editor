import styles from './LandingPage.module.css';

const FEATURES = [
  {
    icon: '⚡',
    title: 'GPU-accelerated',
    desc: 'WebGL2 pipeline processes edits in real time — no waiting.',
  },
  {
    icon: '📷',
    title: 'RAW support',
    desc: 'Open CR3, ARW, NEF, DNG and dozens more formats directly in the browser.',
  },
  {
    icon: '🔒',
    title: 'Stays on your device',
    desc: 'Your photos never leave your machine. No cloud, no account required.',
  },
  {
    icon: '✦',
    title: 'AI tools',
    desc: 'One-click subject masking, denoising, and smart auto-grade.',
  },
] as const;

export function LandingPage({ onEnter }: { onEnter: () => void }) {
  return (
    <div className={styles.root}>
      <nav className={styles.nav}>
        <span className={styles.logo}>LUMINA</span>
        <div className={styles.navRight}>
          <a
            href="https://github.com/emperorgaodi/photo-editor"
            className={styles.navLink}
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </div>
      </nav>

      <section className={styles.hero}>
        <p className={styles.eyebrow}>Browser-based RAW editor</p>
        <h1 className={styles.headline}>
          Edit with
          <br />
          <span className={styles.accent}>clarity.</span>
        </h1>
        <p className={styles.sub}>
          Non-destructive RAW photo editing — GPU-accelerated, AI-assisted, and completely local.
          Nothing leaves your device.
        </p>
        <div className={styles.cta}>
          <button className={styles.btnPrimary} onClick={onEnter}>
            Open editor →
          </button>
          <a
            href="https://github.com/emperorgaodi/photo-editor/releases/latest"
            className={styles.btnGhost}
            target="_blank"
            rel="noreferrer"
          >
            Download app
          </a>
          <a
            href="https://github.com/emperorgaodi/photo-editor"
            className={styles.btnGhost}
            target="_blank"
            rel="noreferrer"
          >
            View source
          </a>
        </div>
      </section>

      <div className={styles.features}>
        {FEATURES.map((f) => (
          <div key={f.title} className={styles.feature}>
            <div className={styles.featureIcon}>{f.icon}</div>
            <div className={styles.featureTitle}>{f.title}</div>
            <div className={styles.featureDesc}>{f.desc}</div>
          </div>
        ))}
      </div>

      <footer className={styles.footer}>
        <span className={styles.footerNote}>© {new Date().getFullYear()} Lumina</span>
        <div className={styles.footerLinks}>
          <a
            href="https://github.com/emperorgaodi/photo-editor"
            className={styles.footerLink}
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
