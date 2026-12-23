import type { CellPainter } from '../buffer/buffer';
import { visibleColor, type Color } from '../buffer/color';
import type { UiKeyEvent, UiPointerEvent } from '../input/events';
import type { DomField } from '../input/field';
import { nodeOrigin } from '../input/hit';
import { plainText } from '../text/rich';
import { truncateLine, wrapText } from '../text/wrap';
import type { Theme } from '../theme/theme';
import { changeValue, currentValue, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import {
  NO_HISTORY, cellCount, cellToOffset, cleanText, limitInsert, offsetToCell, recordEdit, stepHistory, wordAt, type EditHistory,
} from './editModel';

export interface TextValueProps {
  /** The text. The host holds it, and must give the new one after `onChange`. */
  value?: string;
  /** Or the control does, starting here. */
  defaultValue?: string;
  /** Shown while it is empty. */
  placeholder?: string;
  /** In characters. A longer text from the host stays, but can't grow. */
  maxLength?: number;
  /** After every edit. */
  onChange?(value: string): void;
  /** Enter, or Ctrl+Enter in a text area. */
  onSubmit?(value: string): void;
}
/** Offsets are in cells. */
export interface TextEditState {
  /** Used when `value` isn't given. */
  value: string;
  field: DomField | null;
  /** Where the selection began. */
  anchor: number;
  start: number;
  end: number;
  /** The caret is at `start`. */
  backward: boolean;
  /** The column that up and down keep to. */
  goal: number | null;
  /** Scroll to the caret. */
  reveal: boolean;
  /** The text before the composition that is going on. */
  base: string | null;
  /** Undo knows about that composition. */
  recorded: boolean;
  /** For undo, while it has the focus. */
  history: EditHistory;
  /** Ends the subscription to `afterUpdate`. */
  off: (() => void) | null;
}
export interface FieldStyle {
  text: Color;
  background: Color;
  focusBackground: Color;
  placeholder: Color;
  disabledText: Color;
  selectionText: Color;
  selectionBackground: Color;
  caretText: Color;
  caretBackground: Color;
}

export type TextView = ControlView<TextValueProps & { readonly password?: boolean }, TextEditState, FieldStyle>;

export function fieldStyle({ colors }: Theme): FieldStyle {
  return {
    text: colors.text,
    background: colors.surfaceRaised,
    focusBackground: colors.hover,
    placeholder: colors.textDim,
    disabledText: colors.disabled,
    selectionText: colors.accentText,
    selectionBackground: colors.accent,
    caretText: colors.surface,
    caretBackground: colors.textStrong,
  };
}

export function textState({ defaultValue = '' }: TextValueProps): TextEditState {
  return {
    value: defaultValue, field: null, anchor: 0, start: 0, end: 0, backward: false, goal: null, reveal: false, base: null, recorded: false,
    history: NO_HISTORY, off: null,
  };
}

/** The text as it is drawn and as it goes into the field. */
export function shownText(c: TextView, multiline: boolean): string {
  const value: unknown = currentValue<string>(c);
  // Never the value itself: it may be a password.
  if (typeof value !== 'string') throw new TypeError(`The value of "${c.node.def.name}" must be a string, not ${typeof value}.`);
  return cleanText(value, multiline);
}

export const caretOf = ({ start, end, backward }: TextEditState): number => (backward ? start : end);

function maxLengthOf({ props: { maxLength }, node }: TextView): number | undefined {
  if (maxLength === undefined || maxLength === Infinity) return undefined;
  if (!(maxLength >= 0)) throw new RangeError(`The maxLength of "${node.def.name}" must be 0 or more, not ${maxLength}.`);
  return Math.floor(maxLength);
}

/** Where the caret was last drawn, inside the control. */
const caretCells = new WeakMap<UiNode, { x: number; y: number }>();
/** The user moved the caret, so what is around the control must show it once it is drawn. */
const moved = new WeakSet<UiNode>();

/** Call when the user has moved the caret. */
export function followCaret(c: TextView): void {
  moved.add(c.node);
  c.ui?.requestUpdate();
}

function selectionIn(field: DomField): Pick<TextEditState, 'anchor' | 'start' | 'end' | 'backward'> {
  const start = offsetToCell(field.value, field.selectionStart);
  const end = offsetToCell(field.value, field.selectionEnd);
  const backward = field.selectionDirection === 'backward' && start !== end;
  return { anchor: backward ? end : start, start, end, backward };
}

/** The user changed something in the hidden field. */
function edited(c: TextView, multiline: boolean): void {
  const { field } = c.state;
  if (!field) return;
  const before = shownText(c, multiline);
  const base = c.state.base ?? before;
  const { composing } = field;
  // Disabled a moment ago, and the field is about to be closed.
  const next = c.disabled
    ? { value: before, caret: 0 }
    : limitInsert(base, cleanText(field.value, multiline), offsetToCell(field.value, field.selectionEnd), maxLengthOf(c));
  // An input method keeps its own idea of the text, so nothing is put right before it is done.
  if (!composing && field.value !== next.value) {
    field.setValue(next.value);
    const at = cellToOffset(next.value, next.caret);
    field.setSelection(at, at);
  }
  const selection = selectionIn(field);
  const { start, end, history } = c.state;
  // A composition is one step of its own, taken when it begins to change the text.
  const composition = composing || c.state.base !== null;
  const isEdit = next.value !== before && !c.state.recorded;
  const recorded = (): EditHistory => {
    const [from, to] = [{ value: before, start, end }, { value: next.value, start: selection.start, end: selection.end }];
    return composition ? { ...recordEdit({ ...history, kind: null }, from, to), kind: null } : recordEdit(history, from, to);
  };
  c.setState({
    ...selection,
    goal: null,
    reveal: true,
    base: composing ? base : null,
    recorded: composing && (c.state.recorded || isEdit),
    ...(isEdit && { history: recorded() }),
  });
  followCaret(c);
  if (next.value !== before) changeValue<string>(c, next.value);
}

/**
 * The browser has an undo of its own, but it loses count when the text is set from here, and it goes on to undo what was typed
 * into other fields of the page.
 */
function travel(c: TextView, multiline: boolean, step: 'undo' | 'redo'): void {
  const { field, start, end, history } = c.state;
  if (!field || field.composing || c.disabled) return;
  const value = shownText(c, multiline);
  const found = stepHistory(history, { value, start, end }, step);
  if (!found) return;
  const { edit } = found;
  field.setValue(edit.value);
  field.setSelection(cellToOffset(edit.value, edit.start), cellToOffset(edit.value, edit.end), 'forward');
  c.setState({
    history: found.history, anchor: edit.start, start: edit.start, end: edit.end, backward: false, goal: null, reveal: true,
  });
  followCaret(c);
  if (edit.value !== value) changeValue<string>(c, edit.value);
}

/** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, or with Cmd. Returns whether it was one of them. */
export function historyKey(c: TextView, multiline: boolean, { key, shift, ctrl, alt, meta }: UiKeyEvent): boolean {
  const name = key.toLowerCase();
  if ((!ctrl && !meta) || alt || (name !== 'z' && name !== 'y')) return false;
  travel(c, multiline, name === 'y' || shift ? 'redo' : 'undo');
  return true;
}

/** After each pass: put right what the host made of the text, and follow the caret. */
function reconcile(c: TextView, multiline: boolean): void {
  const { field } = c.state;
  if (!field) return;
  const caret = caretCells.get(c.node);
  if (moved.delete(c.node) && caret) c.ui?.input?.reveal(c.node, { ...caret, cols: 1, rows: 1 });
  if (field.composing) return;
  syncField(c, multiline);
  if (!caret) return;
  const { x, y } = nodeOrigin(c.node);
  field.place(x + caret.x, y + caret.y);
}

/** Give the field the text the host has decided on. The caret stays at its place in the text. */
function syncField(c: TextView, multiline: boolean): void {
  const { field, anchor, start, end, backward } = c.state;
  if (!field || field.composing) return;
  const value = shownText(c, multiline);
  if (field.value === value) return;
  const count = cellCount(value);
  const [from, to] = [Math.min(start, count), Math.min(end, count)];
  field.setValue(value);
  field.setSelection(cellToOffset(value, from), cellToOffset(value, to), backward ? 'backward' : 'forward');
  c.setState({ anchor: Math.min(anchor, count), start: from, end: to });
}

/**
 * Before a key or a press: take in what the host has made of the text, which may be waiting for the next pass, and the last
 * change of the selection, which may not have been reported yet.
 */
export function settleField(c: TextView, multiline: boolean): void {
  const { field } = c.state;
  if (!field || field.composing) return;
  if (field.value !== shownText(c, multiline)) c.ui?.flush();
  // The pass can have taken the focus away.
  if (c.state.field !== field) return;
  const { start, end, backward } = c.state;
  const now = selectionIn(field);
  if (now.start !== start || now.end !== end || now.backward !== backward) c.setState({ ...now, goal: null, reveal: true });
}

/** `byPress`: the view stays where it is, and the press then puts the caret down. */
export function focusField(c: TextView, multiline: boolean, byPress = false): void {
  c.state.off?.();
  const value = shownText(c, multiline);
  const at = cellCount(value);
  c.setState({ field: null, off: null, base: null, recorded: false, history: NO_HISTORY, goal: null, anchor: at, start: at, end: at, backward: false, reveal: !byPress });
  const field = c.ui?.input?.openField(c.node, {
    multiline,
    password: c.props.password === true,
    onChange: () => edited(c, multiline),
    onHistory: (step) => travel(c, multiline, step),
  });
  if (!field) return;
  field.setValue(value);
  field.setSelection(value.length, value.length);
  c.setState({ field, off: c.ui!.afterUpdate(() => reconcile(c, multiline)) });
  if (!byPress) followCaret(c);
}

/** The input closes the field itself. */
export function blurField(c: TextView): void {
  c.state.off?.();
  moved.delete(c.node);
  c.setState({ field: null, off: null, goal: null, base: null, recorded: false, history: NO_HISTORY });
}

/** For `mounted`: the UI may be destroyed without its input. */
export function leaveField(c: TextView): void {
  c.state.off?.();
  c.state.field?.close();
}

/** Select from `anchor` to `head`, where the caret goes. */
export function select(c: TextView, multiline: boolean, anchor: number, head: number): void {
  const value = shownText(c, multiline);
  const count = cellCount(value);
  const [from, to] = [anchor, head].map((cell) => Math.min(count, Math.max(0, cell)));
  const [start, end] = [Math.min(from, to), Math.max(from, to)];
  const backward = to < from;
  // The offsets below are for this text.
  syncField(c, multiline);
  c.state.field?.setSelection(cellToOffset(value, start), cellToOffset(value, end), backward ? 'backward' : 'forward');
  c.setState({ anchor: from, start, end, backward, goal: null, reveal: true });
}

/** A press on the text at a cell. `dragCell` is where a drag there ends, if that is another place. */
export function textPointer(c: TextView, multiline: boolean, e: UiPointerEvent, cell: number, dragCell = cell): true | void {
  const { field, anchor } = c.state;
  switch (e.type) {
    case 'down': {
      if (e.button !== 0) return;
      // Clicking elsewhere ends a composition, as it does in a field that can be seen.
      if (field?.composing) field.reopen();
      else {
        settleField(c, multiline);
        field?.focus();
      }
      const value = shownText(c, multiline);
      // The words in a password are nobody's business.
      if (e.clicks >= 3 || (e.clicks === 2 && c.props.password)) select(c, multiline, 0, cellCount(value));
      else if (e.clicks === 2) {
        const word = wordAt(value, cell);
        select(c, multiline, word.start, word.end);
      } else select(c, multiline, e.shift ? anchor : cell, cell);
      return true;
    }
    case 'move':
      if (!c.pressed) return;
      select(c, multiline, anchor, dragCell);
      return true;
    case 'click':
      // Browsers raise a phone's keyboard only for a focus made as the finger lifts.
      if (e.kind === 'touch') field?.reopen();
      // Not at the press: scrolling then would put the click somewhere else.
      followCaret(c);
      return;
    default:
      return;
  }
}

const EDIT_KEYS: ReadonlySet<string> = new Set([
  'Backspace', 'Delete', 'Insert', 'ArrowLeft', 'ArrowRight', 'Home', 'End',
  // Accents, input methods and the keyboards of phones.
  'Dead', 'Process', 'Unidentified', 'Compose',
]);
const COMMANDS: ReadonlySet<string> = new Set(['a', 'c', 'v', 'x']);

/** Whether the hidden field must get a key. */
export function typingKey({ key, ctrl, alt, meta }: UiKeyEvent): boolean {
  if (EDIT_KEYS.has(key)) return true;
  if ((ctrl || meta) && !alt && COMMANDS.has(key.toLowerCase())) return true;
  // Ctrl and Alt together are AltGr.
  return [...key].length === 1 && !meta && (!ctrl || alt);
}

// --- Drawing ---

/** Draw cells `from` to `to` of the text, with the selection. */
export function paintCells(
  painter: CellPainter,
  c: TextView,
  chars: readonly string[],
  from: number,
  to: number,
  x: number,
  y: number,
): void {
  const { style, state, props } = c;
  const fg = c.disabled ? style.disabledText : style.text;
  const selection = { fg: style.selectionText, bg: visibleColor(style.selectionBackground) };
  for (let at = from; at < Math.min(to, chars.length); at++) {
    const selected = c.focused && at >= state.start && at < state.end;
    painter.put(x + at - from, y, props.password ? '•' : chars[at], selected ? selection : { fg });
  }
}

/** Draw the caret over the character at it, or remember where it would be when there is a selection. */
export function paintCaret(painter: CellPainter, c: TextView, char: string | undefined, x: number, y: number): void {
  if (!c.focused) return;
  caretCells.set(c.node, { x, y });
  const { style, state, props } = c;
  if (state.start !== state.end) return;
  const glyph = char === undefined || char === '\n' ? ' ' : props.password ? '•' : char;
  painter.put(x, y, glyph, { fg: style.caretText, bg: visibleColor(style.caretBackground) });
}

export function paintFieldBackground(painter: CellPainter, c: TextView, rows: number): void {
  const { style } = c;
  painter.fill(0, 0, c.cols, rows, ' ', { bg: visibleColor(c.focused ? style.focusBackground : style.background) });
}

/** The placeholder, up to `rows` lines of it. */
export function paintPlaceholder(painter: CellPainter, c: TextView, x: number, cols: number, rows: number): void {
  const lines = wrapText(c.props.placeholder ?? '', cols, { wrap: rows > 1, maxRows: rows });
  const fg = c.disabled ? c.style.disabledText : c.style.placeholder;
  for (const [y, line] of lines.entries()) painter.text(x, y, plainText(truncateLine(line, cols)), { fg });
}
