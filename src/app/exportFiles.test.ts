import { expect, test, vi } from 'vitest';
import { chooseExportName } from '@/app/exportFiles';

function folderWith(...names: string[]): FileSystemDirectoryHandle {
  return {
    getFileHandle: async (name: string) => {
      if (!names.includes(name)) throw new DOMException('missing', 'NotFoundError');
      return {};
    },
  } as unknown as FileSystemDirectoryHandle;
}

const never = () => {
  throw new Error('should not ask');
};

test('a free name is used as it is, without asking', async () => {
  expect(await chooseExportName(folderWith(), 'a.jpg', 'ask', never)).toBe('a.jpg');
});

test('each Existing Files choice does what it says', async () => {
  const dir = folderWith('a.jpg', 'a-2.jpg');
  expect(await chooseExportName(dir, 'a.jpg', 'overwrite', never)).toBe('a.jpg');
  expect(await chooseExportName(dir, 'a.jpg', 'skip', never)).toBeNull();
  expect(await chooseExportName(dir, 'a.jpg', 'rename', never)).toBe('a-3.jpg');
  expect(await chooseExportName(dir, 'a.jpg', 'ask', () => true)).toBe('a.jpg');
  expect(await chooseExportName(dir, 'a.jpg', 'ask', () => false)).toBeNull();
});

test('an existing sidecar is protected too', async () => {
  const ask = vi.fn(() => false);
  const both = (name: string) => [name, name.replace('.jpg', '.xmp')];
  expect(await chooseExportName(folderWith('a.xmp'), 'a.jpg', 'ask', ask, both)).toBeNull();
  expect(ask).toHaveBeenCalledWith('a.xmp');
});

test('a folder that cannot be read is an error, not a free name', async () => {
  const dir = {
    getFileHandle: async () => {
      throw new DOMException('denied', 'NotAllowedError');
    },
  } as unknown as FileSystemDirectoryHandle;
  await expect(chooseExportName(dir, 'a.jpg', 'ask', never)).rejects.toThrow('denied');
});
