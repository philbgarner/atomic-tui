import { toGlyphId, type Glyph } from '../glyphs/codepoints';

export interface BorderChars {
  topLeft: Glyph; top: Glyph; topRight: Glyph;
  left: Glyph; right: Glyph;
  bottomLeft: Glyph; bottom: Glyph; bottomRight: Glyph;
}
export type BorderStyle = 'single' | 'double' | 'double-horizontal' | 'double-vertical' | 'solid' | BorderChars;
export type BorderIds = { [K in keyof BorderChars]: number };

// The four arms of a line character, two bits each: 0 none, 1 single, 2 double.
export const ARM_UP = 0x03;
export const ARM_RIGHT = 0x0c;
export const ARM_DOWN = 0x30;
export const ARM_LEFT = 0xc0;
export const ARM_ALL = 0xff;

const KEYS = ['topLeft', 'top', 'topRight', 'left', 'right', 'bottomLeft', 'bottom', 'bottomRight'] as const;

function mapChars(chars: (key: keyof BorderChars, index: number) => Glyph): BorderIds {
  return Object.fromEntries(KEYS.map((key, i) => [key, toGlyphId(chars(key, i))])) as BorderIds;
}

// In the order of KEYS.
const NAMED = new Map<string, BorderIds>(
  (
    [
      ['single', '┌─┐││└─┘'],
      ['double', '╔═╗║║╚═╝'],
      ['double-horizontal', '╒═╕││╘═╛'],
      ['double-vertical', '╓─╖║║╙─╜'],
      ['solid', '████████'],
    ] as const
  ).map(([name, chars]) => [name, mapChars((_key, i) => chars[i])]),
);

export function borderIds(style: BorderStyle): BorderIds {
  if (typeof style === 'string') {
    const ids = NAMED.get(style);
    if (!ids) throw new Error(`Unknown border style: "${style}"`);
    return ids;
  }
  return mapChars((key) => {
    const glyph = style[key];
    if (typeof glyph !== 'string' && typeof glyph !== 'number') throw new Error(`The border has no "${key}" character.`);
    return glyph;
  });
}

// Each line character in the font with its arm weights, written `up right down left`.
const LINES = `
  ─0101 │1010 ┌0110 ┐0011 └1100 ┘1001 ├1110 ┤1011 ┬0111 ┴1101 ┼1111
  ═0202 ║2020
  ╒0210 ╓0120 ╔0220 ╕0012 ╖0021 ╗0022
  ╘1200 ╙2100 ╚2200 ╛1002 ╜2001 ╝2002
  ╞1210 ╟2120 ╠2220 ╡1012 ╢2021 ╣2022
  ╤0212 ╥0121 ╦0222 ╧1202 ╨2101 ╩2202
  ╪1212 ╫2121 ╬2222
`;

const armsById = new Map<number, number>();
const idByArms = new Map<number, number>();
for (const entry of LINES.trim().split(/\s+/)) {
  const id = entry.charCodeAt(0);
  const [up, right, down, left] = [...entry.slice(1)].map(Number);
  const arms = up | (right << 2) | (down << 4) | (left << 6);
  armsById.set(id, arms);
  idByArms.set(arms, id);
}

/** The arms of a line character, or 0 for any other glyph. */
export function armsOf(id: number): number {
  return armsById.get(id) ?? 0;
}

/** The line character that shows both `existing` and the arms of `incoming` selected by `armMask`. */
export function joinGlyph(existing: number, incoming: number, armMask = ARM_ALL): number {
  const a = armsOf(existing);
  let b = armsOf(incoming);
  if (a === 0 || b === 0) return incoming;
  b &= armMask;
  const arm = (shift: number): number => (b >> shift) & 3 || (a >> shift) & 3;
  let up = arm(0);
  let right = arm(2);
  let down = arm(4);
  let left = arm(6);
  // No character mixes weights along one axis, so the heavier line wins.
  if (up && down && up !== down) up = down = 2;
  if (left && right && left !== right) left = right = 2;
  return idByArms.get(up | (right << 2) | (down << 4) | (left << 6)) ?? incoming;
}
