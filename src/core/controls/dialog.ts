import { fadeLayer } from '../animation/layerMotion';
import { rgba, visibleColor, type Color } from '../buffer/color';
import { sameRich, type RichText, type TextLine } from '../text/rich';
import { paintLine, wrapText } from '../text/wrap';
import { controlOverrides } from '../theme/theme';
import { LAYER_ORDER, defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { keepParts, keptPart, part, type PartSpec } from '../ui/parts';
import { button } from './button';
import { isOpen } from './openClose';
import { barPointer, maxOffset, paintScrollbar, scrollbarStyle, type ScrollMetrics } from './scrollbar';
import { text, type TextProps, type TextStyle } from './text';
import { windowControl, type WindowProps, type WindowState, type WindowStyle } from './window';

export interface DialogButton {
  id: string;
  label: RichText;
  disabled?: boolean;
}
export interface DialogProps extends WindowProps {
  /** Above the children. It wraps. */
  message?: RichText;
  /** A row below the children, at the right. Each needs an id of its own. */
  buttons?: readonly DialogButton[];
  /** One of `buttons` was pressed. The dialog doesn't close itself: set `open` to false. */
  onSelect?(id: string): void;
  /** A press outside asks for closing, as Escape does. Default false. */
  closeOnOutside?: boolean;
  /** Darken what is behind it. Default true. */
  dim?: boolean;
}
export interface DialogStyle extends WindowStyle {
  /** Over what is behind it. */
  sheet: Color;
}

interface SheetProps {
  open: boolean;
  color: Color;
}

function fade(c: ControlView<SheetProps>): void {
  if (!c.ui || !c.layer) return;
  fadeLayer(c.layer, c.props.open ? 1 : 0, { animator: c.ui.animator, duration: c.theme.animations ? undefined : 0 });
}

/** The see-through sheet behind a dialog. A layer of its own, so that nothing the dialog does moves it. */
const dialogSheet: ControlDef<SheetProps> = defineControl<SheetProps, unknown>({
  name: 'dialogSheet',
  layer: LAYER_ORDER.dialog,
  behind: true,
  defaults: { width: '100%', height: '100%', passThrough: true },
  inert: (c) => !c.props.open,
  paint(c, painter) {
    const bg = visibleColor(c.props.color);
    if (bg !== undefined) painter.fill(0, 0, c.cols, c.rows, ' ', { bg });
  },
  layerAdded(c, layer) {
    layer.set({ opacity: 0 });
    fade(c);
  },
  changed(c, previous) {
    if (c.props.open !== previous.open) fade(c);
  },
});

interface MessageState {
  offset: number;
  grab: number | null;
}
type MessageProps = TextProps & { open: boolean };
type MessageView = ControlView<MessageProps, MessageState, TextStyle>;

/** The lines, with a free column for a bar when there are more than fit. */
function messageLines({ props, cols, rows }: MessageView): readonly TextLine[] {
  const lines = wrapText(props.text, cols);
  return lines.length > rows ? wrapText(props.text, Math.max(1, cols - 1)) : lines;
}
function messageMetrics(c: MessageView): ScrollMetrics {
  const m = { total: messageLines(c).length, view: c.rows, offset: 0 };
  return { ...m, offset: Math.min(maxOffset(m), c.state.offset) };
}
function scrollMessage(c: MessageView, offset: number): boolean {
  const m = messageMetrics(c);
  const next = Math.min(maxOffset(m), Math.max(0, offset));
  if (next === m.offset) return false;
  c.setState({ offset: next });
  return true;
}

/** It takes the room that the rest of the dialog leaves, but at least a few lines, and scrolls when that isn't enough. */
const dialogMessage: ControlDef<MessageProps, MessageState, TextStyle> = {
  name: 'dialogMessage',
  lead: true,
  claim: -1,
  keep: 3,
  init: () => ({ offset: 0, grab: null }),
  style: (theme) => ({ ...text.style!(theme), ...controlOverrides(theme.controls, 'text') }),
  changed(c, previous) {
    const isNew = !sameRich(c.props.text, previous.text) || (c.props.open && !previous.open);
    if (isNew) c.setState({ offset: 0, grab: null });
  },
  measure: (c, maxCols) => text.measure!(c as unknown as ControlView<TextProps, undefined, TextStyle>, maxCols),
  paint(c, painter) {
    const m = messageMetrics(c);
    const shown = messageLines(c).slice(m.offset, m.offset + m.view);
    for (const [row, line] of shown.entries()) {
      paintLine(painter, 0, row, line, { fg: c.style.text, bg: visibleColor(c.style.background) });
    }
    if (m.total > m.view) paintScrollbar(painter, c.cols - 1, 0, c.rows, m, scrollbarStyle(c.theme));
  },
  onWheel: (c, event) => event.rows !== 0 && scrollMessage(c, messageMetrics(c).offset + event.rows),
  onPointer: (c, event) => barPointer(c, event, messageMetrics(c), (offset) => scrollMessage(c, offset)),
};

const buttonRow: ControlDef<Pick<DialogProps, 'buttons' | 'onSelect'>> = {
  name: 'buttonRow',
  covers: false,
  claim: 1,
  content: () => ({ direction: 'row', gap: 2, justify: 'end', align: 'stretch', stacks: true }),
  parts: (c) =>
    keepParts(
      c.node,
      (c.props.buttons ?? []).map(({ id, label, disabled }) =>
        part(id, button, { label, disabled, onClick: () => c.props.onSelect?.(id) }),
      ),
    ),
};

type DialogView = ControlView<DialogProps, WindowState, DialogStyle>;

function dialogParts(c: DialogView): readonly UiNode[] {
  const { node, props, style } = c;
  const { message, buttons = [], dim = true } = props;
  // Read when it is called: a new handler alone doesn't make new parts. And once only: another key can come before it is gone.
  const onSelect = (id: string): void => {
    if (isOpen(c.props)) c.props.onSelect?.(id);
  };
  const specs: PartSpec[] = [];
  if (dim) specs.push(part('sheet', dialogSheet, { open: isOpen(props), color: style.sheet }));
  if (message !== undefined) specs.push(part('message', dialogMessage, { text: message, open: isOpen(props) }));
  if (buttons.length > 0) specs.push(part('buttons', buttonRow, { buttons, onSelect }));
  return keepParts(node, specs);
}

/** A window that takes over the screen until it is closed. */
export const dialogControl: ControlDef<DialogProps, WindowState, DialogStyle> = defineControl<DialogProps, WindowState, DialogStyle>({
  ...windowControl,
  name: 'dialog',
  layer: LAYER_ORDER.dialog,
  defaults: { minWidth: 24, maxWidth: 50 },
  style: (theme) => ({ ...windowControl.style!(theme), frame: theme.frames.dialog, sheet: rgba(0, 0, 0, 0.6) }),
  content({ props: { gap = 1, padding = 0, align = 'stretch' } }) {
    const [down, across] = [1 + padding, 2 + padding];
    return { direction: 'column', gap, align, insets: { top: down, right: across, bottom: down, left: across } };
  },
  parts: dialogParts,
  // The message can't have the focus itself, or it would take it from the first button.
  onKey(c, event) {
    const step = new Map([['PageUp', -1], ['PageDown', 1]]).get(event.key);
    const message = keptPart(c.node, 'message');
    if (!step || !message || event.ctrl || event.alt || event.meta || event.shift) return false;
    const view = message.view as MessageView;
    const m = messageMetrics(view);
    return scrollMessage(view, m.offset + step * Math.max(1, m.view - 1));
  },
  // By `open`, not by whether it can still be seen: while it closes, clicks go to what is behind it.
  modal: (c) =>
    isOpen(c.props) ? { dismissOnOutside: c.props.closeOnOutside === true, onDismiss: () => c.props.onClose?.() } : null,
});
