import { expect, it, vi } from 'vitest';
import type { CellPainter } from '../buffer/buffer';
import { testControl } from '../ui/testControl';
import { draw } from './draw';

it('lets the host draw, and draws again for a new function', () => {
  const first = vi.fn((painter: CellPainter) => painter.box(0, 0, painter.cols, painter.rows));
  const t = testControl(draw, { width: 4, height: 3, draw: first });
  expect(t.text().split('\n').map((line) => line.trimEnd())).toEqual(['┌──┐', '│  │', '└──┘', '', '']);
  expect(first.mock.calls[0]).toHaveLength(2);
  t.node.update({ width: 4, height: 3, draw: first });
  t.frame();
  expect(first).toHaveBeenCalledTimes(1);
  t.node.update({ width: 4, height: 3, draw: (painter: CellPainter) => painter.text(0, 0, 'other') });
  t.frame();
  expect(t.text().split('\n')[0].trimEnd()).toBe('othe');
});
