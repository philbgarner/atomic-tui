import { visibleColor, type Color } from '../buffer/color';
import { isActivateKey } from '../input/events';
import { isWithin } from '../input/hit';
import { plainText, type RichText, type TextLine } from '../text/rich';
import { lineCols, paintLine, truncateLine, wrapText } from '../text/wrap';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';

export interface ButtonProps {
  /** Only its first line. */
  label: RichText;
  onClick?(): void;
  /** Keys that press it from anywhere, such as `'Ctrl+S'`. Not while it is hidden, disabled or behind a modal. */
  shortcut?: string;
}
export interface ButtonStyle {
  text: Color;
  background: Color;
  hoverBg: Color;
  pressedBg: Color;
  focusText: Color;
  focusBg: Color;
  disabledText: Color;
}

type ButtonView = ControlView<ButtonProps, undefined, ButtonStyle>;

const lineOf = (label: RichText): TextLine => wrapText(label, Infinity)[0];

function backgroundOf({ style, disabled, focused, pressed, hovered }: ButtonView): Color {
  if (disabled) return style.background;
  if (focused) return style.focusBg;
  if (hovered) return pressed ? style.pressedBg : style.hoverBg;
  return style.background;
}

/** Takes the shortcut of a button away again. */
const registered = new WeakMap<UiNode, () => void>();

function removeShortcut(node: UiNode): void {
  registered.get(node)?.();
  registered.delete(node);
}

function setShortcut(c: ButtonView): void {
  const { node, ui, props } = c;
  removeShortcut(node);
  if (!ui?.input || props.shortcut === undefined) return;
  const { input } = ui;
  const run = (): boolean => {
    // The same as for the keyboard: also not while a window around it is closing.
    if (!ui.focusables().includes(node) || (input.modal && !isWithin(node, input.modal))) return false;
    c.props.onClick?.();
    return true;
  };
  registered.set(node, input.shortcut(props.shortcut, run, { whileModal: true }));
}

/** A filled block with a label. */
export const button: ControlDef<ButtonProps, undefined, ButtonStyle> = defineControl<ButtonProps, undefined, ButtonStyle>({
  name: 'button',
  style: ({ colors }) => ({
    text: colors.text,
    background: colors.surfaceRaised,
    hoverBg: colors.hover,
    pressedBg: colors.pressed,
    focusText: colors.accentText,
    focusBg: colors.accent,
    disabledText: colors.disabled,
  }),
  measure: (c) => ({ cols: lineCols(lineOf(c.props.label)) + 4, rows: 1 }),
  paint(c, painter) {
    const { cols, rows, style, focused, disabled } = c;
    const bg = visibleColor(backgroundOf(c));
    painter.fill(0, 0, cols, rows, ' ', { bg });
    const plain = focused || disabled;
    const line = truncateLine(plain ? lineOf(plainText(c.props.label)) : lineOf(c.props.label), Math.max(0, cols - 2));
    const fg = disabled ? style.disabledText : focused ? style.focusText : style.text;
    paintLine(painter, Math.floor((cols - lineCols(line)) / 2), Math.floor((rows - 1) / 2), line, { fg, bg });
  },
  focusable: () => true,
  mounted(c) {
    setShortcut(c);
    return () => removeShortcut(c.node);
  },
  changed(c, previous) {
    if (c.props.shortcut !== previous.shortcut) setShortcut(c);
  },
  onPointer(c, event) {
    if (event.type === 'down') return event.button === 0;
    if (event.type === 'click') c.props.onClick?.();
    return false;
  },
  onKey(c, event) {
    if (!isActivateKey(event)) return false;
    c.props.onClick?.();
    return true;
  },
});
