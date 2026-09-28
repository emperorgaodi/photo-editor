/**
 * Cloud sync control (M6, optional). Renders nothing unless the Supabase keys are
 * configured (`isSyncConfigured`), keeping the app local-first by default. When
 * configured it offers sign-in and a two-way "Sync now" (laptop ↔ iPad). Draft
 * copy pending owner taste.
 */
import { useEffect, useState } from 'react';

import styles from '@/app/AppShell.module.css';
import { currentUser, isSyncConfigured, signIn, signOut, syncNow } from '@/sync/cloudSync';
import { useJobStore } from '@/store/jobStore';
import { useLibraryStore } from '@/store/libraryStore';

export function SyncPanel() {
  const refresh = useLibraryStore((state) => state.refresh);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [user, setUser] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isSyncConfigured()) void currentUser().then((u) => setUser(u?.email ?? null));
  }, []);

  if (!isSyncConfigured()) return null;

  const handleSignIn = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await signIn(email, password);
      const u = await currentUser();
      setUser(u?.email ?? null);
      setPassword('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setBusy(true);
    setMessage(null);
    const jobs = useJobStore.getState();
    const jobId = jobs.start({ kind: 'import', label: 'Syncing' });
    try {
      const { pushed, pulled } = await syncNow((done, total) =>
        jobs.update(jobId, { progress: total > 0 ? done / total : 1 }),
      );
      await refresh();
      jobs.finish(jobId, 'done');
      setMessage(`Synced — ${pushed} up, ${pulled} down.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sync failed.';
      jobs.finish(jobId, 'error', msg);
      setMessage(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.jobsPillWrap}>
      <button
        type="button"
        className={styles.textButton}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {user ? '☁ Sync' : '☁ Sign in'}
      </button>
      {open && (
        <div className={styles.jobsList} role="dialog" aria-label="Cloud sync">
          {user ? (
            <>
              <p className={styles.panelNote}>Signed in as {user}</p>
              <button
                type="button"
                className={styles.geoButton}
                disabled={busy}
                onClick={() => void handleSync()}
              >
                {busy ? 'Syncing…' : 'Sync now'}
              </button>
              <button
                type="button"
                className={styles.geoButton}
                onClick={() => void signOut().then(() => setUser(null))}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={styles.barSelect}
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={styles.barSelect}
              />
              <button
                type="button"
                className={styles.geoButton}
                disabled={busy}
                onClick={() => void handleSignIn()}
              >
                Sign in
              </button>
            </>
          )}
          {message && <p className={styles.panelNote}>{message}</p>}
        </div>
      )}
    </div>
  );
}
