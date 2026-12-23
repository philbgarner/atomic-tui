import type { CellPainter } from '../buffer/buffer';
import type { Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import type { UiKeyEvent, UiPointerEvent } from '../input/events';
import type { Theme } from '../theme/theme';
import type { ControlView } from '../ui/control';

/** In rows. */
export interface ScrollMetrics {
  total: number;
  view: number;
  offset: number;
}
export interface ScrollbarStyle {
  trackGlyph: Glyph;
  thumbGlyph: Glyph;
  upGlyph: Glyph;
  downGlyph: Glyph;
  track: Color;
  thumb: Color;
  arrow: Color;
}

export function scrollbarStyle({ glyphs, colors }: Theme): ScrollbarStyle {
  return {
    trackGlyph: glyphs.scrollTrack,
    thumbGlyph: glyphs.scrollThumb,
    upGlyph: glyphs.up,
    downGlyph: glyphs.down,
    track: colors.border,
    thumb: colors.textDim,
    arrow: colors.textDim,
  };
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

export function maxOffset({ total, view }: ScrollMetrics): number {
  return Math.max(0, total - view);
}

/** Where the thumb is on a track. It touches an end only when there is nothing more that way. */
export function thumbOf(total: number, view: number, offset: number, trackRows: number): { start: number; size: number } {
  if (trackRows <= 0) return { start: 0, size: 0 };
  if (total <= view) return { start: 0, size: trackRows };
  const size = Math.max(1, Math.floor((trackRows * view) / total));
  const free = trackRows - size;
  const last = total - view;
  const at = clamp(offset, 0, last);
  let start = Math.round((at / last) * free);
  if (free >= 2) start = clamp(start, at > 0 ? 1 : 0, at < last ? free - 1 : free);
  return { start, size };
}

/** A bar has arrows from 3 rows on. */
const trackOf = (rows: number): { top: number; size: number } =>
  rows >= 3 ? { top: 1, size: rows - 2 } : { top: 0, size: rows };

export function paintScrollbar(
  painter: CellPainter,
  x: number,
  y: number,
  rows: number,
  m: ScrollMetrics,
  style: ScrollbarStyle,
): void {
  if (rows < 1) return;
  const track = trackOf(rows);
  const thumb = thumbOf(m.total, m.view, m.offset, track.size);
  if (track.top > 0) {
    painter.put(x, y, style.upGlyph, { fg: style.arrow });
    painter.put(x, y + rows - 1, style.downGlyph, { fg: style.arrow });
  }
  painter.fill(x, y + track.top, 1, track.size, style.trackGlyph, { fg: style.track });
  painter.fill(x, y + track.top + thumb.start, 1, thumb.size, style.thumbGlyph, { fg: style.thumb });
}

/** How far down the thumb a row of the bar is, or null when it isn't on the thumb. */
export function scrollbarGrab(row: number, rows: number, m: ScrollMetrics): number | null {
  const track = trackOf(rows);
  const { start, size } = thumbOf(m.total, m.view, m.offset, track.size);
  const grab = row - track.top - start;
  return grab >= 0 && grab < size ? grab : null;
}

/** The offset after a press on a row of the bar. */
export function scrollbarTarget(row: number, rows: number, m: ScrollMetrics): number {
  const track = trackOf(rows);
  const { start, size } = thumbOf(m.total, m.view, m.offset, track.size);
  const page = Math.max(1, m.view - 1);
  let step = 0;
  if (row < track.top) step = -1;
  else if (row >= track.top + track.size) step = 1;
  else if (row < track.top + start) step = -page;
  else if (row >= track.top + start + size) step = page;
  return clamp(m.offset + step, 0, maxOffset(m));
}

/** The offset while the thumb, held `grab` rows from its top, is dragged to a row of the bar. */
export function scrollbarDrag(row: number, rows: number, m: ScrollMetrics, grab: number): number {
  const track = trackOf(rows);
  const thumb = thumbOf(m.total, m.view, m.offset, track.size);
  const free = track.size - thumb.size;
  if (free <= 0) return m.offset;
  const start = clamp(row - track.top - grab, 0, free);
  // One row of the track stands for many offsets: keep the one it has until the thumb moves.
  return start === thumb.start ? m.offset : Math.round((start / free) * maxOffset(m));
}

/** The offset after a key, or null for a key that doesn't scroll. */
export function scrollKey(key: string, m: ScrollMetrics): number | null {
  const page = Math.max(1, m.view - 1);
  const targets = new Map([
    ['ArrowUp', m.offset - 1],
    ['ArrowDown', m.offset + 1],
    ['PageUp', m.offset - page],
    ['PageDown', m.offset + page],
    ['Home', 0],
    ['End', maxOffset(m)],
  ]);
  const target = targets.get(key);
  return target === undefined ? null : clamp(target, 0, maxOffset(m));
}

// --- For controls with a bar in their last column; internal ---

/** `scrollTo` returns whether something changed. */
export function barPointer(
  c: ControlView<object, { grab: number | null }>,
  event: UiPointerEvent,
  m: ScrollMetrics,
  scrollTo: (offset: number) => boolean,
): boolean {
  const { type, x, y } = event;
  if (type === 'down') {
    // Not a press on something that lies over the bar.
    if (event.button !== 0 || event.target !== c.node || x !== c.cols - 1 || m.total <= m.view) return false;
    const grab = scrollbarGrab(y, c.rows, m);
    c.setState({ grab });
    if (grab === null) scrollTo(scrollbarTarget(y, c.rows, m));
    return true;
  }
  if (type === 'up' || type === 'cancel') c.setState({ grab: null });
  else if (type === 'move' && c.state.grab !== null) {
    scrollTo(scrollbarDrag(y, c.rows, m, c.state.grab));
    return true;
  }
  return false;
}

export function barKey(event: UiKeyEvent, m: ScrollMetrics, scrollTo: (offset: number) => boolean): boolean {
  if (event.ctrl || event.alt || event.meta || event.shift) return false;
  const offset = scrollKey(event.key, m);
  return offset !== null && scrollTo(offset);
}
