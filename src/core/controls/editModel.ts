import { toGlyphIds } from '../glyphs/codepoints';
import { lineCols, wrapText } from '../text/wrap';

// A "cell offset" counts the cells before a place in a text: one per code point of its NFC form. A "DOM offset" counts UTF-16
// units, as `selectionStart` does.

/** Cell offsets; `end` is past the last cell drawn on the row. */
export interface TextRow {
  readonly start: number;
  readonly end: number;
}

/** The form in which one code point is one cell. */
export function cleanText(text: string, multiline: boolean): string {
  const lines = text.replace(/\r\n?/g, '\n');
  return (multiline ? lines : lines.replaceAll('\n', '')).normalize('NFC');
}

export function cellCount(text: string): number {
  return toGlyphIds(text).length;
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

/** Also right for a text that isn't in NFC yet, as during a composition. */
export function offsetToCell(value: string, offset: number): number {
  let end = clamp(offset, 0, value.length);
  const splitsPair = /[\uD800-\uDBFF]/.test(value.charAt(end - 1)) && /[\uDC00-\uDFFF]/.test(value.charAt(end));
  if (splitsPair) end--;
  return cellCount(value.slice(0, end));
}

export function cellToOffset(value: string, cell: number): number {
  let units = 0;
  let left = cell;
  for (const char of value) {
    if (left <= 0) break;
    units += char.length;
    left--;
  }
  return units;
}

/** The rows of a text as `wrapText` wraps it, with the place of each in the text. */
export function textRows(value: string, width: number): TextRow[] {
  const cols = Math.max(1, Math.floor(width));
  const rows: TextRow[] = [];
  let base = 0;
  for (const paragraph of value.split('\n')) {
    const cells = Array.from(paragraph);
    const isSpace = (at: number): boolean => cells[at] === ' ' || cells[at] === '\t';
    let pos = 0;
    for (const line of wrapText(paragraph, cols)) {
      const end = pos + lineCols(line);
      rows.push({ start: base + pos, end: base + end });
      const hasWord = line.some(({ text }) => /[^ ]/.test(text));
      pos = end;
      // The spaces where a line breaks are drawn on neither row.
      if (hasWord) while (isSpace(pos)) pos++;
    }
    base += cells.length + 1;
  }
  return rows;
}

/** Spaces that aren't drawn and a line break belong to the row before them. */
export function rowOf(rows: readonly TextRow[], cell: number): number {
  // From the start of a row on, so the last one that starts early enough.
  let [low, high] = [0, rows.length - 1];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (rows[middle].start <= cell) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The last place for the caret on a row. Past the end of a row that ends inside a word is already the next row. */
export function rowEnd(rows: readonly TextRow[], index: number): number {
  const { start, end } = rows[index];
  return rows[index + 1]?.start === end ? Math.max(start, end - 1) : end;
}

/** The scroll offset nearest to `scroll` that shows `pos`. */
export function scrollToShow(scroll: number, pos: number, view: number, total: number): number {
  const wanted = pos < scroll ? pos : pos >= scroll + view ? pos - view + 1 : scroll;
  return clamp(wanted, 0, Math.max(0, total - view));
}

const WORD = /[\p{L}\p{N}\p{M}_]/u;

/** The word at a cell, or just that cell when it isn't in one. */
export function wordAt(value: string, cell: number): { start: number; end: number } {
  const cells = Array.from(value);
  const isWord = (at: number): boolean => at >= 0 && at < cells.length && WORD.test(cells[at]);
  const from = cell >= cells.length ? cells.length - 1 : cell;
  if (!isWord(from)) return { start: Math.min(cell, cells.length), end: Math.min(cell + 1, cells.length) };
  let [start, end] = [from, from + 1];
  while (isWord(start - 1)) start--;
  while (isWord(end)) end++;
  return { start, end };
}

/** Cut what was just put in before the caret so that the text fits. One that was too long already may get shorter. */
export function limitInsert(
  previous: string,
  next: string,
  caret: number,
  max: number | undefined,
): { value: string; caret: number } {
  const count = cellCount(next);
  if (max === undefined || count <= max || count <= cellCount(previous)) return { value: next, caret };
  // What was too long before stays: only what is new is cut.
  const limit = Math.max(max, cellCount(previous));
  const cut = Math.min(count - limit, caret);
  const cells = Array.from(next);
  cells.splice(caret - cut, cut);
  return { value: cells.slice(0, limit).join(''), caret: Math.min(caret - cut, limit) };
}

/** A text with its selection, in cells. */
export interface Edit {
  readonly value: string;
  readonly start: number;
  readonly end: number;
}
export interface EditHistory {
  /** What it was before each step, the last one at the end. */
  readonly past: readonly Edit[];
  readonly future: readonly Edit[];
  /** What the last step was, when more of the same belongs to it. */
  readonly kind: 'insert' | 'delete' | null;
  /** Where that ended. */
  readonly at: number;
}
export const NO_HISTORY: EditHistory = { past: [], future: [], kind: null, at: 0 };
const MAX_STEPS = 200;

/** Remember an edit. Characters typed or deleted one after another are one step, up to the next word. */
export function recordEdit(history: EditHistory, before: Edit, after: Edit): EditHistory {
  const grown = cellCount(after.value) - cellCount(before.value);
  const caret = after.start === after.end;
  const hadCaret = before.start === before.end;
  const kind =
    caret && after.end === before.start + 1 && grown === 1 - (before.end - before.start) ? 'insert'
    : caret && hadCaret && grown === -1 ? 'delete'
    : null;
  const typed = (cell: number): string => Array.from(after.value)[cell] ?? '';
  const newWord = kind === 'insert' && /\s/.test(typed(after.end - 2)) && !/\s/.test(typed(after.end - 1));
  // Typing over a selection begins a step.
  const joins = hadCaret && kind !== null && kind === history.kind && history.at === before.end && !newWord;
  return {
    past: joins ? history.past : [...history.past, before].slice(-MAX_STEPS),
    future: [],
    kind,
    at: after.end,
  };
}

/** One step back or on from `now`, or null when there is none. */
export function stepHistory(history: EditHistory, now: Edit, step: 'undo' | 'redo'): { history: EditHistory; edit: Edit } | null {
  const all = step === 'undo' ? history.past : history.future;
  // An edit that the host refused has changed nothing.
  let count = all.length;
  while (count > 0 && all[count - 1].value === now.value) count--;
  const from = all.slice(0, count);
  const edit = from.at(-1);
  if (!edit) return null;
  const rest = from.slice(0, -1);
  const [past, future] = step === 'undo' ? [rest, [...history.future, now]] : [[...history.past, now], rest];
  return { history: { past, future, kind: null, at: 0 }, edit };
}
