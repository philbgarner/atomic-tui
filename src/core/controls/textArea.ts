import type { UiKeyEvent } from '../input/events';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { cellCount, rowEnd, rowOf, scrollToShow, textRows, type TextRow } from './editModel';
import { barPointer, maxOffset, paintScrollbar, scrollbarStyle, type ScrollMetrics, type ScrollbarStyle } from './scrollbar';
import {
  blurField, caretOf, fieldStyle, focusField, followCaret, historyKey, leaveField, paintCaret, paintCells, paintFieldBackground,
  paintPlaceholder, select, settleField, shownText, textPointer, textState, typingKey,
  type FieldStyle, type TextEditState, type TextValueProps,
} from './textCommon';

export type TextAreaProps = TextValueProps;
export interface TextAreaState extends TextEditState {
  /** The first row shown, when it isn't following the caret. */
  top: number;
  /** Where the thumb of the bar is held. */
  grab: number | null;
  /** The last press began on the bar. */
  onBar: boolean;
}
export interface TextAreaStyle extends FieldStyle, ScrollbarStyle {}

type AreaView = ControlView<TextAreaProps, TextAreaState, TextAreaStyle>;

/** The first row last drawn. */
const painted = new WeakMap<UiNode, number>();

/** One column is for the bar, and one for the caret behind a full row. */
const widthOf = (c: AreaView): number => Math.max(1, c.cols - 2);
const rowsOf = (c: AreaView): TextRow[] => textRows(shownText(c, true), widthOf(c));

function metrics(c: AreaView, rows: readonly TextRow[]): ScrollMetrics {
  const m = { total: rows.length, view: c.rows, offset: 0 };
  const { reveal, top } = c.state;
  const offset =
    c.focused && reveal
      ? scrollToShow(painted.get(c.node) ?? 0, rowOf(rows, caretOf(c.state)), m.view, m.total)
      : Math.min(maxOffset(m), Math.max(0, top));
  return { ...m, offset };
}

function scrollTo(c: AreaView, m: ScrollMetrics, offset: number): boolean {
  const top = Math.min(maxOffset(m), Math.max(0, offset));
  if (top === m.offset) return false;
  c.setState({ top, reveal: false });
  return true;
}

/** Up, down and the ends of rows. The browser can't do these: it doesn't know how the text is wrapped here. */
function moveKey(c: AreaView, event: UiKeyEvent): boolean {
  const { key, shift, ctrl, alt, meta } = event;
  const { anchor } = c.state;
  const go = (to: number, goal: number | null = null): true => {
    select(c, true, shift ? anchor : to, to);
    c.setState({ goal });
    followCaret(c);
    return true;
  };
  const rows = rowsOf(c);
  const head = caretOf(c.state);
  const row = rowOf(rows, head);
  const last = cellCount(shownText(c, true));

  const lineKey = meta && !ctrl && !alt ? new Map([['ArrowLeft', 'Home'], ['ArrowRight', 'End']]).get(key) : undefined;
  if (lineKey === 'Home') return go(rows[row].start);
  // A selection may end at the start of the next row, which is where a cut word goes on.
  const end = shift ? rows[row].end : rowEnd(rows, row);
  if (lineKey === 'End') return go(end);
  if (alt) return false;
  if (key === 'Home') return go(ctrl || meta ? 0 : rows[row].start);
  if (key === 'End') return go(ctrl || meta ? last : end);
  if (ctrl || meta) return false;

  const page = Math.max(1, c.rows - 1);
  const step = new Map([['ArrowUp', -1], ['ArrowDown', 1], ['PageUp', -page], ['PageDown', page]]).get(key);
  if (step === undefined) return false;
  const target = Math.min(rows.length - 1, Math.max(0, row + step));
  if (target === row && Math.abs(step) === 1 && key.startsWith('Arrow')) {
    if (!shift) return false;
    return go(step < 0 ? 0 : last);
  }
  const goal = c.state.goal ?? Math.min(head - rows[row].start, widthOf(c));
  return go(Math.min(rows[target].start + goal, rowEnd(rows, target)), goal);
}

/** Text of more than one line. */
export const textArea: ControlDef<TextAreaProps, TextAreaState, TextAreaStyle> = defineControl<
  TextAreaProps,
  TextAreaState,
  TextAreaStyle
>({
  name: 'textArea',
  init: (props) => ({ ...textState(props), top: 0, grab: null, onBar: false }),
  style: (theme) => ({ ...fieldStyle(theme), ...scrollbarStyle(theme) }),
  measure: () => ({ cols: 30, rows: 4 }),
  paint(c, painter) {
    const chars = Array.from(shownText(c, true));
    const width = widthOf(c);
    paintFieldBackground(painter, c, c.rows);
    if (chars.length === 0) {
      painted.set(c.node, 0);
      paintPlaceholder(painter, c, c.focused ? 1 : 0, Math.max(0, width - (c.focused ? 1 : 0)), c.rows);
      paintCaret(painter, c, undefined, 0, 0);
      return;
    }
    const rows = rowsOf(c);
    const m = metrics(c, rows);
    painted.set(c.node, m.offset);
    for (const [y, { start, end }] of rows.slice(m.offset, m.offset + m.view).entries()) {
      paintCells(painter, c, chars, start, end, 0, y);
    }
    const caret = Math.min(chars.length, caretOf(c.state));
    const row = rowOf(rows, caret);
    // Spaces at the end of a full row aren't drawn; the caret waits behind it.
    const x = Math.min(caret - rows[row].start, width);
    paintCaret(painter, c, caret < rows[row].end ? chars[caret] : undefined, x, row - m.offset);
    if (m.total > m.view) paintScrollbar(painter, c.cols - 1, 0, c.rows, m, c.style);
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  focusOnPress: true,
  mounted: (c) => () => leaveField(c),
  onFocus(c, byPress) {
    c.setState({ top: painted.get(c.node) ?? 0 });
    focusField(c, true, byPress);
  },
  onBlur(c) {
    c.setState({ top: painted.get(c.node) ?? 0, reveal: false });
    blurField(c);
  },
  onPointer(c, event) {
    const rows = rowsOf(c);
    const m = metrics(c, rows);
    if (event.type === 'down') c.setState({ onBar: event.button === 0 && m.total > m.view && event.x === c.cols - 1 });
    if (c.state.onBar && (event.type === 'down' || c.pressed || event.type !== 'move')) {
      if (event.type === 'down') c.state.field?.focus();
      return barPointer(c, event, m, (offset) => scrollTo(c, m, offset));
    }
    const at = Math.min(rows.length - 1, Math.max(0, m.offset + event.y));
    const row = rows[at];
    const cell = row.start + Math.max(0, event.x);
    return textPointer(c, true, event, Math.min(cell, rowEnd(rows, at)), Math.min(cell, row.end));
  },
  onWheel(c, event) {
    const m = metrics(c, rowsOf(c));
    return event.rows !== 0 && scrollTo(c, m, m.offset + event.rows);
  },
  onKey(c, event) {
    settleField(c, true);
    if (event.key === 'Enter' && !event.alt) {
      if (!event.ctrl && !event.meta) return 'native';
      if (!event.repeat) c.props.onSubmit?.(shownText(c, true));
      return true;
    }
    if (historyKey(c, true, event) || moveKey(c, event)) return true;
    return typingKey(event) ? 'native' : false;
  },
});
