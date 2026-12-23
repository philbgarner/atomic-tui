import { describe, expect, it, vi } from 'vitest';
import { createTheme, defaultTheme } from '../theme/theme';
import { LAYER_ORDER, defineControl, type NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button, type ButtonProps, type ButtonStyle } from './button';
import { stack } from './containers';
import { windowControl } from './window';

const { colors } = defaultTheme;
const setup = (props: Partial<NodeProps<ButtonProps, ButtonStyle>> = {}) => testControl(button, { label: 'Save', ...props });

describe('look', () => {
  it('is a filled block around its label', () => {
    const t = setup();
    expect(t.text()).toMatch(/^ {2}Save {2}/);
    expect(t.node.rect).toMatchObject({ cols: 8, rows: 1 });
    expect(t.cell(0, 0)).toMatchObject({ bg: colors.surfaceRaised, solid: true });
    t.node.update({ label: 'Save\nmore', width: 5, height: 3 });
    t.frame();
    expect(t.text().split('\n').slice(0, 3).map((line) => line.slice(0, 5))).toEqual(['     ', ' Sa… ', '     ']);
  });

  it('has a background for each state', () => {
    const t = setup({ label: [{ text: 'Sa', fg: '#00ff00' }, 've'] });
    const look = () => {
      t.frame();
      return [t.cell(0, 0)!.bg, t.cell(2, 0)!.fg];
    };
    const green = 0x00ff00ff;
    expect(look()).toEqual([colors.surfaceRaised, green]);
    t.pointer('move', 1, 0);
    expect(look()).toEqual([colors.hover, green]);
    t.pointer('down', 1, 0);
    expect(look()).toEqual([colors.pressed, green]);
    t.pointer('move', 1, 3);
    expect(look()).toEqual([colors.surfaceRaised, green]);
    t.pointer('up', 1, 3);
    t.input.focus(t.node);
    expect(look()).toEqual([colors.accent, colors.accentText]);
    t.node.update({ ...t.node.props, disabled: true });
    expect(look()).toEqual([colors.surfaceRaised, colors.disabled]);
  });

  it('shows what is behind a transparent background', () => {
    const t = setup({ style: { background: 'transparent' } });
    expect(t.cell(0, 0)!.bg).toBe(0);
  });
});

describe('pressing', () => {
  it('runs on a click with the left button, not when let go outside', () => {
    const onClick = vi.fn();
    const t = setup({ onClick });
    t.click(1, 0, 2);
    t.pointer('down', 1, 0);
    t.pointer('up', 1, 3);
    expect(onClick).not.toHaveBeenCalled();
    t.click(1, 0);
    expect(onClick).toHaveBeenCalledTimes(1);
    // The game keeps the keys.
    expect(t.input.hasKeyboard).toBe(false);
  });

  it('runs on Enter and Space, not while they are held or when disabled', () => {
    const onClick = vi.fn();
    const t = setup({ onClick });
    t.input.focus(t.node);
    expect([t.key('Enter'), t.key(' ')]).toEqual(['used', 'used']);
    t.key('Enter', { repeat: true });
    expect(onClick).toHaveBeenCalledTimes(2);
    t.node.update({ ...t.node.props, disabled: true });
    t.frame();
    t.key('Enter');
    t.click(1, 0);
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

describe('shortcut', () => {
  const press = (t: ReturnType<typeof testControl>, key = 's') => t.key(key, { ctrl: true });

  it('runs from anywhere, and follows its prop', () => {
    const onClick = vi.fn();
    const t = setup({ onClick, shortcut: 'Ctrl+S' });
    expect(press(t)).toBe('used');
    t.node.update({ ...t.node.props, shortcut: 'Ctrl+D' });
    t.frame();
    expect([press(t), press(t, 'd')]).toEqual(['pass', 'used']);
    expect(onClick).toHaveBeenCalledTimes(2);
    t.ui.root.setChildren([]);
    t.frame();
    expect(press(t, 'd')).toBe('pass');
  });

  it('does not run while hidden or disabled', () => {
    const t = setup({ shortcut: 'Ctrl+S' });
    for (const props of [{ hidden: true }, { disabled: true }]) {
      t.node.update({ ...t.node.props, hidden: false, disabled: false, ...props });
      t.frame();
      expect(press(t)).toBe('pass');
    }
  });

  it('runs under a modal only when it is in it', () => {
    const [inside, outside] = [vi.fn(), vi.fn()];
    const modal = createNode(
      defineControl<object, unknown>({ name: 'modal', layer: LAYER_ORDER.dialog, content: () => ({ direction: 'column' }), modal: () => ({}) }),
      {},
    );
    const out = createNode(button, { label: 'Out', onClick: outside, shortcut: 'Ctrl+S' });
    modal.setChildren([createNode(button, { label: 'In', onClick: inside, shortcut: 'Ctrl+D' })]);
    const t = testControl(stack, {}, { children: [out, modal] });
    expect([press(t), press(t, 'd')]).toEqual(['blocked', 'used']);
    expect([outside, inside].map((fn) => fn.mock.calls.length)).toEqual([0, 1]);
  });

  it('does not run while the window around it closes', () => {
    const onClick = vi.fn();
    const node = createNode(windowControl, {});
    node.setChildren([createNode(button, { label: 'OK', onClick, shortcut: 'Ctrl+S' })]);
    const t = testControl(stack, {}, { theme: createTheme(), children: [node] });
    t.frame(500); // it has finished opening
    node.update({ open: false });
    t.frame();
    expect([node.shown, press(t)]).toEqual([true, 'pass']);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('reports a wrong one without keeping the old', () => {
    const t = setup({ shortcut: 'Ctrl+S' });
    t.node.update({ label: 'Save', shortcut: 'Ctrl+' });
    expect(() => t.frame()).toThrow('Invalid shortcut');
    expect(press(t)).toBe('pass');
  });
});
