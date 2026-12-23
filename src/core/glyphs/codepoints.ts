/** A glyph given by a host: a string (its first character is used) or a glyph id. */
export type Glyph = string | number;

/** A glyph id is a Unicode code point from 1 to 0xFFFF. 0 means "no glyph". */
export const NO_GLYPH = 0;
export const REPLACEMENT_GLYPH = 0xfffd;
export const CUSTOM_GLYPH_FIRST = 0xe000;
export const CUSTOM_GLYPH_LAST = 0xf8ff;

/** One glyph id per code point of the NFC form of `text`. */
export function toGlyphIds(text: string): number[] {
  const ids: number[] = [];
  for (const char of text.normalize('NFC')) {
    const cp = char.codePointAt(0)!;
    if (cp > 0xffff || (cp >= 0xd800 && cp <= 0xdfff)) ids.push(REPLACEMENT_GLYPH);
    else if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) ids.push(0x20);
    else ids.push(cp);
  }
  return ids;
}

export function toGlyphId(glyph: Glyph): number {
  if (typeof glyph === 'number') {
    const valid = Number.isInteger(glyph) && glyph >= 0 && glyph <= 0xffff && !(glyph >= 0xd800 && glyph <= 0xdfff);
    return valid ? glyph : REPLACEMENT_GLYPH;
  }
  if (glyph.length === 1) {
    const code = glyph.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) return code;
  }
  return toGlyphIds(glyph)[0] ?? NO_GLYPH;
}

/** The size in cells of `text` as `text()` would draw it. */
export function measureText(text: string): { cols: number; rows: number } {
  const lines = text.split(/\r\n|\r|\n/);
  let cols = 0;
  for (const line of lines) cols = Math.max(cols, toGlyphIds(line).length);
  return { cols, rows: lines.length };
}
