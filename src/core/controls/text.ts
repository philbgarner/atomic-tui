import { TRANSPARENT, visibleColor, type Color } from '../buffer/color';
import type { CellPainter } from '../buffer/buffer';
import type { RichText, TextLine } from '../text/rich';
import { lineCols, measureRich, paintLine, truncateLine, wrapText } from '../text/wrap';
import { defineControl, type ControlDef } from '../ui/control';
import type { Theme } from '../theme/theme';

export type TextAlign = 'left' | 'center' | 'right';
export interface TextProps {
  /** May have line breaks. */
  text: RichText;
  /** Default true. False: lines that are too long are cut off. */
  wrap?: boolean;
  /** Default `'left'`. */
  align?: TextAlign;
}
export interface TextStyle {
  text: Color;
  background: Color;
}
export interface LabelProps {
  text: RichText;
  /** Default `'left'`. */
  align?: TextAlign;
}

const textStyle = ({ colors }: Theme): TextStyle => ({ text: colors.text, background: TRANSPARENT });

function paintAligned(painter: CellPainter, cols: number, row: number, line: TextLine, align: TextAlign | undefined, style: TextStyle): void {
  const free = Math.max(0, cols - lineCols(line));
  const x = align === 'right' ? free : align === 'center' ? Math.floor(free / 2) : 0;
  // A see-through background would erase the panel behind the text.
  paintLine(painter, x, row, line, { fg: style.text, bg: visibleColor(style.background) });
}

/** Text that wraps between words. */
export const text: ControlDef<TextProps, undefined, TextStyle> = defineControl<TextProps, undefined, TextStyle>({
  name: 'text',
  covers: false,
  style: textStyle,
  measure({ props: { text: value, wrap = true } }, maxCols) {
    const size = measureRich(value, maxCols, wrap);
    // Text with only line breaks has no width, but it has rows.
    if (size.rows > 0) return size;
    const whole = measureRich(value);
    return whole.cols === 0 ? whole : size;
  },
  paint(c, painter) {
    const { text: value, wrap, align } = c.props;
    for (const [row, line] of wrapText(value, c.cols, { wrap }).entries()) paintAligned(painter, c.cols, row, line, align, c.style);
  },
});

/** The first line, ending in `…` when there are more. */
function labelLine(value: RichText): TextLine {
  const [first, ...more] = wrapText(value, Infinity);
  return more.length === 0 ? first : [...first, { ...first.at(-1), text: '…' }];
}

/** One line of text that ends in `…` where it doesn't fit. */
export const label: ControlDef<LabelProps, undefined, TextStyle> = defineControl<LabelProps, undefined, TextStyle>({
  name: 'label',
  covers: false,
  style: textStyle,
  measure: (c, maxCols) => ({ cols: Math.min(maxCols, lineCols(labelLine(c.props.text))), rows: 1 }),
  paint: (c, painter) =>
    paintAligned(painter, c.cols, 0, truncateLine(labelLine(c.props.text), c.cols), c.props.align, c.style),
});
