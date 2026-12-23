import type { CellPainter } from '../buffer/buffer';
import type { Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';

export interface BarColors {
  fill: Color;
  /** What was just lost. */
  trail: Color;
  /** The empty part. */
  track: Color;
}

/** The part of `max`, from 0 to 1. */
export function fraction(value: number, max: number): number {
  if (Number.isNaN(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/** How many half cells to fill. Never none while something is left, nor all while something is missing. */
export function barHalves(part: number, length: number): number {
  if (length <= 0) return 0;
  const all = 2 * length;
  const halves = Math.round(part * all);
  if (part > 0 && halves === 0) return 1;
  return part < 1 && halves === all ? all - 1 : halves;
}

/** Paint a bar without its text. `fill` and `trail` are in half cells. */
export function paintBarCells(
  painter: CellPainter,
  o: {
    x: number;
    y: number;
    length: number;
    thickness: number;
    direction: 'right' | 'up';
    fill: number;
    trail: number;
    colors: BarColors;
    halfAcross: Glyph;
    halfUp: Glyph;
  },
): void {
  const { x, y, length, thickness, colors } = o;
  const across = o.direction === 'right';
  const colorOf = (half: number): Color => (half < o.fill ? colors.fill : half < o.trail ? colors.trail : colors.track);
  for (let i = 0; i < length; i++) {
    const first = colorOf(2 * i);
    const second = colorOf(2 * i + 1);
    const glyph = first === second ? ' ' : across ? o.halfAcross : o.halfUp;
    const style = first === second ? { bg: first } : { fg: first, bg: second };
    if (across) painter.fill(x + i, y, 1, thickness, glyph, style);
    else painter.fill(x, y + length - 1 - i, thickness, 1, glyph, style);
  }
}
