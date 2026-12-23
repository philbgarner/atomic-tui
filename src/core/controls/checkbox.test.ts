import { expect, it, vi } from 'vitest';
import { toColor } from '../buffer/color';
import { defaultTheme } from '../theme/theme';
import { testControl } from '../ui/testControl';
import { checkbox } from './checkbox';

it('switches with a click and with the keyboard', () => {
  const onChange = vi.fn();
  const t = testControl(checkbox, { label: 'Sound', onChange });
  expect(t.node.rect.cols).toBe(9);
  expect(t.text().split('\n')[0].trimEnd()).toBe('[ ] Sound');
  t.click(6, 0);
  t.frame();
  expect(t.text().split('\n')[0].trimEnd()).toBe('[✓] Sound');
  t.input.focus(t.node);
  t.frame();
  expect(t.cell(4, 0)?.fg).toBe(toColor(defaultTheme.colors.accent));
  expect([t.key(' '), t.key('Enter'), t.key('Enter', { repeat: true }), t.key('x')]).toEqual(['used', 'used', 'pass', 'pass']);
  expect(onChange.mock.calls.flat()).toEqual([true, false, true]);
});

it('does nothing when let go of outside, by the right button or when disabled', () => {
  const onChange = vi.fn();
  const t = testControl(checkbox, { label: 'Sound', onChange });
  t.pointer('down', 1, 0);
  t.pointer('up', 1, 3);
  t.click(1, 0, 2);
  t.node.update({ label: 'Sound', onChange, disabled: true });
  t.frame();
  t.click(1, 0);
  expect(onChange).not.toHaveBeenCalled();
});

it('leaves the value to a host that holds it', () => {
  const t = testControl(checkbox, { label: 'A long label', value: true, width: 10 });
  t.click(1, 0);
  t.frame();
  expect(t.text().split('\n')[0].trimEnd()).toBe('[✓] A lon…');
});
