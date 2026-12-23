import { describe, expect, it, vi } from 'vitest';
import { defaultTheme } from 'atomic-tui';
import { setInteraction } from '../../src/core/ui/node';
import { testControl, type TestControl } from '../../src/core/ui/testControl';
import { flipToggle, toggle, type ToggleView } from './toggle';

const line = (t: TestControl) => t.text().split('\n')[0].trimEnd();
const { colors } = defaultTheme;

it('holds its own value', () => {
  const onChange = vi.fn();
  const t = testControl(toggle, { label: 'Sound', defaultValue: true, onChange });
  expect(line(t)).toBe('✓ Sound');
  flipToggle(t.node.view as ToggleView);
  t.frame();
  expect(line(t)).toBe('• Sound');
  expect(onChange).toHaveBeenCalledWith(false);
});

it('leaves the value to the host', () => {
  const onChange = vi.fn();
  const t = testControl(toggle, { label: 'Sound', value: false, onChange });
  flipToggle(t.node.view as ToggleView);
  t.frame();
  expect(onChange).toHaveBeenCalledWith(true);
  expect(line(t)).toBe('• Sound');
  t.node.update({ label: 'Sound', value: true, onChange });
  t.frame();
  expect(line(t)).toBe('✓ Sound');
});

it('shows hover, focus and disabled', () => {
  const t = testControl(toggle, { label: 'Sound' });
  expect(t.cell(2, 0)).toMatchObject({ fg: colors.text, bg: 0 });
  setInteraction(t.node, { hovered: true, focused: true });
  t.frame();
  expect(t.cell(2, 0)).toMatchObject({ fg: colors.accent, bg: colors.hover });
  t.node.update({ label: 'Sound', disabled: true });
  t.frame();
  expect(t.cell(0, 0)).toMatchObject({ fg: colors.disabled, bg: 0 });
});

describe('input', () => {
  const setup = (disabled = false) => {
    const onChange = vi.fn();
    return { onChange, t: testControl(toggle, { label: 'Sound', disabled, onChange }) };
  };

  it('flips on a click', () => {
    const { t, onChange } = setup();
    t.click(3, 0, 2);
    t.pointer('down', 3, 0);
    t.pointer('up', 3, 2);
    expect(onChange).not.toHaveBeenCalled();
    t.click(3, 0);
    expect(onChange.mock.calls).toEqual([[true]]);
  });

  it('flips on Enter and Space, once per press', () => {
    const { t, onChange } = setup();
    expect(t.key('Enter')).toBe('pass');
    t.input.focus(t.node);
    expect(t.key('Enter')).toBe('used');
    expect(t.key('Enter', { repeat: true })).toBe('pass');
    expect(t.key(' ')).toBe('used');
    expect(t.key('Enter', { ctrl: true })).toBe('pass');
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it('does nothing while disabled', () => {
    const { t, onChange } = setup(true);
    t.click(3, 0);
    expect(t.input.focus(t.node)).toBe(false);
    t.key('Enter');
    expect(onChange).not.toHaveBeenCalled();
  });
});

it('takes a style', () => {
  const t = testControl(toggle, { label: 'Sound', style: { offGlyph: '-', mark: '#00ff00' } });
  expect(line(t)).toBe('- Sound');
  expect(t.cell(0, 0)?.fg).toBe(0x00ff00ff);
});
