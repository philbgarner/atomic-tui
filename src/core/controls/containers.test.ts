import { expect, it } from 'vitest';
import { createNode } from '../ui/node';
import { testControl, type TestControl } from '../ui/testControl';
import { column, row, spacer, stack } from './containers';
import { text } from './text';

const label = (value: string, props: object = {}) => createNode(text, { text: value, ...props });
const lines = (t: TestControl) => t.text().split('\n').map((line) => line.trimEnd());

it('row puts children side by side, with a spacer between', () => {
  const t = testControl(row, { width: 'fill', gap: 1 }, { cols: 12, children: [label('a'), label('b'), createNode(spacer, {}), label('c')] });
  expect(lines(t)[0]).toBe('a b        c');
});

it('column aligns, justifies and pads', () => {
  const props = { width: 8, height: 5, padding: 1, align: 'end', justify: 'end' } as const;
  const t = testControl(column, props, { children: [label('abc'), label('d')] });
  expect(lines(t)).toEqual(['', '', '    abc', '      d', '']);
});

it('stack lays children over each other', () => {
  const t = testControl(stack, { padding: 1 }, { children: [label('abc'), label('x')] });
  expect(lines(t)[1]).toBe(' xbc');
  expect(t.node.rect).toEqual({ x: 0, y: 0, cols: 5, rows: 3 });
  expect(t.ui.nodeAt(t.node.layer!, 0, 0)).toBeNull();
});

it('a gap that is not a number is reported', () => {
  expect(() => testControl(row, { gap: NaN })).toThrow('gap');
});
