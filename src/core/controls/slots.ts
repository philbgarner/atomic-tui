import type { CellRect } from '../effects/attachments';
import type { Direction } from '../input/focusOrder';
import type { Extent } from '../ui/layout';

/** Empty cells between two slots. */
export const SLOT_GAP = 1;
export interface SlotLayout {
  columns: number;
  rows: number;
  /** The inside of one slot, in cells. */
  slotCols: number;
  slotRows: number;
}

/** Whole numbers of a usable size. Throws for what isn't a finite number. */
function whole(g: SlotLayout): SlotLayout {
  const atLeast = (least: number, key: keyof SlotLayout): number => {
    if (!Number.isFinite(g[key])) throw new Error(`An item grid's ${key} must be a finite number, not ${g[key]}.`);
    return Math.max(least, Math.floor(g[key]));
  };
  return {
    columns: atLeast(0, 'columns'), rows: atLeast(0, 'rows'), slotCols: atLeast(1, 'slotCols'), slotRows: atLeast(1, 'slotRows'),
  };
}

const span = (count: number, size: number): number => count * size + Math.max(0, count - 1) * SLOT_GAP;

export function slotCount(g: SlotLayout): number {
  const { columns, rows } = whole(g);
  return columns * rows;
}

export function gridSize(g: SlotLayout): Extent {
  const { columns, rows, slotCols, slotRows } = whole(g);
  return { cols: span(columns, slotCols), rows: span(rows, slotRows) };
}

/** Where a slot is in the grid. Slots count row by row. */
export function slotRect(g: SlotLayout, index: number): CellRect {
  const { columns, slotCols, slotRows } = whole(g);
  const x = (index % columns) * (slotCols + SLOT_GAP);
  return { x, y: Math.floor(index / columns) * (slotRows + SLOT_GAP), cols: slotCols, rows: slotRows };
}

/** The slot at a cell of the grid. Null between slots and outside. */
export function slotAt(g: SlotLayout, x: number, y: number): number | null {
  const { columns, rows, slotCols, slotRows } = whole(g);
  const column = Math.floor(x / (slotCols + SLOT_GAP));
  const row = Math.floor(y / (slotRows + SLOT_GAP));
  if (x < 0 || y < 0 || column >= columns || row >= rows) return null;
  if (x % (slotCols + SLOT_GAP) >= slotCols || y % (slotRows + SLOT_GAP) >= slotRows) return null;
  return row * columns + column;
}

/** The next slot that way, or null at the edge. */
export function neighbour(g: SlotLayout, index: number, direction: Direction): number | null {
  const { columns, rows } = whole(g);
  const column = index % columns;
  const row = Math.floor(index / columns);
  switch (direction) {
    case 'left':
      return column > 0 ? index - 1 : null;
    case 'right':
      return column < columns - 1 ? index + 1 : null;
    case 'up':
      return row > 0 ? index - columns : null;
    case 'down':
      return row < rows - 1 ? index + columns : null;
  }
}
