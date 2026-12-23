/** A hex string, or a packed `0xRRGGBBAA` number with straight alpha. */
export type Color = string | number;
export const TRANSPARENT = 0;

const clampByte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

export function rgba(r: number, g: number, b: number, a = 1): number {
  return ((clampByte(r) << 24) | (clampByte(g) << 16) | (clampByte(b) << 8) | clampByte(a * 255)) >>> 0;
}

export function rgb(r: number, g: number, b: number): number {
  return rgba(r, g, b, 1);
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function parseColor(text: string): number {
  if (text.toLowerCase() === 'transparent') return TRANSPARENT;
  if (!HEX.test(text)) throw new Error(`Invalid colour: "${text}"`);
  let hex = text.slice(1);
  if (hex.length <= 4) hex = hex.replace(/./g, '$&$&');
  if (hex.length === 6) hex += 'ff';
  return parseInt(hex, 16) >>> 0;
}

const CACHE_LIMIT = 1024;
const cache = new Map<string, number>();

export function toColor(color: Color): number {
  if (typeof color === 'number') return color >>> 0;
  let packed = cache.get(color);
  if (packed === undefined) {
    packed = parseColor(color);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(color, packed);
  }
  return packed;
}

/** The colour, or undefined for one that can't be seen: painting that would erase the background behind. */
export function visibleColor(color: Color): Color | undefined {
  return (toColor(color) & 0xff) === 0 ? undefined : color;
}

export function withAlpha(color: Color, a: number): number {
  return ((toColor(color) & 0xffffff00) | clampByte(a * 255)) >>> 0;
}

export function unpackColor(color: Color): { r: number; g: number; b: number; a: number } {
  const packed = toColor(color);
  return {
    r: packed >>> 24,
    g: (packed >>> 16) & 0xff,
    b: (packed >>> 8) & 0xff,
    a: (packed & 0xff) / 255,
  };
}
