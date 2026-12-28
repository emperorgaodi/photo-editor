/**
 * Cloud sync (M6, optional) — laptop ↔ iPad via Supabase. Off by default and
 * fully local unless `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` are set, so
 * the app stays local-first (ARCHITECTURE §1). See docs/SYNC_SETUP.md for the
 * one-time backend setup (table + storage bucket + auth).
 *
 * Model: last-write-wins per photo keyed by the existing photo id, using
 * `updatedAt` as the clock. `syncNow` pushes local rows/originals that are newer
 * (or missing) to the cloud and pulls the cloud's newer/missing ones back into
 * IndexedDB. A device is just another signed-in client.
 *
 * ponytail ceilings: full-blob upload on any change (no chunked/resumable diff);
 * no delete propagation; whole-library scan each sync. Fine for one user + two
 * devices; revisit if it gets slow. Not yet live-tested — needs a real project.
 */
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import {
  getAllPhotos,
  getBlob,
  getPhotoRecord,
  putBlob,
  putPhotoRecord,
  type PhotoRecord,
} from '@/library/db';
import { withoutPatches } from '@/library/catalogSync';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** The table holding one row per photo, and the bucket holding originals. */
const PHOTOS_TABLE = 'photos';
const ORIGINALS_BUCKET = 'originals';

let client: SupabaseClient | null = null;

/** True when the backend keys are configured (else the app stays fully local). */
export function isSyncConfigured(): boolean {
  return Boolean(URL && ANON);
}

/** The lazily-created Supabase client, or null when sync is not configured. */
function getClient(): SupabaseClient | null {
  if (!isSyncConfigured()) return null;
  client ??= createClient(URL!, ANON!, { auth: { persistSession: true } });
  return client;
}

/** The signed-in user, or null. */
export async function currentUser(): Promise<User | null> {
  const supabase = getClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user;
}

/** Signs in with email + password. */
export async function signIn(email: string, password: string): Promise<void> {
  const supabase = getClient();
  if (!supabase) throw new Error('Sync is not configured.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** Creates a new account. Supabase sends a verification email before the session is active. */
export async function signUp(email: string, password: string): Promise<void> {
  const supabase = getClient();
  if (!supabase) throw new Error('Sync is not configured.');
  const { error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
}

/** Sends a password-reset email. The link opens the app with a recovery token. */
export async function resetPassword(email: string): Promise<void> {
  const supabase = getClient();
  if (!supabase) throw new Error('Sync is not configured.');
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) throw error;
}

/** Signs out of the cloud (local library is untouched). */
export async function signOut(): Promise<void> {
  await getClient()?.auth.signOut();
}

/**
 * Subscribes to auth state changes. Returns an unsubscribe function.
 * Use this in the UI instead of polling currentUser().
 */
export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  const supabase = getClient();
  if (!supabase) return () => {};
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session?.user ?? null);
  });
  return () => subscription.unsubscribe();
}

/** The row shape stored in the `photos` table (edits/versions/faces as JSON). */
interface PhotoRow {
  id: string;
  user_id: string;
  name: string;
  size: number;
  last_modified: number;
  updated_at: number;
  record: PhotoRecord;
}

/**
 * A photo id as Postgres and Storage can hold it. Local ids contain a NUL character, which
 * both reject, so the cloud only ever sees this URL-safe form.
 */
export function toRemoteId(id: string): string {
  const binary = String.fromCharCode(...new TextEncoder().encode(id));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** The local id behind {@link toRemoteId}. */
export function fromRemoteId(remoteId: string): string {
  const binary = atob(remoteId.replaceAll('-', '+').replaceAll('_', '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** Progress callback for a sync run. */
export type SyncProgress = (done: number, total: number, phase: 'push' | 'pull') => void;

/** The storage path for a photo's original, namespaced per user. */
function originalPath(userId: string, id: string): string {
  return `${userId}/${toRemoteId(id)}`;
}

/**
 * Runs a two-way sync: push local photos newer/missing in the cloud, then pull
 * cloud photos newer/missing locally. Requires a signed-in user. Returns counts.
 */
export async function syncNow(
  onProgress?: SyncProgress,
): Promise<{ pushed: number; pulled: number }> {
  const supabase = getClient();
  if (!supabase) throw new Error('Sync is not configured.');
  const user = await currentUser();
  if (!user) throw new Error('Sign in to sync.');

  // --- Fetch both sides' index (id + updatedAt). ---
  const local = await getAllPhotos();
  const { data: remoteRows, error } = await supabase
    .from(PHOTOS_TABLE)
    .select('id, updated_at')
    .eq('user_id', user.id);
  if (error) throw error;
  const remoteAt = new Map(
    (remoteRows ?? []).map((r) => [fromRemoteId(r.id as string), r.updated_at as number]),
  );

  // --- Push: local rows newer than (or missing from) the cloud. ---
  const toPush = local.filter((p) => (remoteAt.get(p.id) ?? -1) < p.updatedAt);
  let pushed = 0;
  for (const record of toPush) {
    const blob = await getBlob(record.id);
    if (blob) {
      const { error: uploadError } = await supabase.storage
        .from(ORIGINALS_BUCKET)
        .upload(originalPath(user.id, record.id), blob, { upsert: true });
      if (uploadError) throw uploadError; // Else the row would say it is safely stored.
    }
    const row: PhotoRow = {
      id: toRemoteId(record.id),
      user_id: user.id,
      name: record.name,
      size: record.size,
      last_modified: record.lastModified,
      updated_at: record.updatedAt,
      record: { ...withoutPatches(record), id: toRemoteId(record.id) },
    };
    const { error: upErr } = await supabase.from(PHOTOS_TABLE).upsert(row);
    if (upErr) throw upErr;
    onProgress?.(++pushed, toPush.length, 'push');
  }

  // --- Pull: cloud rows newer than (or missing from) local. ---
  const localAt = new Map(local.map((p) => [p.id, p.updatedAt]));
  const stale = [...remoteAt].filter(([id, updatedAt]) => (localAt.get(id) ?? -1) < updatedAt);
  let pulled = 0;
  for (const [id] of stale) {
    const { data, error: rowErr } = await supabase
      .from(PHOTOS_TABLE)
      .select('record')
      .eq('id', toRemoteId(id))
      .single();
    if (rowErr) throw rowErr;
    const record = { ...(data as { record: PhotoRecord }).record, id };
    if (!(await getBlob(id))) {
      const { data: file } = await supabase.storage
        .from(ORIGINALS_BUCKET)
        .download(originalPath(user.id, id));
      if (file) await putBlob(id, file);
    }
    // Keep local edits if they are newer than what we're pulling.
    const existing = await getPhotoRecord(id);
    if (!existing || existing.updatedAt < record.updatedAt) {
      const patches = existing?.edits.patches ?? [];
      await putPhotoRecord({ ...record, edits: { ...record.edits, patches } });
    }
    onProgress?.(++pulled, stale.length, 'pull');
  }

  return { pushed, pulled };
}
