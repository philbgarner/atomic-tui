import type { CellPainter } from '../buffer/buffer';
import { visibleColor, type Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import { isActivateKey } from '../input/events';
import { plainText, type RichText, type TextLine } from '../text/rich';
import { lineCols, paintLine, truncateLine, wrapText } from '../text/wrap';
import type { Theme } from '../theme/theme';
import { changeValue, currentValue, defineControl, type ControlDef } from '../ui/control';

export interface CheckboxProps {
  /** Only its first line. */
  label: RichText;
  /** The host holds it. */
  value?: boolean;
  /** Or the control does, starting here. */
  defaultValue?: boolean;
  onChange?(value: boolean): void;
}
/** What a checkbox and a radio group have in common. */
export interface ChoiceStyle {
  text: Color;
  mark: Color;
  bracket: Color;
  hoverBackground: Color;
  focusText: Color;
  disabledText: Color;
}
export interface CheckboxStyle extends ChoiceStyle {
  tick: Glyph;
}

export function choiceStyle({ colors }: Theme): ChoiceStyle {
  return {
    text: colors.text,
    mark: colors.accent,
    bracket: colors.textDim,
    hoverBackground: colors.hover,
    focusText: colors.accent,
    disabledText: colors.disabled,
  };
}

const lineOf = (label: RichText): TextLine => wrapText(label, Infinity)[0];

/** The cells of `[x] label`. */
export const choiceCols = (label: RichText): number => 4 + lineCols(lineOf(label));

/** `[x] label` or `(x) label`. */
export function paintChoice(
  painter: CellPainter,
  at: { readonly x: number; readonly y: number; readonly cols: number },
  look: {
    readonly brackets: '[]' | '()';
    readonly mark: Glyph | null;
    readonly label: RichText;
    readonly style: ChoiceStyle;
    readonly focused: boolean;
    readonly hovered: boolean;
    readonly disabled: boolean;
  },
): void {
  const { x, y, cols } = at;
  const { brackets, mark, label, style, focused, hovered, disabled } = look;
  if (hovered) painter.fill(x, y, cols, 1, ' ', { bg: visibleColor(style.hoverBackground) });
  const bracket = { fg: disabled ? style.disabledText : style.bracket };
  painter.put(x, y, brackets[0], bracket);
  painter.put(x + 1, y, mark ?? ' ', { fg: disabled ? style.disabledText : style.mark });
  painter.put(x + 2, y, brackets[1], bracket);
  const line = truncateLine(lineOf(focused || disabled ? plainText(label) : label), cols - 4);
  paintLine(painter, x + 4, y, line, { fg: disabled ? style.disabledText : focused ? style.focusText : style.text });
}

/** `[✓] label` */
export const checkbox: ControlDef<CheckboxProps, { value: boolean }, CheckboxStyle> = defineControl<
  CheckboxProps,
  { value: boolean },
  CheckboxStyle
>({
  name: 'checkbox',
  init: ({ defaultValue = false }) => ({ value: defaultValue }),
  style: (theme) => ({ ...choiceStyle(theme), tick: theme.glyphs.tick }),
  measure: (c) => ({ cols: choiceCols(c.props.label), rows: 1 }),
  paint(c, painter) {
    const { style, focused, hovered, disabled } = c;
    const mark = currentValue<boolean>(c) ? style.tick : null;
    paintChoice(
      painter,
      { x: 0, y: 0, cols: c.cols },
      { brackets: '[]', mark, label: c.props.label, style, focused, hovered, disabled },
    );
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  onPointer(c, event) {
    if (event.type === 'down') return event.button === 0;
    if (event.type === 'click') changeValue<boolean>(c, !currentValue<boolean>(c));
    return false;
  },
  onKey(c, event) {
    if (!isActivateKey(event)) return false;
    changeValue<boolean>(c, !currentValue<boolean>(c));
    return true;
  },
});
