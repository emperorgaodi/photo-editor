/**
 * Folder import via the File System Access API (M6). Walks a picked directory
 * (recursively) and returns every file in it; the caller filters and imports.
 * Only Chromium-family browsers expose `showDirectoryPicker`, so callers must
 * feature-detect with `isDirectoryPickerSupported` and fall back to the
 * multi-file `<input>` elsewhere.
 *
 * ponytail: the directory handle is not persisted — re-importing needs a fresh
 * pick. Storing the handle in IndexedDB and re-requesting permission (so a folder
 * can be re-scanned on return) is the follow-up the issue calls for.
 */

/** True when the browser can pick a directory (Chromium family). */
export function isDirectoryPickerSupported(): boolean {
  return (
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
    'function'
  );
}

/** Recursively collects every file under `dir` (depth-first). */
async function collectFiles(dir: FileSystemDirectoryHandle): Promise<File[]> {
  const files: File[] = [];
  // `values()` is an async iterator of the directory's entries.
  for await (const entry of (
    dir as unknown as {
      values: () => AsyncIterable<FileSystemHandle>;
    }
  ).values()) {
    if (entry.kind === 'file') {
      files.push(await (entry as FileSystemFileHandle).getFile());
    } else {
      files.push(...(await collectFiles(entry as FileSystemDirectoryHandle)));
    }
  }
  return files;
}

/**
 * Opens the directory picker and returns every file in the chosen folder tree,
 * or `null` if the user cancelled. Throws only on an unexpected failure.
 */
export async function pickFolderFiles(): Promise<{ name: string; files: File[] } | null> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: () => Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker;
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await picker();
  } catch (error) {
    // The user dismissing the picker rejects with an AbortError — treat as cancel.
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  return { name: handle.name, files: await collectFiles(handle) };
}
