import { expect, it, vi } from 'vitest';
import { part } from '../ui/parts';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { label } from './text';
import { popupPanel } from './popupPanel';

const open = (y: number, minRows?: number, rows = 8) => {
  const anchor = testControl(label, { text: 'here' }).node;
  Object.assign(anchor, { rect: { x: 2, y, cols: 4, rows: 1 }, shown: true });
  const onDismiss = vi.fn();
  const specs = ['a', 'b', 'c'].map((key) => part(key, button, { label: key }));
  const t = testControl(popupPanel, { anchor, specs, minRows, gap: 1, minCols: 9, onDismiss }, { rows });
  t.frame();
  return { t, onDismiss };
};

it('holds its parts in a frame, below or above', () => {
  const { t } = open(0);
  expect(t.node.rect).toEqual({ x: 2, y: 1, cols: 9, rows: 7 });
  expect(open(7).t.node.rect).toMatchObject({ y: 0, rows: 7 });
  expect(t.input.focused?.def.name).toBe('button');
});

it('covers its anchor rather than being too low', () => {
  expect(open(3).t.node.rect).toMatchObject({ y: 4, rows: 4 });
  expect(open(3, 6).t.node.rect).toMatchObject({ y: 2, rows: 6 });
  expect(open(5, 6).t.node.rect).toMatchObject({ y: 0, rows: 6 });
  expect(open(2, 9, 5).t.node.rect).toMatchObject({ y: 0, rows: 5 });
});

it('is dismissed from outside and by Escape, and says when it goes', () => {
  const { t, onDismiss } = open(0);
  t.input.pointer({ type: 'down', id: 1, kind: 'mouse', button: 0, col: 19, row: 7, time: 0, shift: false, ctrl: false, alt: false, meta: false });
  t.key('Escape');
  expect(onDismiss).toHaveBeenCalledTimes(2);
  t.ui.root.setChildren([]);
  t.frame();
  expect(onDismiss).toHaveBeenCalledTimes(3);
});
