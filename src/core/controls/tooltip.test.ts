import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LAYER_ORDER, type NodeProps } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { stack } from './containers';
import { scrollBox, scrollBoxTo } from './scroll';
import { tooltip, type TooltipProps, type TooltipStyle } from './tooltip';
import { windowControl } from './window';

type ScrollView = Parameters<typeof scrollBoxTo>[0];

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(props: Partial<NodeProps<TooltipProps, TooltipStyle>> = {}, wrap: (tip: UiNode) => UiNode = (tip) => tip) {
  const child = createNode(button, { label: 'Go' });
  const tip = createNode(tooltip, { text: 'Start the game', x: 2, y: 6, ...props });
  tip.setChildren([child]);
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 40, rows: 12, children: [wrap(tip)] });
  const popup = (): UiNode | null => tip.children.find(({ def }) => def.name === 'tooltipPopup') ?? null;
  return {
    ...t, child, tip, popup,
    place: () => {
      const node = popup();
      if (!node?.shown) return null;
      const { x, y, cols, rows } = node.rect;
      return [x, y, cols, rows];
    },
    move: (x: number, y: number) => {
      t.pointer('move', x, y);
      t.frame();
    },
    wait: (ms: number) => {
      vi.advanceTimersByTime(ms);
      t.frame();
    },
  };
}

it('shows after a while above what it describes, and goes when the pointer leaves', () => {
  const t = setup();
  t.move(3, 6);
  t.wait(399);
  expect(t.popup()).toBeNull();
  t.wait(1);
  expect([t.place(), t.popup()!.layer!.order]).toEqual([[2, 3, 18, 3], LAYER_ORDER.tooltip]);
  expect(t.popup()!.layer!.buffer.toText()).toBe('┌────────────────┐\n│ Start the game │\n└────────────────┘');
  expect([t.popup()!.passThrough, t.input.over(5, 4)]).toEqual([true, 'outside']);
  t.move(20, 6);
  expect(t.popup()).toBeNull();
  t.move(3, 6);
  t.wait(300);
  t.move(20, 6);
  t.wait(500);
  expect(t.popup()).toBeNull();
});

it('goes below without room above', () => {
  const t = setup({ y: 1, delay: 0 });
  t.move(3, 1);
  t.wait(1);
  expect(t.place()).toEqual([2, 2, 18, 3]);
});

it('works on a disabled child, and on the focus', () => {
  const t = setup();
  t.child.update({ label: 'Go', disabled: true });
  t.frame();
  t.move(3, 6);
  t.wait(400);
  expect(t.popup()).not.toBeNull();
  t.move(20, 6);
  t.child.update({ label: 'Go' });
  t.frame();
  t.input.focus(t.child);
  t.wait(400);
  expect(t.popup()).not.toBeNull();
  // The second reason keeps it.
  t.move(3, 6);
  t.move(20, 6);
  expect(t.popup()).not.toBeNull();
  t.input.focus(null);
  t.frame();
  expect(t.popup()).toBeNull();
});

it('wraps, follows its text, and shows nothing without one', () => {
  const t = setup({ text: 'one two three', wrapAt: 7, delay: 10 });
  t.move(3, 6);
  t.wait(10);
  expect(t.place()).toEqual([2, 2, 11, 4]);
  t.tip.update({ ...t.tip.props, text: 'one' });
  t.frame();
  expect(t.place()).toEqual([2, 3, 7, 3]);
  t.tip.update({ ...t.tip.props, text: '' });
  t.frame();
  expect(t.popup()).toBeNull();
  const empty = setup({ text: '' });
  empty.move(3, 6);
  empty.wait(400);
  expect(empty.popup()).toBeNull();
});

it('moves with a window, and is gone while what it describes is scrolled away', () => {
  const filler = createNode(stack, { height: 20 });
  const box = createNode(scrollBox, { width: 'fill', height: 'fill' });
  const win = createNode(windowControl, { title: 'W', x: 5, y: 3, width: 20, height: 7 });
  const t = setup({ x: undefined, y: undefined, text: 'Tip' }, (tip) => {
    const inside = createNode(stack, {});
    inside.setChildren([filler, tip]);
    box.setChildren([inside]);
    win.setChildren([box]);
    return win;
  });
  for (let i = 1; i < 10; i++) t.frame(1000 + i * 50);
  t.input.focus(t.child);
  t.wait(400);
  expect([t.tip.rect.x, t.tip.rect.y, t.place()]).toEqual([6, 4, [6, 1, 7, 3]]);
  win.update({ ...win.props, x: 12, y: 5 });
  t.frame();
  expect(t.place()).toEqual([13, 3, 7, 3]);
  scrollBoxTo(box.view as ScrollView, 5);
  t.frame();
  expect(t.place()).toEqual([0, 0, 0, 0]);
  scrollBoxTo(box.view as ScrollView, 0);
  t.frame();
  expect(t.place()).toEqual([13, 3, 7, 3]);
  win.update({ ...win.props, open: false });
  t.frame();
  expect(t.place()).toBeNull();
});

it('does not describe what is in a window inside it', () => {
  const inner = createNode(button, { label: 'In' });
  const t = setup();
  const win = createNode(windowControl, { title: 'W', x: 20, y: 0, width: 12, height: 5 });
  win.setChildren([inner]);
  t.tip.setChildren([t.child, win]);
  for (let i = 1; i < 10; i++) t.frame(1000 + i * 50);
  t.move(23, 1);
  t.wait(400);
  expect([t.input.hovered, t.popup()]).toEqual([inner, null]);
  t.move(3, 6);
  t.wait(400);
  expect(t.popup()).not.toBeNull();
  t.move(23, 1);
  expect(t.popup()).toBeNull();
});

it('leaves nothing behind when it is removed', () => {
  const t = setup();
  t.move(3, 6);
  t.node.setChildren([]);
  t.frame();
  expect(vi.getTimerCount()).toBe(0);
  t.node.setChildren([t.tip]);
  t.frame();
  t.wait(500);
  expect(t.popup()).toBeNull();
});

it('cuts a text that has no room, inside its frame', () => {
  const t = setup({ text: Array.from({ length: 9 }, (_, i) => `line${i}`).join('\n') });
  t.move(3, 6);
  t.wait(400);
  const drawn = t.popup()!.layer!.buffer.toText().split('\n');
  expect(drawn.at(-1)).toMatch(/^└─+┘$/);
  expect(drawn.at(-2)).toContain('…');
});
