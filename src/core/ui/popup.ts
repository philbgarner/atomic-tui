import type { CellRect } from '../effects/attachments';
import type { Extent } from './layout';
import type { UiNode } from './node';

export type PopupSide = 'below' | 'above' | 'right' | 'left';
export type PopupAlign = 'start' | 'center' | 'end';
export interface PopupOptions {
  /** Default `'below'`. The other side is used when there is more room. */
  side?: PopupSide;
  /** Along the anchor. Default `'start'`. */
  align?: PopupAlign;
  /** Empty cells between the anchor and the popup. */
  gap?: number;
  /** Cells to move it along the anchor. */
  shift?: number;
}
export interface PopupPlacement {
  x: number;
  y: number;
  cols: number;
  rows: number;
  /** Where it ended up. */
  side: PopupSide;
}
/** What a popup is next to: a control, some cells, one cell, or a ref to a control. */
export type PopupAnchor = UiNode | CellRect | { x: number; y: number } | { readonly current: UiNode | null };

/** A popup isn't made lower than this to fit beside its anchor; it covers the anchor instead. */
export const MIN_POPUP_ROWS = 3;

const OPPOSITE: Readonly<Record<PopupSide, PopupSide>> = { below: 'above', above: 'below', right: 'left', left: 'right' };

function alignedAt(align: PopupAlign, start: number, length: number, size: number): number {
  if (align === 'end') return start + length - size;
  return align === 'center' ? start + Math.floor((length - size) / 2) : start;
}
const clamp = (n: number, high: number): number => Math.max(0, Math.min(high, n));

/** Where to put a popup of `size` next to `anchor`, on the screen. The result can be returned from `placeFloat`. */
export function placePopup(anchor: CellRect, size: Extent, screen: Extent, options: PopupOptions = {}): PopupPlacement {
  const { align = 'start', gap = 0, shift = 0 } = options;
  let { side = 'below' } = options;
  const cols = Math.min(size.cols, screen.cols);
  let rows = Math.min(size.rows, screen.rows);
  const room: Readonly<Record<PopupSide, number>> = {
    below: screen.rows - anchor.y - anchor.rows - gap,
    above: anchor.y - gap,
    right: screen.cols - anchor.x - anchor.cols - gap,
    left: anchor.x - gap,
  };
  const vertical = side === 'below' || side === 'above';
  if (room[side] < (vertical ? rows : cols) && room[OPPOSITE[side]] > room[side]) side = OPPOSITE[side];

  let x: number;
  let y: number;
  if (vertical) {
    rows = Math.min(rows, Math.max(room[side], Math.min(rows, MIN_POPUP_ROWS)));
    x = alignedAt(align, anchor.x, anchor.cols, cols) + shift;
    y = side === 'below' ? anchor.y + anchor.rows + gap : anchor.y - gap - rows;
  } else {
    x = side === 'right' ? anchor.x + anchor.cols + gap : anchor.x - gap - cols;
    y = alignedAt(align, anchor.y, anchor.rows, rows) + shift;
  }
  return { x: clamp(x, screen.cols - cols), y: clamp(y, screen.rows - rows), cols, rows, side };
}

/** The cells of an anchor, or null for a control that isn't shown and an empty ref. */
export function anchorRect(anchor: PopupAnchor): CellRect | null {
  if ('current' in anchor) return anchor.current && anchorRect(anchor.current);
  if ('def' in anchor) return anchor.shown ? anchor.rect : null;
  return 'cols' in anchor ? anchor : { ...anchor, cols: 0, rows: 0 };
}
