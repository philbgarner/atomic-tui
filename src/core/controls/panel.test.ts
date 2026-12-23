import { expect, it } from 'vitest';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { stack } from './containers';
import { draw } from './draw';
import { panel } from './panel';
import { text } from './text';

const lines = (value: string) => value.split('\n').map((line) => line.trimEnd()).filter(Boolean);

it('frames its children', () => {
  const t = testControl(panel, { title: 'Stats', padding: 1 }, { cols: 20, rows: 8, children: [createNode(text, { text: 'HP' }), createNode(text, { text: 'MP' })] });
  expect(lines(t.text())).toEqual(['┌─ Stats ┐', '│        │', '│ HP     │', '│ MP     │', '│        │', '└────────┘']);
  expect(t.ui.nodeAt(t.node.layer!, 5, 1)).toBe(t.node);
  expect(t.ui.nodeAt(t.node.layer!, 2, 2)).toBe(t.node.children[0]);
});

it('without fill belongs to the UI only where it is drawn', () => {
  const behind = createNode(draw, { width: 10, height: 4, draw: (p) => p.fill(0, 0, 10, 4, '.', { bg: '#000080' }) });
  const frame = createNode(panel, { title: 'Map', fill: false, width: 10, height: 4 });
  const t = testControl(stack, {}, { children: [behind, frame] });
  const at = (x: number, y: number) => t.ui.nodeAt(t.node.layer!, x, y);
  expect(lines(t.text())).toEqual(['┌─ Map ──┐', '│........│', '│........│', '└────────┘']);
  expect([at(0, 0), at(4, 0), at(9, 3), at(4, 1)]).toEqual([frame, frame, frame, behind]);
  behind.update({ hidden: true, draw: () => {} });
  t.frame();
  expect(at(4, 1)).toBeNull();
});
