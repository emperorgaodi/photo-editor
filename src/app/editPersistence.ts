/**
 * Wires the edit store to the IndexedDB library (idx20): edits become per-photo
 * and survive a reload. This is the app-layer glue the framework-free
 * `library/db.ts` deliberately leaves out.
 *
 * - Opening a photo loads its stored edits (or resets to defaults for a new one)
 *   and stores the original bytes so a reload can restore it without a re-pick.
 * - A 500 ms-debounced autosave writes the current photo's edits as they change.
 * - On startup, the most recently edited photo is re-decoded and re-shown.
 */
import { isSuperseded } from '@/app/photoLoader';
import { writeCatalog, readAndMergeCatalog } from '@/library/catalogSync';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { EditMigrationError, migrate, toEditState, type EditState } from '@/edits/migrate';
import { createDefaultEdits } from '@/edits/ranges';
import { readMetadata } from '@/io/exif';
import {
  checkStoragePressure,
  getBlob,
  getMostRecentPhoto,
  getPhotoRecord,
  photoIdFor,
  putBlob,
  putPhotoRecord,
  restorePhotoRecord,
  updatePhotoRecord,
} from '@/library/db';
import { useEditStore } from '@/store/editStore';
import { useLibraryStore } from '@/store/libraryStore';
import { useMetadataStore } from '@/store/metadataStore';
import { usePhotoStore } from '@/store/photoStore';
import { useToolStore } from '@/store/toolStore';
import { useVersionStore } from '@/store/versionStore';

/** Debounce window for autosave (ARCHITECTURE §8). */
const AUTOSAVE_MS = 500;
/** Debounce window for writing the sync catalog after a save. */
const SYNC_WRITE_MS = 5000;

/** The photo autosave currently targets, or null when none is loadable. */
let currentPhotoId: string | null = null;

/** Id of the photo currently open for editing, or `null` when none (or it could not be saved). */
export function getCurrentPhotoId(): string | null {
  return currentPhotoId;
}

/** The id of the most recent open, so a slow metadata parse can't clobber a newer photo. */
let latestOpenedId: string | null = null;

/** Pending autosave timer handle (module-scoped so flushPendingSave can clear it). */
let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
let autosavePending = false;
let syncWriteTimer: ReturnType<typeof setTimeout> | undefined;

/** Opens a photo on the GPU, then loads or resets its edits. */
export type OpenFile = (file: File) => Promise<void>;

/** The edits on screen, in their stored form. */
function currentEditState(): EditState {
  const { params, geometry, curve, locals, retouch, redEye, patches } = useEditStore.getState();
  return toEditState(params, geometry, curve, locals, retouch, patches, redEye);
}

async function persistRecord(id: string, file: File): Promise<void> {
  await putPhotoRecord({
    id,
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    edits: currentEditState(),
    updatedAt: Date.now(),
  });
  const pressure = await checkStoragePressure();
  // ponytail: console warning only; a user-facing quota toast is owner-copy work (follow-up).
  if (pressure.isNearLimit) {
    console.warn(
      `Local storage is ${Math.round(pressure.ratio * 100)}% full; saved edits may start to fail.`,
    );
  }
}

/**
 * Opens `file` through `open` (which puts it on the GPU), then makes its edits
 * per-photo: a photo with stored edits gets them back; a new one is reset to
 * defaults and its original bytes are kept for a later reload.
 *
 * @param id The library id. Pass it for a stored photo: a virtual copy's id cannot be
 *   derived from its file.
 * @throws Whatever `open` throws (e.g. DecodeError) — persistence is left untouched.
 */
export async function openPhotoWithPersistence(
  open: OpenFile,
  file: File,
  id: string = photoIdFor(file),
): Promise<void> {
  latestOpenedId = id;
  await open(file);

  // Metadata is derived from the file, not an edit; parse it off the main flow.
  // Guard against a superseded open overwriting a newer photo's metadata.
  useMetadataStore.getState().setMetadata(null);
  void readMetadata(file).then((metadata) => {
    if (latestOpenedId === id) useMetadataStore.getState().setMetadata(metadata);
  });

  // The previous photo stays editable while this one decodes, so save it only now.
  await flushPendingSave();
  // Strokes painted but not yet removed belong to the photo that was on screen.
  useToolStore.getState().clearRemoveDabs();
  const record = await getPhotoRecord(id);
  if (latestOpenedId !== id) return; // Another photo was opened meanwhile.
  if (record) {
    if (record.deletedAt) void restorePhotoRecord(id);
    useVersionStore.getState().setPhoto(id, record.versions ?? []);
    try {
      const state = migrate(record.edits);
      currentPhotoId = id;
      useEditStore.getState().loadState({
        params: state.global,
        geometry: state.geometry,
        curve: state.curve,
        locals: state.locals,
        retouch: state.retouch,
        redEye: state.redEye ?? [],
        patches: state.patches,
      });
      return;
    } catch (error) {
      if (!(error instanceof EditMigrationError)) throw error;
      // Newer/broken stored edits: open with defaults but never overwrite the stored
      // JSON (ARCHITECTURE §7), so disable autosave for this photo.
      currentPhotoId = null;
      console.warn(`Could not load saved edits for "${file.name}": ${error.message}`);
      useEditStore.getState().loadState({
        params: createDefaultEdits(false),
        geometry: IDENTITY_GEOMETRY,
        curve: defaultChannelCurves(),
        locals: [],
        retouch: [],
        redEye: [],
        patches: [],
      });
      return;
    }
  }

  currentPhotoId = id;
  useVersionStore.getState().setPhoto(id, []);
  useEditStore.getState().loadState({
    params: createDefaultEdits(false),
    geometry: IDENTITY_GEOMETRY,
    curve: defaultChannelCurves(),
    locals: [],
    retouch: [],
    redEye: [],
    patches: [],
  });
  try {
    await putBlob(id, file);
    await persistRecord(id, file);
  } catch (error) {
    // Some browsers (Safari private mode, WebKit on Windows) refuse to store Files in
    // IndexedDB. The photo is already on screen, so keep it open but session-only.
    if (latestOpenedId === id) currentPhotoId = null;
    console.warn(`Could not save "${file.name}" to the library: ${String(error)}`);
  }
}

async function saveCurrentEdits(): Promise<void> {
  autosavePending = false;
  const id = currentPhotoId;
  if (!id) return;
  // Taken before any await: by the time the database answers, another photo's edits may be
  // on screen, and they must not be written over this one's.
  const edits = currentEditState();
  try {
    await updatePhotoRecord(id, (record) => ({ ...record, edits, updatedAt: Date.now() }));
  } catch (error) {
    console.warn(`Could not save the latest edits: ${String(error)}`);
    return;
  }
  // Schedule a debounced catalog write to the sync folder (if one is set).
  clearTimeout(syncWriteTimer);
  syncWriteTimer = setTimeout(() => void writeCatalog(), SYNC_WRITE_MS);
}

/**
 * Flushes any pending autosave immediately. Call before reading from DB when
 * re-opening a photo to avoid the race where debounced save hasn't fired yet.
 */
export async function flushPendingSave(): Promise<void> {
  if (!autosavePending) return;
  clearTimeout(autosaveTimer);
  await saveCurrentEdits();
}

/**
 * Starts debounced autosave of the current photo's edits, which also saves at once when
 * the tab is hidden or closed. Returns a stop function that saves what is pending.
 */
export function startEditAutosave(): () => void {
  const unsubscribe = useEditStore.subscribe((state, previous) => {
    if (
      state.params === previous.params &&
      state.geometry === previous.geometry &&
      state.curve === previous.curve &&
      state.locals === previous.locals &&
      state.retouch === previous.retouch &&
      state.redEye === previous.redEye &&
      state.patches === previous.patches
    ) {
      return;
    }
    if (!currentPhotoId) return;
    clearTimeout(autosaveTimer);
    autosavePending = true;
    autosaveTimer = setTimeout(() => void saveCurrentEdits(), AUTOSAVE_MS);
  });
  const saveNow = () => void flushPendingSave();
  // Phones often kill a hidden tab without any further event, so this is the last chance.
  document.addEventListener('visibilitychange', saveNow);
  window.addEventListener('pagehide', saveNow);
  return () => {
    document.removeEventListener('visibilitychange', saveNow);
    window.removeEventListener('pagehide', saveNow);
    unsubscribe();
    saveNow();
  };
}

/**
 * Re-opens the most recently edited photo from storage, if any.
 *
 * @returns The restored file's name, or null when there is nothing to restore.
 */
export async function restoreLastPhoto(open: OpenFile): Promise<string | null> {
  // Pull any newer edits from the sync folder before deciding which photo to restore.
  await readAndMergeCatalog();
  const record = await getMostRecentPhoto();
  if (!record) return null;
  const blob = await getBlob(record.id);
  if (!blob || latestOpenedId) return null; // The user already opened something else.
  const file = new File([blob], record.name, { lastModified: record.lastModified });
  await openPhotoWithPersistence(open, file, record.id);
  return record.name;
}

/**
 * Opens a catalogued photo (from the library grid) by id: rebuilds its `File`
 * from the stored blob and opens it through persistence. Progress and failures show in
 * the photo store. Returns the file name, or null if it did not open.
 */
export async function openStoredPhoto(open: OpenFile, id: string): Promise<string | null> {
  const record = await getPhotoRecord(id);
  if (!record) return null;
  const { startLoading, finishLoading, failLoading } = usePhotoStore.getState();
  const { name, lastModified } = record;
  startLoading(name);
  try {
    const blob = await getBlob(id);
    // Draft copy pending owner sign-off.
    if (!blob) throw new Error('Its original file is not on this device.');
    await openPhotoWithPersistence(open, new File([blob], name, { lastModified }), id);
    finishLoading(name);
    return name;
  } catch (error) {
    // A newer open took over and owns the status now.
    if (!isSuperseded(error)) {
      const reason = error instanceof Error ? ` ${error.message}` : '';
      failLoading(`Couldn't open "${name}".${reason}`);
    }
    return null;
  }
}

/**
 * Pastes the copied settings onto the open photo (undoable) and every other
 * photo selected in the library/filmstrip (written straight to their records).
 */
export async function pasteSettingsToSelection(): Promise<void> {
  const { clipboard, pasteSettings } = useEditStore.getState();
  if (!clipboard) return;
  pasteSettings();
  const { params, geometry, curve, locals, retouch, redEye } = clipboard;
  for (const id of useLibraryStore.getState().selectedIds) {
    if (id === currentPhotoId) continue;
    await updatePhotoRecord(id, (record) => {
      // Fill patches are pixels of one particular photo, so each photo keeps its own.
      const { patches } = record.edits;
      const edits = toEditState(params, geometry, curve, locals, retouch, patches, redEye);
      return { ...record, edits, updatedAt: Date.now() };
    });
  }
}
