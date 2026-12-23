import { CUSTOM_GLYPH_FIRST, CUSTOM_GLYPH_LAST, REPLACEMENT_GLYPH } from './codepoints';

/** Characters the font lacks, and the one that stands in for each. */
export const LOOKALIKES: readonly (readonly [target: string, sources: string])[] = [
  ['─', '━┄┅┈┉╌╍╴╶╸╺╼╾'], ['│', '┃┆┇┊┋╎╏╵╷╹╻╽╿▏▕'],
  ['┌', '┍┎┏╭'], ['┐', '┑┒┓╮'], ['└', '┕┖┗╰'], ['┘', '┙┚┛╯'],
  ['├', '┝┞┟┠┡┢┣'], ['┤', '┥┦┧┨┩┪┫'], ['┬', '┭┮┯┰┱┲┳'], ['┴', '┵┶┷┸┹┺┻'],
  ['┼', '┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋'], ['/', '╱'], ['\\', '╲'], ['X', '╳☒'],
  ['▁', '▂'], ['▄', '▃▅▖▗'], ['█', '▆▇▉▊▙▛▜▟'], ['▌', '▋▍▎'], ['▀', '▔▘▝'], ['▒', '▚▞'],
  ['*', '★☆✦✧✶✱'], ['✓', '✔'], ['x', '✕✗✖✘'], ['□', '☐'], ['■', '☑◼'], ['♥', '❤♡'],
  ['◊', '◆◇'], ['►', '▶▸▷'], ['◄', '◀◂◁'], ['▲', '▴△'], ['▼', '▾▽'], ['●', '⚫⬤'], ['○', '⚪◯'],
  ['→', '⇒➜➔'], ['←', '⇐'], ['↑', '⇑'], ['↓', '⇓'], ['♫', '♬'], ['♪', '♩'], ['☼', '☀⚙'],
  ['…', '⋯'], ['-', '\u2011'],
  [' ', '\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u202F\u3000'],
];

const TARGETS = new Map<number, number>(
  LOOKALIKES.flatMap(([target, sources]) =>
    [...sources].map((source): [number, number] => [source.charCodeAt(0), target.charCodeAt(0)]),
  ),
);

// `keepCode` in scripts/bake-font-lib.mjs drops the same ones; a test compares them.
const BLANK_RANGES: readonly (readonly [first: number, last: number])[] = [
  [0x00, 0x1f], [0x7f, 0x9f], // control codes
  [0x0300, 0x036f], [0x20d0, 0x20ff], [0xfe20, 0xfe2f], // combining marks
  [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0xfeff, 0xfeff], // zero widths, direction marks
  [0xfe00, 0xfe0f], // variation selectors
];

/** Whether the id draws as nothing: control codes, combining marks, zero widths and variation selectors. */
export function isBlankId(id: number): boolean {
  return BLANK_RANGES.some(([first, last]) => id >= first && id <= last);
}

// Id to the letter under its accents, 0 for none. Built on first use.
let baseLetters: Uint16Array | null = null;

function baseLetter(id: number): number {
  if (!baseLetters) {
    baseLetters = new Uint16Array(65536);
    for (let code = 0; code < 65536; code++) {
      if ((code >= 0xd800 && code <= 0xdfff) || (code >= CUSTOM_GLYPH_FIRST && code <= CUSTOM_GLYPH_LAST)) continue;
      const parts = String.fromCharCode(code).normalize('NFD');
      // A slash through a symbol negates it, so `≰` must not show as `≤`.
      if (parts.includes('\u0338')) continue;
      const base = parts.charCodeAt(0);
      if (base !== code) baseLetters[code] = base;
    }
  }
  return baseLetters[id] ?? 0;
}

/** The id to draw for one that the glyph set lacks, or 0 if there is nothing to show. */
export function fallbackId(id: number, has: (id: number) => boolean): number {
  const lookalike = TARGETS.get(id);
  if (lookalike !== undefined && has(lookalike)) return lookalike;
  const base = baseLetter(id);
  if (base !== 0 && has(base)) return base;
  if (has(REPLACEMENT_GLYPH)) return REPLACEMENT_GLYPH;
  return has(0x3f) ? 0x3f : 0;
}
