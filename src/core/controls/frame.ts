import type { BorderStyle } from '../buffer/box';
import type { CellPainter } from '../buffer/buffer';
import { visibleColor, type Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import type { RichText, TextLine } from '../text/rich';
import { lineCols, paintLine, truncateLine, wrapText } from '../text/wrap';

export interface PaintFrameOptions {
  frame: BorderStyle;
  /** Of the lines. */
  border: Color;
  /** Behind the lines, and inside when `fill` is true. A see-through one leaves what is there. */
  background: Color;
  /** Default true. False: the inside isn't painted. */
  fill?: boolean;
  /** The title. Only its first line. */
  heading?: RichText;
  /** Of the title. Default `border`. */
  title?: Color;
  /** Default false. */
  closeButton?: boolean;
  /** Default `border`. */
  close?: Color;
  closeHover?: Color;
  closeHoverBg?: Color;
  /** Default `'×'`. */
  closeGlyph?: Glyph;
  /** The pointer is over the close button. */
  closeHot?: boolean;
}

/** The cells of the top line that a title can't use. */
const aroundHeading = (closeButton: boolean): number => (closeButton ? 8 : 5);
const headingLine = (heading: RichText | undefined): TextLine => wrapText(heading ?? '', Infinity)[0];

/** A frame with a title at the left and a 3-cell close button at the right: `┌─ Inventory ───[×]┐`. */
export function paintFrame(painter: CellPainter, cols: number, rows: number, options: PaintFrameOptions): void {
  const { frame, border, fill = true, heading, closeButton = false, closeHot = false } = options;
  const bg = visibleColor(options.background);
  painter.box(0, 0, cols, rows, { border: frame, fg: border, bg, ...(fill && { fill: ' ' }) });

  const line = truncateLine(headingLine(heading), cols - aroundHeading(closeButton));
  if (line.length > 0) {
    const style = { fg: options.title ?? border, bg };
    painter.put(2, 0, ' ', style);
    const used = paintLine(painter, 3, 0, line, style);
    painter.put(3 + used, 0, ' ', style);
  }

  if (!closeButton || cols < 5) return;
  const { close = border, closeHover = close, closeHoverBg, closeGlyph = '×' } = options;
  const hotBg = closeHoverBg === undefined ? undefined : visibleColor(closeHoverBg);
  const style = closeHot ? { fg: closeHover, bg: hotBg ?? bg } : { fg: close, bg };
  painter.put(cols - 4, 0, '[', style);
  painter.put(cols - 3, 0, closeGlyph, style);
  painter.put(cols - 2, 0, ']', style);
}

/** The width at which the whole title can be seen. */
export function frameHeadingCols(heading: RichText | undefined, closeButton: boolean): number {
  const cols = lineCols(headingLine(heading));
  if (cols === 0) return closeButton ? 6 : 2;
  return cols + aroundHeading(closeButton);
}

/** Whether a cell of a frame `cols` wide belongs to its close button. */
export function closeButtonAt(x: number, y: number, cols: number): boolean {
  return y === 0 && x >= cols - 4 && x <= cols - 2 && cols >= 5;
}
