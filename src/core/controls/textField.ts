import { defineControl, type ControlDef } from '../ui/control';
import type { UiNode } from '../ui/node';
import { cellCount, scrollToShow } from './editModel';
import {
  blurField, caretOf, fieldStyle, focusField, historyKey, leaveField, paintCaret, paintCells, paintFieldBackground, paintPlaceholder, select,
  settleField, shownText, textPointer, textState, typingKey,
  type FieldStyle, type TextEditState, type TextValueProps, type TextView,
} from './textCommon';

export interface TextFieldProps extends TextValueProps {
  /** Shows dots. */
  password?: boolean;
}

/** The first character last drawn: a press is on what could be seen, also when focusing has moved the caret. */
const painted = new WeakMap<UiNode, number>();

function firstShown(c: TextView, count: number): number {
  if (!c.focused) return 0;
  const last = painted.get(c.node) ?? 0;
  // One more cell than the text has, for the caret behind it.
  return scrollToShow(last, c.state.reveal ? Math.min(count, caretOf(c.state)) : last, c.cols, count + 1);
}

/** Text of one line. */
export const textField: ControlDef<TextFieldProps, TextEditState, FieldStyle> = defineControl<
  TextFieldProps,
  TextEditState,
  FieldStyle
>({
  name: 'textField',
  init: textState,
  style: fieldStyle,
  measure: () => ({ cols: 20, rows: 1 }),
  paint(c, painter) {
    const chars = Array.from(shownText(c, false));
    paintFieldBackground(painter, c, 1);
    if (chars.length === 0) {
      painted.set(c.node, 0);
      paintPlaceholder(painter, c, c.focused ? 1 : 0, c.cols - (c.focused ? 1 : 0), 1);
      paintCaret(painter, c, undefined, 0, 0);
      return;
    }
    const first = firstShown(c, chars.length);
    painted.set(c.node, first);
    paintCells(painter, c, chars, first, first + c.cols, 0, 0);
    const caret = Math.min(chars.length, caretOf(c.state));
    paintCaret(painter, c, chars[caret], caret - first, 0);
  },
  // Not when it has been squeezed to nothing: what is typed there couldn't be seen.
  focusable: (c) => c.cols > 0 && c.rows > 0,
  focusOnPress: true,
  mounted: (c) => () => leaveField(c),
  changed(c, previous) {
    if (!c.state.field || (c.props.password ?? false) === (previous.password ?? false)) return;
    // The hidden field has to be of the other kind too, or the browser would let a password be copied.
    const { anchor, start, end } = c.state;
    focusField(c, false);
    select(c, false, anchor, anchor === start ? end : start);
  },
  onFocus: (c, byPress) => focusField(c, false, byPress),
  onBlur: blurField,
  onPointer(c, event) {
    const count = cellCount(shownText(c, false));
    const cell = Math.max(0, Math.min(event.x + (painted.get(c.node) ?? 0), count));
    return textPointer(c, false, event, cell);
  },
  onKey(c, event) {
    settleField(c, false);
    if (historyKey(c, false, event)) return true;
    if (typingKey(event)) return 'native';
    if (event.key !== 'Enter' || event.repeat || event.ctrl || event.alt || event.meta || !c.props.onSubmit) return false;
    c.props.onSubmit(shownText(c, false));
    return true;
  },
});
