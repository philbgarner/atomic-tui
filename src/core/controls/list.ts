import { TRANSPARENT, visibleColor, type Color } from '../buffer/color';
import type { CellPainter } from '../buffer/buffer';
import type { Glyph } from '../glyphs/codepoints';
import { isActivateKey, type UiKeyEvent, type UiPointerEvent } from '../input/events';
import { plainText, type RichText, type TextLine } from '../text/rich';
import { lineCols, paintLine, truncateLine, wrapText } from '../text/wrap';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { barPointer, maxOffset, paintScrollbar, scrollbarStyle, type ScrollMetrics, type ScrollbarStyle } from './scrollbar';

export interface ListItem {
  id: string;
  /** Only its first line. */
  label?: RichText;
  /** Shown at the right, such as `'Ctrl+S'`. It registers no shortcut. */
  hint?: string;
  /** Before the label. */
  glyph?: Glyph;
  disabled?: boolean;
  /** A line; never selected. */
  separator?: boolean;
  /** A submenu in a menu. A plain list only shows the mark. */
  items?: readonly ListItem[];
}
export interface ListProps {
  items: readonly ListItem[];
  /** The id of the selected item. The host holds it; null for none. */
  value?: string | null;
  /** Or the control does, starting here. */
  defaultValue?: string;
  /** The selection moved. */
  onChange?(id: string): void;
  /** Enter, Space or a double click. */
  onActivate?(id: string, item: ListItem): void;
  /** The pointer moved over an item that can be selected. */
  onHover?(id: string): void;
  /** The user scrolled with the wheel or the bar. */
  onScroll?(offset: number): void;
  /** The pointer moves the selection. */
  hoverSelects?: boolean;
  /** One click activates. */
  activateOnClick?: boolean;
  /** Up and Down go round at the ends. */
  wrap?: boolean;
}
export interface ListState {
  value: string | null;
  /** The first row shown; null as long as it follows the selection. */
  offset: number | null;
  /** The row under the pointer, from the top of the control. */
  hover: number | null;
  /** Where the thumb of the bar is held. */
  grab: number | null;
  /** The last press began on the bar, so its click is not on an item. */
  onBar: boolean;
}
export interface ListStyle extends ScrollbarStyle {
  text: Color;
  hint: Color;
  disabledText: Color;
  separator: Color;
  background: Color;
  selectedText: Color;
  selectedBg: Color;
  /** Behind the selected item while the list isn't focused. */
  inactiveBg: Color;
  hoverBg: Color;
  /** Of the thumb while focused. */
  focusThumb: Color;
}

type ListView = ControlView<ListProps, ListState, ListStyle>;

const isSelectable = (item: ListItem | undefined): item is ListItem => item !== undefined && !item.separator && !item.disabled;
const lineOf = (text: RichText | undefined): TextLine => wrapText(text ?? '', Infinity)[0];
const indexOfId = (items: readonly ListItem[], id: string | null): number | null => {
  const index = id === null ? -1 : items.findIndex((item) => item.id === id && !item.separator);
  return index < 0 ? null : index;
};
const selectedId = ({ props, state }: ListView): string | null => (props.value !== undefined ? props.value : state.value);
const selectedIndex = (c: ListView): number | null => indexOfId(c.props.items, selectedId(c));
const hasModifier = ({ shift, ctrl, alt, meta }: UiKeyEvent): boolean => shift || ctrl || alt || meta;

/** The item to select after a step of `delta` from item `from`, or null when it stays. */
export function stepSelection(items: readonly ListItem[], from: number | null, delta: number): number | null {
  const direction = delta > 0 ? 1 : -1;
  const last = items.length - 1;
  const start = from === null ? (delta > 0 ? 0 : last) : Math.min(last, Math.max(0, from + delta));
  for (let i = start; i >= 0 && i <= last; i += direction) {
    if (i !== from && isSelectable(items[i])) return i;
  }
  if (from === null) return null;
  // Nothing further on, so back towards where it was.
  for (let i = start; i !== from; i -= direction) if (isSelectable(items[i])) return i;
  return null;
}

/** The first row shown. Without an `offset`, just far enough down to show the selected one. */
export function listScroll(total: number, view: number, offset: number | null, selected: number | null): number {
  const wanted = offset ?? (selected === null ? 0 : selected - view + 1);
  return Math.min(maxOffset({ total, view, offset: 0 }), Math.max(0, wanted));
}

const offsetOf = (c: ListView): number => listScroll(c.props.items.length, c.rows, c.state.offset, selectedIndex(c));
const metrics = (c: ListView): ScrollMetrics => ({ total: c.props.items.length, view: c.rows, offset: offsetOf(c) });

/** The offset at which item `index` can be seen. */
function offsetShowing(c: ListView, index: number | null): number {
  const offset = offsetOf(c);
  if (index === null) return offset;
  return Math.max(Math.min(offset, index), index - c.rows + 1);
}

/** The selected item, or null. */
export function listSelected(node: UiNode): ListItem | null {
  const c = node.view as ListView;
  const index = selectedIndex(c);
  return index === null ? null : c.props.items[index];
}

/** The first row a list shows. */
export function listOffset(node: UiNode): number {
  return offsetOf(node.view as ListView);
}

function select(c: ListView, index: number): void {
  const { id } = c.props.items[index];
  if (id === selectedId(c)) return;
  const offset = c.rows > 0 ? offsetShowing(c, index) : null;
  c.setState({ offset, ...(c.props.value === undefined && { value: id }) });
  c.props.onChange?.(id);
}

/** For a list that is higher than the scroll box around it. */
function revealSelected(c: ListView): void {
  const index = selectedIndex(c);
  if (index !== null) c.ui?.input?.reveal(c.node, { x: 0, y: index - offsetOf(c), cols: c.cols, rows: 1 });
}

/** Scroll as the user asked. Returns whether anything moved. */
function scrollTo(c: ListView, offset: number): boolean {
  const m = metrics(c);
  const next = Math.min(maxOffset(m), Math.max(0, offset));
  if (next === m.offset) return false;
  c.setState({ offset: next });
  c.props.onScroll?.(next);
  return true;
}

/** The item at a cell of the control, when it can be selected. */
function indexAt(c: ListView, x: number, y: number): number | null {
  const { total, view, offset } = metrics(c);
  if (x < 0 || x >= c.cols || y < 0 || y >= view || (total > view && x === c.cols - 1)) return null;
  return isSelectable(c.props.items[offset + y]) ? offset + y : null;
}

function hoverMove(c: ListView, { x, y }: UiPointerEvent): void {
  const index = indexAt(c, x, y);
  c.setState({ hover: index === null ? null : y });
  if (index === null) return;
  const { id } = c.props.items[index];
  if (c.props.hoverSelects) {
    select(c, index);
    // Not while the game has the keyboard: pointing at something mustn't take it.
    if (c.ui?.input?.hasKeyboard) c.ui.input.focus(c.node);
  }
  c.props.onHover?.(id);
}

function click(c: ListView, event: UiPointerEvent): void {
  const index = c.state.onBar ? null : indexAt(c, event.x, event.y);
  if (index === null) return;
  const item = c.props.items[index];
  select(c, index);
  if (c.props.activateOnClick || event.clicks === 2) c.props.onActivate?.(item.id, item);
}

/** What is at the right of the labels: marks for submenus and a free column for the bar. */
const hasMarks = (items: readonly ListItem[]): boolean => items.some((item) => item.items !== undefined);
const hasGlyphs = (items: readonly ListItem[]): boolean => items.some((item) => item.glyph !== undefined);

function paintItem(c: ListView, painter: CellPainter, y: number, item: ListItem, selected: boolean): void {
  const { cols, style, state, focused } = c;
  if (item.separator) {
    painter.hline(0, y, cols, { fg: style.separator });
    return;
  }
  const disabled = c.disabled || item.disabled === true;
  const active = selected && focused;
  const hovered = state.hover === y && c.hovered && !disabled;
  const highlight = active ? style.selectedBg : selected ? style.inactiveBg : hovered ? style.hoverBg : null;
  const bg = visibleColor(highlight ?? style.background);
  if (highlight !== null) painter.fill(0, y, cols, 1, ' ', { bg });

  const fg = active ? style.selectedText : disabled ? style.disabledText : style.text;
  const { items } = c.props;
  if (item.glyph !== undefined) painter.put(1, y, item.glyph, { fg, bg });
  const left = hasGlyphs(items) ? 3 : 1;
  let right = cols - 1;
  if (hasMarks(items)) {
    if (item.items) painter.put(right - 1, y, c.theme.glyphs.right, { fg, bg });
    right -= 2;
  }
  const hint = lineOf(item.hint);
  const hintCols = lineCols(hint);
  if (hintCols > 0 && right - hintCols > left) {
    right -= hintCols;
    paintLine(painter, right, y, hint, { fg: highlight === null && !disabled ? style.hint : fg, bg });
    right -= 2;
  }
  const plain = active || disabled;
  const label = plain ? lineOf(plainText(item.label ?? '')) : lineOf(item.label);
  paintLine(painter, left, y, truncateLine(label, right - left), { fg, bg });
}

/** Rows to choose from, by mouse and keyboard. */
export const list: ControlDef<ListProps, ListState, ListStyle> = defineControl<ListProps, ListState, ListStyle>({
  name: 'list',
  init: ({ defaultValue }) => ({ value: defaultValue ?? null, offset: null, hover: null, grab: null, onBar: false }),
  style: (theme) => ({
    ...scrollbarStyle(theme),
    text: theme.colors.text,
    hint: theme.colors.textDim,
    disabledText: theme.colors.disabled,
    separator: theme.colors.border,
    background: TRANSPARENT,
    selectedText: theme.colors.accentText,
    selectedBg: theme.colors.accent,
    inactiveBg: theme.colors.pressed,
    hoverBg: theme.colors.hover,
    focusThumb: theme.colors.accent,
  }),
  measure({ props: { items } }) {
    const widest = (texts: readonly (RichText | undefined)[]): number =>
      texts.reduce<number>((most, text) => Math.max(most, lineCols(lineOf(text))), 0);
    const shown = items.filter((item) => !item.separator);
    const hint = widest(shown.map((item) => item.hint));
    const cols =
      2 + widest(shown.map((item) => item.label)) + (hasGlyphs(items) ? 2 : 0) + (hint > 0 ? hint + 2 : 0) + (hasMarks(items) ? 2 : 0);
    return { cols, rows: items.length };
  },
  paint(c, painter) {
    const { cols, rows, style, focused } = c;
    const m = metrics(c);
    const selected = selectedIndex(c);
    const bg = visibleColor(style.background);
    if (bg !== undefined) painter.fill(0, 0, cols, rows, ' ', { bg });
    for (const [y, item] of c.props.items.slice(m.offset, m.offset + rows).entries()) {
      paintItem(c, painter, y, item, m.offset + y === selected);
    }
    if (m.total > m.view) {
      paintScrollbar(painter, cols - 1, 0, rows, m, { ...style, thumb: focused ? style.focusThumb : style.thumb });
    }
  },
  changed(c, previous) {
    if (c.rows === 0) return;
    const { items, value } = c.props;
    // A host may give an equal new array on every render: only a selection that has moved is scrolled to.
    const before = indexOfId(previous.items, value !== undefined ? value : c.state.value);
    const index = selectedIndex(c);
    if (value === previous.value && (items === previous.items || index === before)) return;
    c.setState({ offset: offsetShowing(c, index) });
  },
  focusable: (c) => c.props.items.some(isSelectable),
  onFocus(c, byPress) {
    // What a press selects is up to its click, and selecting anything before that could scroll it away.
    if (byPress) return;
    const index = selectedIndex(c) === null ? stepSelection(c.props.items, null, 1) : null;
    if (index !== null) select(c, index);
    revealSelected(c);
  },
  onPointer(c, event) {
    switch (event.type) {
      case 'down': {
        if (event.button !== 0) return false;
        const m = metrics(c);
        const onBar = m.total > m.view && event.x === c.cols - 1;
        c.setState({ onBar });
        if (onBar) barPointer(c, event, m, (offset) => scrollTo(c, offset));
        return true;
      }
      case 'move':
        if (c.state.onBar && c.pressed) barPointer(c, event, metrics(c), (offset) => scrollTo(c, offset));
        else hoverMove(c, event);
        return false;
      case 'leave':
        c.setState({ hover: null });
        return false;
      case 'up':
      case 'cancel':
        // `onBar` stays: 'click' comes after 'up'.
        c.setState({ grab: null });
        return false;
      case 'click':
        click(c, event);
        return false;
      default:
        return false;
    }
  },
  onWheel: (c, event) => event.rows !== 0 && scrollTo(c, offsetOf(c) + event.rows),
  onKey(c, event) {
    const { items, wrap = false } = c.props;
    if (hasModifier(event) || !items.some(isSelectable)) return false;
    if (isActivateKey(event)) {
      const item = listSelected(c.node);
      if (!item || !isSelectable(item)) return false;
      c.props.onActivate?.(item.id, item);
      return true;
    }
    const page = Math.max(1, c.rows - 1);
    const from = selectedIndex(c);
    let to: number | null;
    let atEnd = true;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        to = stepSelection(items, from, step) ?? (wrap ? stepSelection(items, null, step) : null);
        atEnd = wrap;
        break;
      }
      case 'PageUp':
        to = stepSelection(items, from, -page);
        break;
      case 'PageDown':
        to = stepSelection(items, from, page);
        break;
      case 'Home':
        to = stepSelection(items, null, 1);
        break;
      case 'End':
        to = stepSelection(items, null, -1);
        break;
      default:
        return false;
    }
    if (to === null) return atEnd;
    select(c, to);
    revealSelected(c);
    return true;
  },
});
