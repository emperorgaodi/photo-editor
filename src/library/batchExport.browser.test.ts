/** Everything that saves a photo must leave out sections the user switched off, as the preview does. */
import JSZip from 'jszip';
import { afterEach, expect, test } from 'vitest';
import { renderExport } from '@/app/ExportDialog';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { toEditState } from '@/edits/migrate';
import { createDefaultEdits } from '@/edits/ranges';
import { Renderer } from '@/engine/renderer';
import { exportPhotosToZip } from '@/library/batchExport';
import { deletePhotoRecord, photoIdFor, putBlob, putPhotoRecord } from '@/library/db';
import { useEditStore } from '@/store/editStore';
import { useUiStore } from '@/store/uiStore';

const GREY = 128;
const darkened = { ...createDefaultEdits(false), exposure: -3 };
const file = await greyPhoto();
const id = photoIdFor(file);

async function greyPhoto(): Promise<File> {
  const canvas = new OffscreenCanvas(16, 16);
  const context = canvas.getContext('2d')!;
  context.fillStyle = `rgb(${GREY} ${GREY} ${GREY})`;
  context.fillRect(0, 0, 16, 16);
  return new File([await canvas.convertToBlob()], 'grey.png', { type: 'image/png' });
}

async function brightness(blob: Blob): Promise<number> {
  const bitmap = await createImageBitmap(blob);
  const context = new OffscreenCanvas(16, 16).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(8, 8, 1, 1).data[0]!;
}

async function batchExport(): Promise<Blob> {
  await putBlob(id, file);
  await putPhotoRecord({
    id,
    name: file.name,
    size: file.size,
    lastModified: file.lastModified,
    edits: toEditState(darkened, IDENTITY_GEOMETRY, defaultChannelCurves()),
    updatedAt: 1,
  });
  const { blob, failed } = await exportPhotosToZip([id], () => {});
  expect(failed).toEqual([]);
  const zip = await JSZip.loadAsync(blob);
  return new Blob([await Object.values(zip.files)[0]!.async('arraybuffer')]);
}

async function singleExport(): Promise<Blob> {
  const renderer = new Renderer(document.createElement('canvas'));
  const bitmap = await createImageBitmap(file);
  try {
    renderer.setImage(id, bitmap);
    useEditStore.setState({ params: darkened });
    return await renderExport(renderer, {
      format: 'png',
      quality: 1,
      colorSpace: 'srgb',
      longEdge: null,
    });
  } finally {
    bitmap.close();
    renderer.dispose();
  }
}

afterEach(async () => {
  useUiStore.setState({ disabledSections: [] });
  useEditStore.setState({ params: createDefaultEdits(false) });
  await deletePhotoRecord(id);
});

test.each([
  ['export', singleExport],
  ['batch export', batchExport],
])('%s leaves out a section only while it is switched off', async (_name, run) => {
  expect(await brightness(await run())).toBeLessThan(GREY / 2);

  useUiStore.setState({ disabledSections: ['basic'] });

  expect(Math.abs((await brightness(await run())) - GREY)).toBeLessThanOrEqual(2);
});
