import type { CellPainter, CellStyle } from '../buffer/buffer';
import type { Color } from '../buffer/color';
import { hitUi, isWithin, nodeOrigin } from '../input/hit';
import { LAYER_ORDER, defineControl, type ControlDef } from '../ui/control';
import type { UiNode } from '../ui/node';
import { iconSize, paintIcon, type IconSpec } from './icon';
import type { Item, ItemGridProps, ItemGridView } from './itemGrid';
import { slotAt, slotCount, type SlotLayout } from './slots';

/** One slot of one grid. `grid` is that grid's `name`. */
export interface SlotRef {
  grid: string;
  index: number;
}
export interface DropTarget {
  node: UiNode;
  index: number;
}

// --- Reading a grid's props. Here, because a drag also asks other grids. ---

export function slotsOf({ columns, rows, slotCols = 4, slotRows = 2 }: Readonly<ItemGridProps>): SlotLayout {
  return { columns, rows, slotCols, slotRows };
}

export function itemAt(props: Readonly<ItemGridProps>, index: number): Item | null {
  return index >= 0 && index < slotCount(slotsOf(props)) ? (props.items[index] ?? null) : null;
}

export function isSlotDisabled(props: Readonly<ItemGridProps>, index: number): boolean {
  return (props.disabledSlots?.includes(index) ?? false) || itemAt(props, index)?.disabled === true;
}

export function slotRef(node: UiNode, index: number): SlotRef {
  return { grid: (node.props as ItemGridProps).name ?? '', index };
}

// --- Where it would land ---

/** The slot at a grid cell that takes `item` from slot `from` of `c`, or null. */
export function findDrop(c: ItemGridView, col: number, row: number, from: number, item: Item): DropTarget | null {
  const { ui } = c;
  // The frontmost thing there: a window in front of a grid blocks it.
  const node = ui && hitUi(ui.layers, ui, col, row)?.node;
  if (!node || node.def.name !== 'itemGrid' || node.disabled) return null;
  const modal = ui.input?.modal;
  if (modal && !isWithin(node, modal)) return null;
  const { props } = node.view as ItemGridView;
  const origin = nodeOrigin(node);
  const index = slotAt(slotsOf(props), col - origin.x, row - origin.y);
  if (index === null || isSlotDisabled(props, index)) return null;
  if (node === c.node && index === from) return null;
  return props.canDrop?.(slotRef(c.node, from), index, item) === false ? null : { node, index };
}

/** The slot of each grid that a drag is over. */
const marks = new WeakMap<UiNode, number>();

export function setDropMark(node: UiNode, index: number | null): void {
  if (index === null) marks.delete(node);
  else marks.set(node, index);
  node.view.repaint();
}
export function dropMark(node: UiNode): number | null {
  return marks.get(node) ?? null;
}

// --- Drawing ---

/** The count in the lower right corner; none for 1. */
export function paintCount(painter: CellPainter, cols: number, rows: number, count: number | undefined, style: CellStyle): void {
  if (count === undefined || count === 1) return;
  const digits = String(count);
  const text = digits.length > cols ? '+' : digits;
  painter.text(cols - text.length, rows - 1, text, style);
}

/** The icon in the middle, and the count. */
export function paintItem(
  painter: CellPainter,
  cols: number,
  rows: number,
  icon: IconSpec,
  count: number | undefined,
  iconStyle: CellStyle,
  countStyle: CellStyle,
): void {
  const size = iconSize(icon);
  paintIcon(painter, Math.floor((cols - size.cols) / 2), Math.floor((rows - size.rows) / 2), icon, iconStyle);
  paintCount(painter, cols, rows, count, countStyle);
}

export interface ItemGhostProps {
  icon: IconSpec;
  color: Color;
  count?: number;
  countColor: Color;
  slotCols: number;
  slotRows: number;
  /** The grid cell of the pointer. */
  col: number;
  row: number;
}

/** The item that is being dragged. */
export const itemGhost: ControlDef<ItemGhostProps> = defineControl<ItemGhostProps, unknown>({
  name: 'itemGhost',
  layer: LAYER_ORDER.tooltip,
  covers: false,
  defaults: { passThrough: true },
  measure: ({ props }) => ({ cols: props.slotCols, rows: props.slotRows }),
  placeFloat: ({ props }, size) => ({
    x: props.col - Math.floor(size.cols / 2),
    y: props.row - Math.floor(size.rows / 2),
  }),
  paint({ cols, rows, props }, painter) {
    paintItem(painter, cols, rows, props.icon, props.count, { fg: props.color }, { fg: props.countColor });
  },
});
