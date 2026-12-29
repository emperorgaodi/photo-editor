/** Where an export is written, and what happens when that name is already taken. */
import { downloadBlob } from '@/io/export';

export type ExistingFiles = 'ask' | 'overwrite' | 'skip' | 'rename';

export interface ExportFile {
  name: string;
  blob: Blob;
}

async function isTaken(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false;
    throw error;
  }
}

/** The folder an export goes in, or `null` when the browser downloads it instead. */
export async function openExportFolder(
  folder: FileSystemDirectoryHandle | null,
  subfolder: string | null,
): Promise<FileSystemDirectoryHandle | null> {
  if (!folder || !subfolder) return folder;
  return folder.getDirectoryHandle(subfolder, { create: true });
}

/**
 * The name to export under, or `null` to write nothing. `namesFor` lists every file one
 * export writes, so a sidecar from another app is not replaced without asking either.
 */
export async function chooseExportName(
  dir: FileSystemDirectoryHandle | null,
  name: string,
  existing: ExistingFiles,
  confirmReplace: (name: string) => boolean,
  namesFor: (name: string) => string[] = (only) => [only],
): Promise<string | null> {
  // Browsers never overwrite a download: they add a number themselves.
  if (!dir || existing === 'overwrite') return name;
  const firstTaken = async (candidate: string): Promise<string | undefined> => {
    for (const file of namesFor(candidate)) if (await isTaken(dir, file)) return file;
    return undefined;
  };
  const taken = await firstTaken(name);
  if (!taken) return name;
  if (existing === 'skip') return null;
  if (existing === 'ask') return confirmReplace(taken) ? name : null;
  const dot = name.lastIndexOf('.');
  for (let n = 2; ; n += 1) {
    const candidate = `${name.slice(0, dot)}-${n}${name.slice(dot)}`;
    if (!(await firstTaken(candidate))) return candidate;
  }
}

/** Writes into `dir`, or downloads when there is none. */
export async function writeExport(
  dir: FileSystemDirectoryHandle | null,
  { name, blob }: ExportFile,
): Promise<void> {
  if (!dir) {
    downloadBlob(blob, name);
    return;
  }
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writable.write(blob);
  await writable.close();
}
