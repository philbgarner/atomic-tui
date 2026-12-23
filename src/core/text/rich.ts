import type { Color } from '../buffer/color';

/** A piece of text with its own colours. */
export interface TextSpan {
  readonly text: string;
  readonly fg?: Color;
  readonly bg?: Color;
}
export type RichText = string | readonly (string | TextSpan)[];
/** One line: no line breaks and no empty spans. */
export type TextLine = readonly TextSpan[];

/** Strings become spans, and empty ones are dropped. */
export function toSpans(text: RichText): TextSpan[] {
  const list = typeof text === 'string' ? [text] : text;
  return list.map((item) => (typeof item === 'string' ? { text: item } : item)).filter((span) => span.text !== '');
}

/** All the text, without the colours. */
export function plainText(text: RichText): string {
  return typeof text === 'string' ? text : text.map((item) => (typeof item === 'string' ? item : item.text)).join('');
}

/** Whether two texts are written the same way. */
export function sameRich(a: RichText, b: RichText): boolean {
  if (a === b) return true;
  if (typeof a === 'string' || typeof b === 'string') return false;
  return a.length === b.length && a.every((item, i) => sameItem(item, b[i]));
}

function sameItem(a: string | TextSpan, b: string | TextSpan): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  // `Object.is`, so that a NaN is equal to itself.
  return a.text === b.text && Object.is(a.fg, b.fg) && Object.is(a.bg, b.bg);
}
