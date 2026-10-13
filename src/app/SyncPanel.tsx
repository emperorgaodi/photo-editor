/**
 * Cloud sync control. Two modes:
 *
 * 1. Folder sync (always available): user picks any local folder (e.g. their
 *    Google Drive Desktop folder). Lumina writes `lumina-catalog.json` there;
 *    the sync service handles distribution. Zero backend, zero OAuth.
 *
 * 2. Supabase sync (optional): enabled when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
 *    are set. Requires sign-in; syncs edits AND original files.
 */
import { useEffect, useRef, useState } from 'react';

import styles from '@/app/AppShell.module.css';
import {
  getLastSyncAt,
  readAndMergeCatalog,
  requestSyncPermission,
  syncFolderPermissionState,
  writeCatalog,
} from '@/library/catalogSync';
import {
  addWatchedFolder,
  clearSyncFolder,
  getSyncFolder,
  setSyncFolder,
} from '@/library/db';
import { currentUser, isSyncConfigured, signIn, signOut, syncNow } from '@/sync/cloudSync';
import { useJobStore } from '@/store/jobStore';
import { useLibraryStore } from '@/store/libraryStore';

// ── Folder sync ──────────────────────────────────────────────────────────────

function FolderSyncSection() {
  const [folderName, setFolderName] = useState<string | null>(null);
  const [permState, setPermState] = useState<PermissionState | 'none'>('none');
  const [lastSync, setLastSync] = useState(0);
  const [busy, setBusy] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = async () => {
    const entry = await getSyncFolder();
    setFolderName(entry?.name ?? null);
    const perm = await syncFolderPermissionState();
    setPermState(perm);
    setLastSync(getLastSyncAt());
  };

  useEffect(() => {
    void refresh();
    intervalRef.current = setInterval(() => setLastSync(getLastSyncAt()), 10_000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  const connectFolder = async () => {
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const entry = await addWatchedFolder(handle);
      await setSyncFolder(entry.id);
      await refresh();
    } catch {
      // User cancelled the picker
    }
  };

  const reauthorize = async () => {
    const granted = await requestSyncPermission();
    if (granted) await refresh();
  };

  const syncNowLocal = async () => {
    setBusy(true);
    try {
      await readAndMergeCatalog();
      await writeCatalog();
      setLastSync(getLastSyncAt());
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    await clearSyncFolder();
    await refresh();
  };

  const sinceText = (() => {
    if (!lastSync) return null;
    const mins = Math.round((Date.now() - lastSync) / 60_000);
    if (mins < 1) return 'just now';
    if (mins === 1) return '1 min ago';
    return `${mins} min ago`;
  })();

  if (!folderName) {
    return (
      <div>
        <p className={styles.panelNote}>
          Pick your Google Drive, Dropbox, or any synced folder. Lumina writes
          your edits there; your sync app handles the rest.
        </p>
        <button type="button" className={styles.geoButton} onClick={() => void connectFolder()}>
          Connect sync folder
        </button>
      </div>
    );
  }

  if (permState !== 'granted') {
    return (
      <div>
        <p className={styles.panelNote}>
          Sync folder: <strong>{folderName}</strong>
        </p>
        <p className={styles.panelNote}>Re-authorize to continue syncing.</p>
        <button type="button" className={styles.geoButton} onClick={() => void reauthorize()}>
          Re-authorize
        </button>
        <button type="button" className={styles.geoButton} onClick={() => void disconnect()}>
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className={styles.panelNote}>
        Folder: <strong>{folderName}</strong>
      </p>
      {sinceText && <p className={styles.panelNote}>Synced {sinceText}</p>}
      <button
        type="button"
        className={styles.geoButton}
        disabled={busy}
        onClick={() => void syncNowLocal()}
      >
        {busy ? 'Syncing…' : 'Sync now'}
      </button>
      <button type="button" className={styles.geoButton} onClick={() => void disconnect()}>
        Disconnect
      </button>
    </div>
  );
}

// ── Supabase sync (optional) ─────────────────────────────────────────────────

function SupabaseSyncSection() {
  const refresh = useLibraryStore((state) => state.refresh);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [user, setUser] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void currentUser().then((u) => setUser(u?.email ?? null));
  }, []);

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
    <div>
      <p className={styles.panelNote} style={{ fontWeight: 600 }}>Supabase sync</p>
      {user ? (
        <>
          <p className={styles.panelNote}>Signed in as {user}</p>
          <button type="button" className={styles.geoButton} disabled={busy} onClick={() => void handleSync()}>
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
          <button type="button" className={styles.geoButton} onClick={() => void signOut().then(() => setUser(null))}>
            Sign out
          </button>
        </>
      ) : (
        <>
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className={styles.barSelect} />
          <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className={styles.barSelect} />
          <button type="button" className={styles.geoButton} disabled={busy} onClick={() => void handleSignIn()}>
            Sign in
          </button>
        </>
      )}
      {message && <p className={styles.panelNote}>{message}</p>}
    </div>
  );
}

// ── Combined panel ────────────────────────────────────────────────────────────

export function SyncPanel() {
  const [open, setOpen] = useState(false);

  return (
    <div className={styles.jobsPillWrap}>
      <button
        type="button"
        className={styles.textButton}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        ☁ Sync
      </button>
      {open && (
        <div className={styles.jobsList} role="dialog" aria-label="Sync">
          <FolderSyncSection />
          {isSyncConfigured() && (
            <>
              <hr style={{ border: 'none', borderTop: '1px solid var(--c-border)', margin: '8px 0' }} />
              <SupabaseSyncSection />
            </>
          )}
        </div>
      )}
    </div>
  );
}
