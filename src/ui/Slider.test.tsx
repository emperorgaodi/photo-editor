// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { Slider } from '@/ui/Slider';

/** Wrapper that owns the value, mirroring how panels use the slider. */
function ControlledSlider(props: { onCommit?: (value: number) => void; disabled?: boolean }) {
  const [value, setValue] = useState(0);
  return (
    <Slider
      label="Exposure"
      value={value}
      min={-5}
      max={5}
      step={0.05}
      defaultValue={0}
      onChange={setValue}
      onCommit={props.onCommit}
      disabled={props.disabled}
      format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`}
    />
  );
}

const getSlider = () => screen.getByRole('slider', { name: 'Exposure' });

describe('Slider', () => {
  test('exposes a labelled slider with a formatted value to assistive tech', () => {
    render(<ControlledSlider />);
    const slider = getSlider();
    expect(slider).toHaveValue('0');
    expect(slider).toHaveAttribute('aria-valuetext', '0.00');
  });

  test('arrow keys move by one step', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);
    getSlider().focus();

    await user.keyboard('{ArrowRight}');
    expect(getSlider()).toHaveValue('0.05');

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(getSlider()).toHaveValue('-0.05');
  });

  test('Shift+arrow moves by ten steps', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);
    getSlider().focus();

    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(getSlider()).toHaveValue('0.5');
  });

  test('Home and End jump to the extremes', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);
    getSlider().focus();

    await user.keyboard('{End}');
    expect(getSlider()).toHaveValue('5');

    await user.keyboard('{Home}');
    expect(getSlider()).toHaveValue('-5');
  });

  test('reports a commit once per key press', async () => {
    const onCommit = vi.fn();
    const user = userEvent.setup();
    render(<ControlledSlider onCommit={onCommit} />);
    getSlider().focus();

    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(onCommit).toHaveBeenLastCalledWith(0.1);
  });

  test('double-clicking the label restores the default value', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);
    getSlider().focus();
    await user.keyboard('{End}');
    expect(getSlider()).toHaveValue('5');

    await user.dblClick(screen.getByText('Exposure'));
    expect(getSlider()).toHaveValue('0');
  });

  test('accepts an exact value typed into the readout', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);

    await user.click(screen.getByRole('button', { name: 'Edit Exposure value' }));
    const field = screen.getByRole('textbox', { name: 'Exposure value' });
    await user.clear(field);
    await user.type(field, '1.25{Enter}');

    expect(getSlider()).toHaveValue('1.25');
  });

  test('discards unparseable typed input and keeps the current value', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);

    await user.click(screen.getByRole('button', { name: 'Edit Exposure value' }));
    const field = screen.getByRole('textbox', { name: 'Exposure value' });
    await user.clear(field);
    await user.type(field, 'abc{Enter}');

    expect(getSlider()).toHaveValue('0');
  });

  test('Escape cancels an in-progress edit', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider />);

    await user.click(screen.getByRole('button', { name: 'Edit Exposure value' }));
    const field = screen.getByRole('textbox', { name: 'Exposure value' });
    await user.clear(field);
    await user.type(field, '3{Escape}');

    expect(getSlider()).toHaveValue('0');
    expect(screen.getByRole('button', { name: 'Edit Exposure value' })).toBeInTheDocument();
  });

  test('ignores keyboard input when disabled', async () => {
    const user = userEvent.setup();
    render(<ControlledSlider disabled />);

    expect(getSlider()).toBeDisabled();
    await user.keyboard('{ArrowRight}');
    expect(getSlider()).toHaveValue('0');
  });
});
