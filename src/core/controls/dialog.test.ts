import { describe, expect, it, vi } from 'vitest';
import { createTheme } from '../theme/theme';
import { LAYER_ORDER, type NodeProps } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { stack } from './containers';
import { dialogControl, type DialogProps, type DialogStyle } from './dialog';
import { list } from './list';
import { scrollBox } from './scroll';
import { menu } from './menu';
import { text } from './text';

const still = createTheme({ animations: false });
const BUTTONS = [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes' }];
const find = (node: UiNode, name: string): UiNode | undefined => node.children.find(({ def }) => def.name === name);

/** On a 40 x 12 screen. The pointer takes grid cells. */
function setup(props: NodeProps<DialogProps, DialogStyle> = {}, theme = still, children: UiNode[] = [], others: UiNode[] = []) {
  const calls = { onSelect: vi.fn(), onClose: vi.fn() };
  const node = createNode(dialogControl, { message: 'Really quit?', buttons: BUTTONS, ...calls, ...props });
  node.setChildren(children);
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 40, rows: 12, theme, children: [...others, node] });
  return {
    ...t, node, calls,
    sheet: () => find(node, 'dialogSheet'),
    lines: () => node.layer!.buffer.toText().split('\n'),
    buttons: () => find(node, 'buttonRow')!.children,
    set: (more: NodeProps<DialogProps, DialogStyle>) => node.update({ ...node.props, ...more }),
  };
}

describe('look', () => {
  it('has the message, the children and the buttons at the right', () => {
    const t = setup({ title: 'Quit', onClose: undefined }, still, [createNode(text, { text: 'child' })]);
    expect(t.lines()).toEqual([
      '┌─ Quit ───────────────┐', '│ Really quit?         │', '│                      │', '│ child                │',
      '│                      │', '│        No      Yes   │', '└──────────────────────┘',
    ]);
    expect(t.node.layer!.order).toBe(LAYER_ORDER.dialog);
  });

  it('wraps a long message', () => {
    const t = setup({ message: 'word '.repeat(20), maxWidth: 30, buttons: [] });
    expect(t.node.rect).toMatchObject({ cols: 30, rows: 6 });
    expect(find(t.node, 'buttonRow')).toBeUndefined();
  });
});

describe('answers', () => {
  it('reports the button and does not close by itself', () => {
    const t = setup();
    expect(t.input.focused).toBe(t.buttons()[0]);
    t.key('ArrowRight');
    t.key('Enter');
    const { x, y } = t.buttons()[0].rect;
    t.click(x + 1, y);
    expect(t.calls.onSelect.mock.calls).toEqual([['yes'], ['no']]);
    expect(t.node.shown).toBe(true);
  });

  it('closes by Escape, if the host lets it', () => {
    const t = setup();
    t.key('Escape');
    expect(t.calls.onClose).toHaveBeenCalledTimes(1);
    t.node.update({ buttons: BUTTONS });
    t.frame();
    expect(t.key('Escape')).toBe('used');
    t.frame();
    expect(t.input.modal).toBe(t.node);
  });

  it('closes by a press outside only with closeOnOutside', () => {
    const t = setup();
    expect(t.sheet()!.shown).toBe(true);
    t.click(0, 0);
    expect(t.calls.onClose).not.toHaveBeenCalled();
    t.set({ closeOnOutside: true });
    t.frame();
    t.click(0, 0);
    expect(t.calls.onClose).toHaveBeenCalledTimes(1);
    t.click(20, 6);
    expect(t.calls.onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps a disabled button from answering', () => {
    const t = setup({ buttons: [{ ...BUTTONS[0], disabled: true }, BUTTONS[1]] });
    expect(t.input.focused).toBe(t.buttons()[1]);
  });
});

describe('the sheet', () => {
  it('covers the screen just behind the dialog, for the eye only', () => {
    const t = setup();
    const { layer, rect } = t.sheet()!;
    expect(rect).toEqual({ x: 0, y: 0, cols: 40, rows: 12 });
    expect(layer!.buffer.get(0, 0)).toMatchObject({ bg: 0x00000099, solid: false });
    expect([layer!.opacity, layer!.order]).toEqual([1, LAYER_ORDER.dialog]);
    expect(t.layers.layers.slice(-2)).toEqual([layer, t.node.layer]);
    t.resize(50, 15);
    expect(t.sheet()!.rect).toMatchObject({ cols: 50, rows: 15 });
  });

  it('stays put while the dialog is dragged', () => {
    const t = setup();
    const { x, y } = t.node.rect;
    t.pointer('move', x + 2, y);
    t.pointer('down', x + 2, y);
    t.pointer('move', x + 5, y + 2);
    t.pointer('up', x + 5, y + 2);
    t.frame();
    expect([t.node.rect.x - x, t.node.rect.y - y, t.sheet()!.layer!.x, t.sheet()!.layer!.y]).toEqual([3, 2, 0, 0]);
  });

  it('is between two dialogs', () => {
    const second = createNode(dialogControl, { message: 'Sure?', x: 0, y: 0 });
    const t = setup({}, still, [], [second]);
    const sheet = find(second, 'dialogSheet')!;
    const order = () => t.layers.layers.slice(1);
    expect(order()).toEqual([sheet.layer, second.layer, t.sheet()!.layer, t.node.layer]);
    t.ui.raise(second);
    t.frame();
    expect(order()).toEqual([t.sheet()!.layer, t.node.layer, sheet.layer, second.layer]);
    expect(t.input.modal).toBe(second);
  });

  it('can be left out, or turned off later', () => {
    expect(setup({ dim: false }).layers.layers).toHaveLength(2);
    const t = setup();
    t.set({ dim: false });
    t.frame();
    expect([t.sheet(), t.layers.layers.length]).toEqual([undefined, 2]);
  });
});

describe('opening and closing', () => {
  it('fades the sheet while the frame grows, both ways', () => {
    const t = setup({}, createTheme());
    const { layer } = t.sheet()!;
    expect([layer!.opacity, t.node.layer!.visible]).toEqual([0, false]);
    t.frame(16);
    t.frame(90);
    expect(layer!.opacity).toBeGreaterThan(0);
    expect(layer!.opacity).toBeLessThan(1);
    t.frame(500);
    t.frame(900);
    expect([layer!.opacity, t.node.layer!.visible]).toEqual([1, true]);
    t.set({ open: false });
    for (const time of [916, 932, 990]) t.frame(time);
    expect([t.node.shown, layer!.opacity > 0 && layer!.opacity < 1, t.input.modal]).toEqual([true, true, null]);
    expect(t.input.over(1, 1)).toBe('outside');

    // Turned round half-way.
    t.set({ open: true });
    for (const time of [1000, 1300, 1600, 1900]) t.frame(time);
    expect([layer!.opacity, t.sheet()!.layer, t.node.layer!.visible, t.input.modal]).toEqual([1, layer, true, t.node]);

    t.set({ open: false });
    for (const time of [2000, 2300, 2600, 2900]) t.frame(time);
    expect([t.node.shown, t.layers.layers.length]).toEqual([false, 1]);
  });

  it('is there and gone at once without animations', () => {
    const t = setup();
    expect([t.sheet()!.layer!.opacity, t.node.layer!.visible]).toEqual([1, true]);
    t.set({ open: false });
    t.frame();
    t.frame();
    expect(t.layers.layers).toHaveLength(1);
    t.set({ open: true });
    t.frame();
    expect([t.sheet()!.layer!.opacity, t.input.focused]).toEqual([1, t.buttons()[0]]);
  });

  it('answers once: a second Enter while it closes goes nowhere', () => {
    const opener = createNode(button, { label: 'Open' });
    const t = setup({}, createTheme(), [], [opener]);
    t.frame(500);
    t.calls.onSelect.mockImplementation(() => t.set({ open: false }));
    expect(t.key('Enter')).toBe('used');
    t.frame(516);
    expect(t.node.shown).toBe(true);
    expect([t.key('Enter'), t.key(' ')]).toEqual(['pass', 'pass']);
    const { x, y } = t.buttons()[0].rect;
    t.click(x + 1, y);
    expect(t.calls.onSelect).toHaveBeenCalledTimes(1);
    expect(t.ui.focusables()).toEqual([opener]);
  });
});

it('has a menu inside it that closes alone, and goes when the dialog starts to close', () => {
  const opener = createNode(button, { label: 'More' });
  const onClose = vi.fn();
  const inner = createNode(menu, { open: true, items: [{ id: 'a', label: 'A' }], anchor: opener, onClose });
  const t = setup({ closeOnOutside: true }, createTheme(), [opener, inner]);
  t.frame(500);
  expect(t.input.modal).toBe(inner);
  t.click(0, 0);
  expect([onClose, t.calls.onClose].map((fn) => fn.mock.calls.length)).toEqual([1, 0]);
  inner.update({ ...inner.props, open: false });
  t.frame();
  expect([t.input.modal, t.input.focused]).toEqual([t.node, opener]);
  inner.update({ ...inner.props, open: true });
  t.frame();
  t.set({ open: false });
  t.frame();
  expect([t.node.shown, inner.shown, t.input.modal, t.input.hasKeyboard]).toEqual([true, false, null, false]);
});

it('ends a dialog inside a closing one for the keyboard at once', () => {
  const inner = createNode(dialogControl, { message: 'Sure?', buttons: BUTTONS });
  const t = setup({}, createTheme(), [inner]);
  t.frame(500);
  expect(t.input.modal).toBe(inner);
  t.set({ open: false });
  t.frame();
  expect([inner.shown, t.input.modal, t.input.focused]).toEqual([true, null, null]);
});

describe('on a small screen', () => {
  const message = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');

  it('keeps the buttons and scrolls the message', () => {
    const t = setup({ message });
    expect(t.node.rect.rows).toBe(12);
    const [no] = t.buttons();
    expect([no.rect.y, no.rect.rows, no.clip.cols]).toEqual([10, 1, 6]);
    expect(t.lines()[1]).toContain('word0 ');
    expect(t.lines().join()).toContain('▼');
    expect(t.key('PageDown')).toBe('used');
    t.frame();
    expect(t.lines()[1]).not.toContain('word0 ');
    t.wheel(20, 4, 99);
    t.frame();
    expect(t.lines().join()).toContain('word59');
    expect(t.input.focused).toBe(no);
    expect(t.key('PageDown')).not.toBe('used');
  });

  it('puts buttons that are too wide below each other', () => {
    const buttons = ['Overwrite the file', 'Save under another name', 'Cancel'].map((label) => ({ id: label, label }));
    const t = setup({ message: 'Hm?', buttons });
    expect(t.buttons().map(({ rect }) => rect.rows)).toEqual([1, 1, 1]);
    expect(new Set(t.buttons().map(({ rect }) => rect.y)).size).toBe(3);
    expect(t.lines().join()).toMatch(/Overwrite the file.*Save under another name.*Cancel/);
    t.resize(70, 12);
    t.set({ maxWidth: 70 });
    t.frame();
    expect(new Set(t.buttons().map(({ rect }) => rect.y)).size).toBe(1);
  });
});

it('calls the newest onSelect, and once in a frame', () => {
  const t = setup();
  const later = vi.fn(() => t.set({ open: false }));
  t.set({ onSelect: later });
  t.key('Enter');
  t.key('Enter');
  expect([t.calls.onSelect.mock.calls.length, later.mock.calls]).toEqual([0, [['no']]]);
});

describe('the message', () => {
  const lines = (word: string) => Array.from({ length: 30 }, (_, i) => `${word}${i}`).join('\n');

  it('keeps a few rows beside a long list', () => {
    const choices = createNode(list, { items: Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, label: `Save ${i}` })) });
    const t = setup({ message: 'Choose a save' }, still, [choices]);
    expect(t.lines()[1]).toContain('Choose a save');
    expect([choices.rect.y, t.buttons()[0].rect.y]).toEqual([3, 10]);
    t.set({ message: lines('word') });
    t.frame();
    expect(t.lines().slice(1, 4).join()).toMatch(/word0.*word1.*word2/);
    expect(choices.rect.rows).toBeGreaterThan(1);
  });

  it('starts at the top when it is new or opens again', () => {
    const t = setup({ message: lines('first') });
    const down = () => {
      t.key('PageDown');
      t.frame();
    };
    down();
    expect(t.lines().join()).not.toContain('first0 ');
    t.set({ message: lines('second') });
    t.frame();
    expect(t.lines()[1]).toContain('second0');
    down();
    t.set({ open: false });
    t.frame();
    t.frame();
    t.set({ open: true });
    t.frame();
    expect(t.lines()[1]).toContain('second0');
  });
});

it('a long message leaves room for what fills the rest', () => {
  const fields = createNode(scrollBox, {});
  fields.setChildren(Array.from({ length: 5 }, (_, i) => createNode(button, { label: `Field ${i}` })));
  const t = setup({ message: Array.from({ length: 40 }, (_, i) => `line${i}`).join('\n') }, still, [fields]);
  expect(fields.rect.rows).toBeGreaterThanOrEqual(3);
  expect(t.lines().join()).toMatch(/line0.*line1.*line2.*Field 0/);
});
