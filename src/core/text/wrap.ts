import type { CellPainter, CellStyle } from '../buffer/buffer';
import type { Color } from '../buffer/color';
import { toSpans, type RichText, type TextLine, type TextSpan } from './rich';

export interface WrapOptions {
  /** Default true. False: only at line breaks. */
  wrap?: boolean;
  /** More lines than this end in `…`. */
  maxRows?: number;
}

/** One code point, as `toGlyphIds` counts them. */
interface TextCell {
  readonly char: string;
  readonly fg?: Color;
  readonly bg?: Color;
}

const LINE_BREAK = /\r\n|\r|\n/;
const charsOf = (text: string): string[] => [...text.normalize('NFC')];

function cellsOf(line: TextLine): TextCell[] {
  return line.flatMap(({ text, fg, bg }) => charsOf(text).map((char) => ({ char: char === '\t' ? ' ' : char, fg, bg })));
}

/** The text up to each line break. */
function paragraphsOf(text: RichText): TextCell[][] {
  const paragraphs: TextCell[][] = [[]];
  for (const span of toSpans(text)) {
    for (const [i, part] of span.text.split(LINE_BREAK).entries()) {
      if (i > 0) paragraphs.push([]);
      const paragraph = paragraphs.at(-1)!;
      for (const cell of cellsOf([{ ...span, text: part }])) paragraph.push(cell);
    }
  }
  return paragraphs;
}

/** Neighbours with the same colours become one span. */
function toLine(cells: readonly TextCell[]): TextLine {
  const spans: { text: string; fg?: Color; bg?: Color }[] = [];
  for (const { char, fg, bg } of cells) {
    const last = spans.at(-1);
    if (last && last.fg === fg && last.bg === bg) last.text += char;
    else spans.push({ text: char, ...colours({ fg, bg }) });
  }
  return spans;
}

const colours = ({ fg, bg }: { fg?: Color; bg?: Color } = {}): Pick<TextSpan, 'fg' | 'bg'> => ({
  ...(fg !== undefined && { fg }),
  ...(bg !== undefined && { bg }),
});

function wrapParagraph(cells: readonly TextCell[], cols: number): TextCell[][] {
  const lines: TextCell[][] = [];
  const isSpace = (i: number): boolean => cells[i].char === ' ';
  let start = 0;
  while (cells.length - start > cols) {
    let word = start;
    while (word < cells.length && isSpace(word)) word++;
    let end = start + cols;
    while (end > word && !isSpace(end)) end--;
    if (end <= word) {
      // No space after the first word that fits: cut it.
      end = start + cols;
      lines.push(cells.slice(start, end));
      start = end;
      continue;
    }
    let next = end;
    while (next < cells.length && isSpace(next)) next++;
    while (isSpace(end - 1)) end--;
    lines.push(cells.slice(start, end));
    if (next === cells.length) return lines;
    start = next;
  }
  lines.push(cells.slice(start));
  return lines;
}

/** The lines of a text in a space `cols` wide. Breaks between words, or inside one that is too long. */
export function wrapText(text: RichText, cols: number, options: WrapOptions = {}): TextLine[] {
  const { wrap = true, maxRows = Infinity } = options;
  if (!(cols >= 1 && maxRows >= 1)) return [];
  const width = Math.floor(cols);
  const limit = Math.floor(maxRows);
  const lines: TextLine[] = [];
  for (const paragraph of paragraphsOf(text)) {
    // Not `push(...lines)`: that fails for very many.
    for (const line of wrap ? wrapParagraph(paragraph, width) : [paragraph]) lines.push(toLine(line));
    if (lines.length > limit) break;
  }
  if (lines.length <= limit) return lines;
  const last = lines[limit - 1];
  return [...lines.slice(0, limit - 1), truncateLine([...last, { text: '…', ...colours({ fg: last.at(-1)?.fg }) }], width)];
}

/** The number of cells in a line. */
export function lineCols(line: TextLine): number {
  return line.reduce((sum, span) => sum + charsOf(span.text).length, 0);
}

/** The size of a text wrapped at `maxCols`. */
export function measureRich(text: RichText, maxCols = Infinity, wrap = true): { cols: number; rows: number } {
  const lines = wrapText(text, maxCols, { wrap });
  return { cols: lines.reduce((widest, line) => Math.max(widest, lineCols(line)), 0), rows: lines.length };
}

/** The line, or as much of it as fits before a `…`. */
export function truncateLine(line: TextLine, cols: number): TextLine {
  if (!(cols >= 1)) return [];
  if (lineCols(line) <= cols) return line;
  const cells = cellsOf(line);
  const kept = cells.slice(0, Math.floor(cols) - 1);
  return toLine([...kept, { ...(kept.at(-1) ?? cells[0]), char: '…' }]);
}

/** Paint one line. A colour that neither its span nor `base` has stays as it is. Returns the cells used. */
export function paintLine(painter: CellPainter, x: number, y: number, line: RichText, base?: CellStyle): number {
  let used = 0;
  for (const span of toSpans(line)) {
    const style = { ...base, ...colours({ fg: span.fg ?? base?.fg, bg: span.bg ?? base?.bg }) };
    painter.text(x + used, y, span.text, style);
    used += charsOf(span.text).length;
  }
  return used;
}
