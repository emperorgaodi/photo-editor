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
import { addWatchedFolder, clearSyncFolder, getSyncFolder, setSyncFolder } from '@/library/db';
import {
  isSyncConfigured,
  resetPassword,
  signIn,
  signOut,
  signUp,
  subscribeToAuthState,
  syncNow,
} from '@/sync/cloudSync';
import { useJobStore } from '@/store/jobStore';
import { useLibraryStore } from '@/store/libraryStore';

// ── Folder sync ──────────────────────────────────────────────────────────────

function FolderSyncSection() {
  const [folderName, setFolderName] = useState<string | null>(null);
  const [permState, setPermState] = useState<PermissionState | 'none'>('none');
  const [lastSync, setLastSync] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const refreshLibrary = useLibraryStore((state) => state.refresh);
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
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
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

  /** Device → folder only: writes the catalog, never reads it. */
  const backUp = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const ok = await writeCatalog();
      setLastSync(getLastSyncAt());
      setMessage(
        ok
          ? { text: 'Backed up to the folder.', ok: true }
          : { text: 'Could not write to the folder.', ok: false },
      );
    } finally {
      setBusy(false);
    }
  };

  /** Folder → device only: merges newer edits from the catalog, never writes it. */
  const restore = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { merged } = await readAndMergeCatalog();
      await refreshLibrary();
      setMessage({
        text: merged > 0 ? `Restored ${merged} newer edit(s).` : 'Nothing newer in the folder.',
        ok: true,
      });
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
          Pick your Google Drive, Dropbox, or any synced folder. Lumina writes your edits there;
          your sync app handles the rest.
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
        onClick={() => void backUp()}
      >
        Back up to folder
      </button>
      <button
        type="button"
        className={styles.geoButton}
        disabled={busy}
        onClick={() => void restore()}
      >
        Restore from folder
      </button>
      <button
        type="button"
        className={styles.geoButton}
        disabled={busy}
        onClick={() => void syncNowLocal()}
      >
        {busy ? 'Working…' : 'Sync both ways'}
      </button>
      {message && (
        <p
          className={styles.panelNote}
          style={{ color: message.ok ? 'var(--c-accent)' : 'var(--c-error, #e05)' }}
        >
          {message.text}
        </p>
      )}
      <button type="button" className={styles.geoButton} onClick={() => void disconnect()}>
        Disconnect
      </button>
    </div>
  );
}

// ── Supabase sync (optional) ─────────────────────────────────────────────────

type AuthMode = 'signin' | 'signup' | 'reset';

function SupabaseSyncSection() {
  const refresh = useLibraryStore((state) => state.refresh);
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // Auth state listener — no polling.
  useEffect(() => subscribeToAuthState((u) => setUserEmail(u?.email ?? null)), []);

  const clearForm = () => {
    setEmail('');
    setPassword('');
    setConfirm('');
    setMessage(null);
  };

  const handleSubmit = async () => {
    setMessage(null);
    if (mode === 'signup' && password !== confirm) {
      setMessage({ text: 'Passwords do not match.', ok: false });
      return;
    }
    if (mode === 'signup' && password.length < 8) {
      setMessage({ text: 'Password must be at least 8 characters.', ok: false });
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signIn(email, password);
        setPassword('');
        // Auto-sync after sign-in.
        void handleSync();
      } else if (mode === 'signup') {
        await signUp(email, password);
        clearForm();
        setMessage({
          text: 'Account created — check your email to verify, then sign in.',
          ok: true,
        });
        setMode('signin');
      } else {
        await resetPassword(email);
        setMessage({ text: 'Password reset email sent — check your inbox.', ok: true });
        setMode('signin');
      }
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'Something went wrong.',
        ok: false,
      });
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
      setMessage({ text: `Synced — ${pushed} up, ${pulled} down.`, ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sync failed.';
      jobs.finish(jobId, 'error', msg);
      setMessage({ text: msg, ok: false });
    } finally {
      setBusy(false);
    }
  };

  if (userEmail) {
    return (
      <div>
        <p className={styles.panelNote} style={{ fontWeight: 600 }}>
          Cloud sync
        </p>
        <p className={styles.panelNote}>{userEmail}</p>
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
          onClick={() => {
            void signOut();
            clearForm();
          }}
        >
          Sign out
        </button>
        {message && (
          <p
            className={styles.panelNote}
            style={{ color: message.ok ? 'var(--c-accent)' : 'var(--c-error, #e05)' }}
          >
            {message.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <p className={styles.panelNote} style={{ fontWeight: 600 }}>
        {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Reset password'}
      </p>
      <input
        type="email"
        placeholder="Email"
        value={email}
        autoComplete="email"
        onChange={(e) => setEmail(e.target.value)}
        className={styles.barSelect}
      />
      {mode !== 'reset' && (
        <input
          type="password"
          placeholder="Password"
          value={password}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          minLength={mode === 'signup' ? 8 : undefined}
          onChange={(e) => setPassword(e.target.value)}
          className={styles.barSelect}
        />
      )}
      {mode === 'signup' && (
        <input
          type="password"
          placeholder="Confirm password"
          value={confirm}
          autoComplete="new-password"
          onChange={(e) => setConfirm(e.target.value)}
          className={styles.barSelect}
        />
      )}
      <button
        type="button"
        className={styles.geoButton}
        disabled={busy}
        onClick={() => void handleSubmit()}
      >
        {busy
          ? '…'
          : mode === 'signin'
            ? 'Sign in'
            : mode === 'signup'
              ? 'Create account'
              : 'Send reset email'}
      </button>
      {message && (
        <p
          className={styles.panelNote}
          style={{ color: message.ok ? 'var(--c-accent)' : 'var(--c-error, #e05)' }}
        >
          {message.text}
        </p>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        {mode !== 'signin' && (
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              clearForm();
              setMode('signin');
            }}
          >
            Sign in
          </button>
        )}
        {mode !== 'signup' && (
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              clearForm();
              setMode('signup');
            }}
          >
            Create account
          </button>
        )}
        {mode !== 'reset' && (
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              clearForm();
              setMode('reset');
            }}
          >
            Forgot password?
          </button>
        )}
      </div>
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
              <hr
                style={{ border: 'none', borderTop: '1px solid var(--c-border)', margin: '8px 0' }}
              />
              <SupabaseSyncSection />
            </>
          )}
        </div>
      )}
    </div>
  );
}
