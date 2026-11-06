import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ImportPickerDialog } from '@/app/ImportPickerDialog';

afterEach(cleanup);

test('imports only the checked photos and ignores non-images', () => {
  const a = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
  const b = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
  const notes = new File(['n'], 'notes.txt', { type: 'text/plain' });
  const onImport = vi.fn();
  render(
    <ImportPickerDialog
      folder="Trip"
      files={[a, b, notes]}
      onImport={onImport}
      onCancel={() => {}}
    />,
  );

  expect(screen.getByLabelText(/2 \/ 2 selected/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('b.jpg'));
  fireEvent.click(screen.getByRole('button', { name: 'Import 1' }));

  expect(onImport).toHaveBeenCalledWith([a]);
});
