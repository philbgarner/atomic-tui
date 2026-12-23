import type { CellRect } from '../effects/attachments';
import { CELL_HEIGHT, CELL_WIDTH } from '../glyphs/shapes';
import type { UiNode } from '../ui/node';
import type { Ui } from '../ui/ui';

export type Direction = 'up' | 'down' | 'left' | 'right';

/** Whether it is put somewhere by itself, not in the flow of its parent. */
const isPlaced = ({ props, def }: UiNode): boolean =>
  props.at !== undefined || props.x !== undefined || props.y !== undefined || def.layer !== undefined;

/**
 * The focusable controls in the order people read them. A row or column already lays its children out that way, so those
 * keep their order; what is placed by itself is sorted by where it is.
 */
export function readingOrder(ui: Pick<Ui, 'focusables'>, within: UiNode): UiNode[] {
  const wanted = new Set(ui.focusables(within));
  const order: UiNode[] = [];
  const walk = (node: UiNode): void => {
    if (wanted.has(node)) order.push(node);
    const groups: UiNode[][] = [];
    let flow: UiNode[] | null = null;
    for (const child of node.children) {
      if (!child.shown) continue;
      if (isPlaced(child)) groups.push([child]);
      else if (flow) flow.push(child);
      else groups.push((flow = [child]));
    }
    // The sort is stable, so ties keep the tree's order.
    groups.sort(([a], [b]) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    for (const child of groups.flat()) walk(child);
  };
  walk(within);
  return order;
}

interface Span {
  start: number;
  end: number;
}
const across = ({ x, cols }: CellRect): Span => ({ start: x * CELL_WIDTH, end: (x + cols) * CELL_WIDTH });
const along = ({ y, rows }: CellRect): Span => ({ start: y * CELL_HEIGHT, end: (y + rows) * CELL_HEIGHT });
const middle = ({ start, end }: Span): number => (start + end) / 2;

/** The index of the nearest candidate in a direction, or -1. Those straight ahead come before nearer ones to the side. */
export function nearest(from: CellRect, candidates: readonly CellRect[], direction: Direction): number {
  const vertical = direction === 'up' || direction === 'down';
  const [main, side] = vertical ? [along, across] : [across, along];
  const forward = direction === 'down' || direction === 'right';
  const [fromMain, fromSide] = [main(from), side(from)];

  const found = candidates.flatMap((candidate, index) => {
    const [toMain, toSide] = [main(candidate), side(candidate)];
    const gap = forward ? toMain.start - fromMain.end : fromMain.start - toMain.end;
    if (gap < 0) return [];
    const overlaps = toSide.start < fromSide.end && fromSide.start < toSide.end;
    const cross = overlaps ? 0 : Math.max(toSide.start - fromSide.end, fromSide.start - toSide.end);
    // Ahead, `cross` is 0, so one formula serves both.
    return [{ index, overlaps, distance: gap + 2 * cross, offset: Math.abs(middle(toSide) - middle(fromSide)) }];
  });
  const ahead = found.filter(({ overlaps }) => overlaps);
  const [best] = (ahead.length > 0 ? ahead : found).sort((a, b) => a.distance - b.distance || a.offset - b.offset);
  return best?.index ?? -1;
}
