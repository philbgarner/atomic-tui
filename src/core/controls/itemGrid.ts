import type { Color } from '../buffer/color';
import type { CellRect } from '../effects/attachments';
import type { Glyph } from '../glyphs/codepoints';
import { isActivateKey, type UiKeyEvent, type UiPointerEvent } from '../input/events';
import type { Direction } from '../input/focusOrder';
import { nodeOrigin } from '../input/hit';
import { plainText, sameRich, type RichText } from '../text/rich';
import { mergeDefined } from '../theme/theme';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import type { IconSpec } from './icon';
import {
  dropMark, findDrop, isSlotDisabled, itemAt, itemGhost, paintCount, paintItem, setDropMark, slotRef, slotsOf,
  type DropTarget, type ItemGhostProps, type SlotRef,
} from './itemDrag';
import { gridSize, neighbour, slotAt, slotCount, slotRect } from './slots';
import {
  TOOLTIP_DELAY, createDelay, createTooltipPopup, tooltipStyle, updateTooltipPopup, visibleArea,
  type Delay, type TooltipPopupProps, type TooltipStyle,
} from './tooltip';

export { isSlotDisabled };

export interface Item {
  /** A drag ends when the item in its slot gets another id. */
  id: string;
  icon: IconSpec;
  color?: Color;
  /** Shown in the corner, unless it is 1. */
  count?: number;
  tooltip?: RichText;
  disabled?: boolean;
}
export interface ItemGridProps {
  /** Which grid it is, in a `SlotRef`. Default `''`. */
  name?: string;
  columns: number;
  rows: number;
  /** Row by row. Those without a slot are left out. */
  items: readonly (Item | null | undefined)[];
  /** The inside of a slot, in cells. Default 4 by 2. */
  slotCols?: number;
  slotRows?: number;
  disabledSlots?: readonly number[];
  /** The selected slot. The host holds it; null for none. */
  selected?: number | null;
  /** Or the control does, starting here. */
  defaultSelected?: number | null;
  onSelect?: (index: number) => void;
  /** A double click, Enter or Space on an item. */
  onActivate?: (index: number, item: Item) => void;
  /** The right button or the menu key. `area` is the slot, in grid cells. */
  onContext?: (slot: SlotRef, item: Item | null, area: CellRect) => void;
  /** An item was dropped: update the items. Without it, nothing can be dragged out of this grid. */
  onMove?: (from: SlotRef, to: SlotRef) => void;
  /** False: this grid doesn't take that item in that slot. */
  canDrop?: (from: SlotRef, toIndex: number, item: Item) => boolean;
}
export interface ItemGridState {
  selected: number | null;
  /** The slot the keyboard is at; see `cursorOf`. */
  cursor: number;
  /** The slot under the pointer. */
  hover: number | null;
  /** The last press. `dragged`: it is no click. `left`: the pointer has been outside the slot since. */
  press: { index: number; button: number; col: number; row: number; dragged: boolean; left: boolean } | null;
  drag: { from: number; id: string; target: DropTarget | null; ghost: UiNode } | null;
  tip: { index: number; popup: UiNode } | null;
}
export interface ItemGridStyle {
  tile: Color;
  hoverTile: Color;
  selectedTile: Color;
  disabledTile: Color;
  /** Where the dragged item would land. */
  dropTile: Color;
  icon: Color;
  selectedIcon: Color;
  /** Also of the item being dragged, in its slot. */
  disabledIcon: Color;
  count: Color;
  /** Of the slot the keyboard is at, and of the one an item would land in. */
  mark: Color;
  selectedMark: Color;
  markLeft: Glyph;
  markRight: Glyph;
}
export type ItemGridView = ControlView<ItemGridProps, ItemGridState, ItemGridStyle>;

const ARROWS: ReadonlyMap<string, Direction> = new Map<string, Direction>([
  ['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right'],
]);

const selectedOf = ({ props, state }: ItemGridView): number | null =>
  props.selected !== undefined ? props.selected : state.selected;
const clampSlot = ({ props }: ItemGridView, index: number): number =>
  Math.max(0, Math.min(slotCount(slotsOf(props)) - 1, index));

/** Whether any of a slot is inside the grid as it was laid out: it can have got less room than it needs. */
function hasRoom(c: ItemGridView, index: number): boolean {
  const { x, y } = slotRect(slotsOf(c.props), index);
  return x < c.cols && y < c.rows;
}
/** The slot the keyboard is at. Never one that is cut off, or keys would act on what nobody sees. */
const cursorOf = (c: ItemGridView): number => (hasRoom(c, c.state.cursor) ? c.state.cursor : 0);

function select(c: ItemGridView, index: number): void {
  if (index === selectedOf(c)) return;
  if (c.props.selected === undefined) c.setState({ selected: index });
  c.props.onSelect?.(index);
}

function openContext(c: ItemGridView, index: number): void {
  const area = slotRect(slotsOf(c.props), index);
  const origin = nodeOrigin(c.node);
  c.props.onContext?.(slotRef(c.node, index), itemAt(c.props, index), { ...area, x: origin.x + area.x, y: origin.y + area.y });
}

/** What belongs to a grid but doesn't change how it looks. */
interface Runtime {
  readonly delay: Delay;
  /** The slot whose tooltip shows or is about to. */
  wanted: number | null;
  /** The grid cell that the mouse rests on. */
  pointer: { col: number; row: number } | null;
  /** Stops listening for the drag. */
  stopDrag: (() => void) | null;
}
const runtimes = new WeakMap<UiNode, Runtime>();
function runtimeOf(node: UiNode): Runtime {
  let runtime = runtimes.get(node);
  if (!runtime) runtimes.set(node, (runtime = { delay: createDelay(), wanted: null, pointer: null, stopDrag: null }));
  return runtime;
}

// --- Tooltips ---

const tipStyle = ({ theme }: ItemGridView): TooltipStyle => mergeDefined(tooltipStyle(theme), theme.controls.tooltip);

function tipText(c: ItemGridView, index: number): RichText | null {
  const text = itemAt(c.props, index)?.tooltip;
  return text !== undefined && plainText(text) !== '' ? text : null;
}

function hideTip(c: ItemGridView): void {
  const runtime = runtimeOf(c.node);
  runtime.wanted = null;
  runtime.delay.cancel();
  c.setState({ tip: null });
}

function showTip(c: ItemGridView, index: number): void {
  const text = tipText(c, index);
  if (!c.ui || text === null) {
    runtimeOf(c.node).wanted = null;
    return;
  }
  const anchor = (): CellRect | null => {
    const { x, y } = c.node.rect;
    const slot = slotRect(slotsOf(c.props), index);
    return visibleArea(c.node, { ...slot, x: x + slot.x, y: y + slot.y });
  };
  c.setState({ tip: { index, popup: createTooltipPopup({ text, anchor }, tipStyle(c)) } });
}

/** Scroll what is around the grid to the cursor. */
function revealCursor(c: ItemGridView): void {
  c.ui?.input?.reveal(c.node, slotRect(slotsOf(c.props), cursorOf(c)));
}

/** Show the tooltip of the slot under the pointer, or else of the cursor, after a while. */
function updateTip(c: ItemGridView): void {
  const { hover, drag } = c.state;
  const slot = hover ?? (c.focused && !c.hovered ? cursorOf(c) : null);
  const wanted = slot !== null && !drag && tipText(c, slot) !== null ? slot : null;
  const runtime = runtimeOf(c.node);
  if (wanted === runtime.wanted) return;
  hideTip(c);
  runtime.wanted = wanted;
  if (wanted !== null) runtime.delay.start(TOOLTIP_DELAY, () => showTip(c, wanted));
}

/** The grid can move under a pointer that rests, for example when it is scrolled. */
function followPointer(c: ItemGridView): void {
  const { pointer } = runtimeOf(c.node);
  if (!pointer || !c.hovered || c.state.drag) return;
  const { x, y } = nodeOrigin(c.node);
  const hover = slotAt(slotsOf(c.props), pointer.col - x, pointer.row - y);
  if (hover === c.state.hover) return;
  c.setState({ hover });
  updateTip(c);
}

// --- Dragging ---

/** The item being dragged; null when it is no longer there to be moved. */
function heldItem(c: ItemGridView): Item | null {
  const { drag } = c.state;
  if (!drag || !c.props.onMove || isSlotDisabled(c.props, drag.from)) return null;
  const item = itemAt(c.props, drag.from);
  return item?.id === drag.id ? item : null;
}

function ghostProps(c: ItemGridView, item: Item, col: number, row: number): ItemGhostProps & { passThrough: true } {
  const { style } = c;
  const { icon, color = style.icon, count } = item;
  const { cols: slotCols, rows: slotRows } = slotRect(slotsOf(c.props), 0);
  return { icon, color, count, countColor: style.count, slotCols, slotRows, col, row, passThrough: true };
}

function setTarget(c: ItemGridView, target: DropTarget | null): void {
  const { drag } = c.state;
  const old = drag?.target ?? null;
  if (!drag || (old?.node === target?.node && old?.index === target?.index)) return;
  if (old) setDropMark(old.node, null);
  if (target) setDropMark(target.node, target.index);
  c.setState({ drag: { ...drag, target } });
}

function endDrag(c: ItemGridView): void {
  const runtime = runtimeOf(c.node);
  runtime.stopDrag?.();
  runtime.stopDrag = null;
  setTarget(c, null);
  c.setState({ drag: null });
}

/** Where the dragged item would land from a grid cell. */
function dropAt(c: ItemGridView, col: number, row: number): DropTarget | null {
  const item = heldItem(c);
  return item && findDrop(c, col, row, c.state.drag!.from, item);
}

/** Look again at what is under the dragged item. */
function aim(c: ItemGridView): void {
  const { drag } = c.state;
  if (!drag) return;
  // Not with a window that is closing either: then nothing is carried any more.
  if (!heldItem(c) || !c.ui?.focusables().includes(c.node)) return endDrag(c);
  const { col, row } = drag.ghost.props as unknown as ItemGhostProps;
  let target: DropTarget | null = null;
  try {
    target = dropAt(c, col, row);
  } finally {
    setTarget(c, target);
  }
}

function startDrag(c: ItemGridView, { col, row }: UiPointerEvent): void {
  const { ui, props, state } = c;
  const { press } = state;
  if (!ui || !press || press.button !== 0 || press.dragged || (press.col === col && press.row === row)) return;
  const item = itemAt(props, press.index);
  if (!item || !props.onMove || isSlotDisabled(props, press.index)) return;
  const stopKey = ui.input?.shortcut('Escape', () => void endDrag(c), { whileModal: true });
  // Things can also move under a pointer that rests.
  const stopWatching = ui.afterUpdate(() => aim(c));
  runtimeOf(c.node).stopDrag = () => {
    stopKey?.();
    stopWatching();
  };
  const ghost = createNode(itemGhost, ghostProps(c, item, col, row));
  c.setState({ press: { ...press, dragged: true }, drag: { from: press.index, id: item.id, target: null, ghost } });
}

function dragTo(c: ItemGridView, { col, row }: UiPointerEvent): void {
  const item = heldItem(c);
  if (item) c.state.drag!.ghost.update(ghostProps(c, item, col, row));
  aim(c);
}

function drop(c: ItemGridView, { col, row }: UiPointerEvent): void {
  const { drag } = c.state;
  if (!drag) return;
  let target: DropTarget | null = null;
  try {
    if (c.ui?.focusables().includes(c.node)) target = dropAt(c, col, row);
  } finally {
    endDrag(c);
  }
  if (target) c.props.onMove?.(slotRef(c.node, drag.from), slotRef(target.node, target.index));
}

// --- Input ---

function click(c: ItemGridView, event: UiPointerEvent, index: number | null): void {
  const { press } = c.state;
  if (!press || press.dragged || index === null || index !== press.index || isSlotDisabled(c.props, index)) return;
  if (event.button === 2) return openContext(c, index);
  const item = itemAt(c.props, index);
  select(c, index);
  if (event.clicks === 2 && item) c.props.onActivate?.(index, item);
}

function trackPress(c: ItemGridView, index: number | null): void {
  const { press } = c.state;
  if (press && !press.left && index !== press.index) c.setState({ press: { ...press, left: true } });
}

function onPointer(c: ItemGridView, event: UiPointerEvent): boolean {
  const { type, button, col, row, kind, target } = event;
  const index = slotAt(slotsOf(c.props), event.x, event.y);
  switch (type) {
    case 'down':
      hideTip(c);
      if (index === null || (button !== 0 && button !== 2)) return false;
      c.setState({ press: { index, button, col, row, dragged: false, left: false }, cursor: index });
      return true;
    case 'enter':
    case 'move':
      // A finger never leaves, so it would stay lit.
      runtimeOf(c.node).pointer = kind !== 'touch' && target === c.node ? { col, row } : null;
      c.setState({ hover: kind !== 'touch' && target === c.node ? index : null });
      if (button !== -1) trackPress(c, index);
      if (button === -1) updateTip(c);
      else {
        startDrag(c, event);
        if (c.state.drag) dragTo(c, event);
      }
      return false;
    case 'leave':
      runtimeOf(c.node).pointer = null;
      c.setState({ hover: null });
      hideTip(c);
      return false;
    case 'up': {
      trackPress(c, index);
      // A hand that shakes: an item that never left its slot was clicked.
      const { drag, press } = c.state;
      if (drag && press && !press.left) c.setState({ press: { ...press, dragged: false } });
      drop(c, event);
      return false;
    }
    case 'click':
      click(c, event, index);
      return false;
    case 'cancel':
      endDrag(c);
      c.setState({ press: null });
      return false;
  }
}

function onKey(c: ItemGridView, event: UiKeyEvent): boolean {
  const cursor = cursorOf(c);
  const slots = slotsOf(c.props);
  if (event.key === 'Escape' && c.state.drag) {
    endDrag(c);
    return true;
  }
  if (cursor >= slotCount(slots)) return false;
  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shift)) {
    if (!event.repeat && !isSlotDisabled(c.props, cursor)) openContext(c, cursor);
    return true;
  }
  const direction = ARROWS.get(event.key);
  if (direction && !event.shift && !event.ctrl && !event.alt && !event.meta) {
    const next = neighbour(slots, cursor, direction);
    if (next === null || !hasRoom(c, next)) return false;
    c.setState({ cursor: next });
    revealCursor(c);
    updateTip(c);
    return true;
  }
  if (!isActivateKey(event)) return false;
  if (!isSlotDisabled(c.props, cursor)) {
    const item = itemAt(c.props, cursor);
    select(c, cursor);
    if (item) c.props.onActivate?.(cursor, item);
  }
  return true;
}

/** Slots with items, which the player can select, use and drag. The host holds the items. */
export const itemGrid: ControlDef<ItemGridProps, ItemGridState, ItemGridStyle> = defineControl<
  ItemGridProps,
  ItemGridState,
  ItemGridStyle
>({
  name: 'itemGrid',
  // The game gets the gaps.
  covers: false,
  init: ({ defaultSelected }) => ({ selected: defaultSelected ?? null, cursor: 0, hover: null, press: null, drag: null, tip: null }),
  style: ({ colors }) => ({
    tile: colors.hover,
    hoverTile: colors.pressed,
    selectedTile: colors.accent,
    disabledTile: colors.surfaceRaised,
    dropTile: colors.pressed,
    icon: colors.text,
    selectedIcon: colors.accentText,
    disabledIcon: colors.disabled,
    count: colors.textStrong,
    mark: colors.accent,
    selectedMark: colors.textStrong,
    markLeft: '▌',
    markRight: '▐',
  }),
  measure: (c) => gridSize(slotsOf(c.props)),
  parts(c) {
    const { drag, tip } = c.state;
    if (tip) updateTooltipPopup(tip.popup, { style: tipStyle(c) });
    return [...(drag ? [drag.ghost] : []), ...(tip ? [tip.popup] : [])];
  },
  paint(c, painter) {
    const { props, state, style, focused } = c;
    const slots = slotsOf(props);
    const drop = dropMark(c.node);
    for (let i = 0; i < slotCount(slots); i++) {
      const { x, y, cols, rows } = slotRect(slots, i);
      const area = painter.region(x, y, cols, rows);
      const item = itemAt(props, i);
      const disabled = c.disabled || isSlotDisabled(props, i);
      const selected = !disabled && i === selectedOf(c);
      const hovered = i === state.hover && !state.drag;
      const bg = disabled ? style.disabledTile
        : selected ? style.selectedTile
        : i === drop ? style.dropTile
        : hovered ? style.hoverTile
        : style.tile;
      area.fill(0, 0, cols, rows, ' ', { bg });
      const countStyle = { fg: selected ? style.selectedIcon : style.count };
      if (item) {
        const own = item.color ?? (selected ? style.selectedIcon : style.icon);
        const fg = disabled || i === state.drag?.from ? style.disabledIcon : own;
        paintItem(area, cols, rows, item.icon, item.count, { fg }, countStyle);
      }
      if (i === drop || (focused && i === cursorOf(c))) {
        const fg = selected ? style.selectedMark : style.mark;
        area.fill(0, 0, 1, rows, style.markLeft, { fg });
        area.fill(cols - 1, 0, 1, rows, style.markRight, { fg });
        // Again, over the mark: with a digit hidden it would be another number.
        paintCount(area, cols, rows, item?.count, countStyle);
      }
    }
  },
  mounted(c) {
    const stop = c.ui?.afterUpdate(() => followPointer(c));
    return () => {
      stop?.();
      runtimeOf(c.node).pointer = null;
      endDrag(c);
      hideTip(c);
    };
  },
  changed(c, previous) {
    const { drag, tip, cursor } = c.state;
    c.setState({ cursor: clampSlot(c, cursor) });
    if (drag) {
      const item = heldItem(c);
      const { col, row } = drag.ghost.props as unknown as ItemGhostProps;
      if (item) drag.ghost.update(ghostProps(c, item, col, row));
      else endDrag(c);
    }
    if (tip) {
      const text = tipText(c, tip.index);
      const isSame = itemAt(c.props, tip.index)?.id === itemAt(previous, tip.index)?.id;
      if (text === null || !isSame) hideTip(c);
      else if (!sameRich(text, (tip.popup.props as unknown as TooltipPopupProps).text)) {
        updateTooltipPopup(tip.popup, { text, style: tipStyle(c) });
      }
    }
    // Another item, or one that says something now, where the pointer or the cursor rests.
    const at = c.state.hover ?? c.state.cursor;
    const [item, old] = [itemAt(c.props, at), itemAt(previous, at)];
    if (item?.id !== old?.id || (item?.tooltip === undefined) !== (old?.tooltip === undefined)) updateTip(c);
  },
  focusable: (c) => c.cols > 0 && c.rows > 0 && slotCount(slotsOf(c.props)) > 0,
  onFocus(c, byPress) {
    // The press itself sets the cursor.
    if (byPress) return;
    c.setState({ cursor: clampSlot(c, selectedOf(c) ?? c.state.cursor) });
    revealCursor(c);
    updateTip(c);
  },
  onBlur: hideTip,
  onPointer,
  onKey,
});
