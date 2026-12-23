import { TRANSPARENT, rgba, toColor, unpackColor, type Color } from '../buffer/color';

/** Typewriter speed, in characters a second. */
export const TYPE_SPEED = 30;

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Mixed with premultiplied alpha, so a fade from transparent doesn't pass through black. */
export function mixColor(a: Color, b: Color, t: number): number {
  if (t <= 0) return toColor(a);
  if (t >= 1) return toColor(b);
  const from = unpackColor(a);
  const to = unpackColor(b);
  const alpha = lerp(from.a, to.a, t);
  if (alpha === 0) return TRANSPARENT;
  const channel = (x: number, y: number): number => lerp(x * from.a, y * to.a, t) / alpha;
  return rgba(channel(from.r, to.r), channel(from.g, to.g), channel(from.b, to.b), alpha);
}

/** The frame of a sequence to show at `progress` (0-1). */
export function frameAt<T>(frames: readonly T[], progress: number): T {
  if (frames.length === 0) throw new RangeError('frameAt() needs at least one frame.');
  const index = Math.floor(progress * frames.length);
  return frames[Math.min(frames.length - 1, Math.max(0, index))];
}

const isLineBreak = (char: string): boolean => char === '\r' || char === '\n';

/** The first `count` characters of `text`; line breaks are kept but not counted. */
export function revealText(text: string, count: number): string {
  const limit = Math.floor(count);
  let shown = '';
  let copied = 0;
  if (!(limit > 0)) return shown;
  // One code point is one cell.
  for (const char of text.normalize('NFC')) {
    shown += char;
    if (!isLineBreak(char) && ++copied >= limit) break;
  }
  return shown;
}

/** How long typing `text` takes, in milliseconds. */
export function typeDuration(text: string, charsPerSecond: number = TYPE_SPEED): number {
  if (!Number.isFinite(charsPerSecond) || charsPerSecond <= 0) {
    throw new RangeError(`charsPerSecond must be a number above 0, not ${charsPerSecond}.`);
  }
  let count = 0;
  for (const char of text.normalize('NFC')) if (!isLineBreak(char)) count++;
  return (count / charsPerSecond) * 1000;
}
