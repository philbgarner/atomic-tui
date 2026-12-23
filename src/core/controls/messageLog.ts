import type { Animation } from '../animation/animator';
import { mixColor } from '../animation/values';
import { TRANSPARENT, visibleColor, type Color } from '../buffer/color';
import type { LogEntry, MessageLog } from '../text/log';
import type { TextLine } from '../text/rich';
import { paintLine, wrapText } from '../text/wrap';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import { barKey, barPointer, maxOffset, paintScrollbar, scrollbarStyle, type ScrollMetrics, type ScrollbarStyle } from './scrollbar';

/** How long a new message takes to reach its normal colour, in ms. */
export const LOG_FADE_MS = 500;

export interface MessageLogProps {
  /** Made with `createLog`. */
  log: MessageLog;
}
export interface MessageLogStyle extends ScrollbarStyle {
  text: Color;
  /** Of a new message. */
  fresh: Color;
  background: Color;
  /** Of the thumb while focused. */
  focusThumb: Color;
}

/** A line of an entry. */
export interface LogAnchor {
  id: number;
  line: number;
}
interface LogRow extends LogAnchor {
  readonly spans: TextLine;
}

/** What goes on outside the state. One object for the node's whole life. */
interface Live {
  /** Entries up to this one are not new. */
  lastId: number;
  /** How far the colour of each new entry has come, 0 to 1. */
  readonly fades: Map<number, number>;
  readonly running: Set<Animation>;
  unsubscribe: () => void;
  readonly wrapped: WeakMap<LogEntry, { width: number; lines: readonly TextLine[] }>;
  /** The last answer of `rowsOf`. */
  rows: { entries: readonly LogEntry[]; width: number; list: readonly LogRow[] } | null;
}
export interface MessageLogState {
  /** The row shown at the top, or null while following the newest. */
  anchor: LogAnchor | null;
  /** Where the thumb is held. */
  grab: number | null;
  readonly live: Live;
}

type LogView = ControlView<MessageLogProps, MessageLogState, MessageLogStyle>;

/** The index of the row to show at the top. */
export function logTop(rows: readonly LogAnchor[], anchor: LogAnchor | null, view: number): number {
  const end = Math.max(0, rows.length - view);
  if (!anchor) return end;
  const first = rows.findIndex(({ id }) => id === anchor.id);
  if (first < 0) return 0;
  // A line past the last of its entry, after a rewrap, means the last.
  let index = first;
  while (index < first + anchor.line && rows[index + 1]?.id === anchor.id) index++;
  return Math.min(end, index);
}

function rowsOf(c: LogView): readonly LogRow[] {
  const { live } = c.state;
  const { entries } = c.props.log;
  const width = Math.max(1, c.cols - 1);
  if (live.rows?.entries === entries && live.rows.width === width) return live.rows.list;
  const list = entries.flatMap((entry) => {
    let wrapped = live.wrapped.get(entry);
    if (wrapped?.width !== width) {
      wrapped = { width, lines: wrapText(entry.text, width) };
      live.wrapped.set(entry, wrapped);
    }
    return wrapped.lines.map((spans, line): LogRow => ({ id: entry.id, line, spans }));
  });
  live.rows = { entries, width, list };
  return list;
}

function metrics(c: LogView): ScrollMetrics {
  const rows = rowsOf(c);
  return { total: rows.length, view: c.rows, offset: logTop(rows, c.state.anchor, c.rows) };
}

function scrollTo(c: LogView, offset: number): boolean {
  const m = metrics(c);
  const end = maxOffset(m);
  const next = Math.min(end, Math.max(0, offset));
  const following = next >= end;
  if (next === m.offset && following === (c.state.anchor === null)) return false;
  const { id, line } = rowsOf(c)[next] ?? { id: 0, line: 0 };
  c.setState({ anchor: following ? null : { id, line } });
  return true;
}

const newestId = (log: MessageLog): number => log.entries.at(-1)?.id ?? 0;

/** New entries start bright. */
function flash(c: LogView, ids: readonly number[]): void {
  if (!c.ui || !c.theme.animations) return;
  const { fades, running } = c.state.live;
  let animation: Animation | null = null;
  const show = (progress: number): void => {
    for (const id of ids) fades.set(id, progress);
    c.repaint();
  };
  const end = (): void => {
    for (const id of ids) fades.delete(id);
    if (animation) running.delete(animation);
    c.repaint();
  };
  animation = c.ui.animator.play({ duration: LOG_FADE_MS, onUpdate: show, onEnd: end });
  // With reduced motion it has already ended.
  if (!animation.done) running.add(animation);
}

function listen(c: LogView): void {
  const { live } = c.state;
  const { log } = c.props;
  live.lastId = newestId(log);
  live.unsubscribe = log.subscribe(() => {
    const ids = log.entries.map(({ id }) => id).filter((id) => id > live.lastId);
    live.lastId = Math.max(live.lastId, newestId(log));
    // After a clear it follows again: what it was held at is gone.
    if (log.entries.length === 0) c.setState({ anchor: null });
    if (ids.length > 0) flash(c, ids);
    c.repaint();
  });
}

function stopListening(live: Live): void {
  live.unsubscribe();
  live.unsubscribe = () => {};
  for (const animation of [...live.running]) animation.cancel();
}

/** The messages of a log, newest at the bottom. It follows them until the user scrolls up. */
export const messageLog: ControlDef<MessageLogProps, MessageLogState, MessageLogStyle> = defineControl<
  MessageLogProps,
  MessageLogState,
  MessageLogStyle
>({
  name: 'log',
  defaults: { width: 'fill', height: 'fill' },
  init: ({ log }) => ({
    anchor: null,
    grab: null,
    live: {
      lastId: newestId(log), fades: new Map(), running: new Set(), unsubscribe: () => {}, wrapped: new WeakMap(), rows: null,
    },
  }),
  style: (theme) => ({
    ...scrollbarStyle(theme),
    text: theme.colors.text,
    fresh: theme.colors.textStrong,
    background: TRANSPARENT,
    focusThumb: theme.colors.accent,
  }),
  // Only for a parent that fits its content.
  measure: (_c, maxCols) => ({ cols: Math.min(maxCols, 30), rows: 5 }),
  paint(c, painter) {
    const { style } = c;
    const { fades } = c.state.live;
    const m = metrics(c);
    // The newest row has come into view by itself, in a bigger window for example: follow it again.
    if (c.state.anchor && m.offset >= maxOffset(m)) c.setState({ anchor: null });
    const bg = visibleColor(style.background);
    if (bg !== undefined) painter.fill(0, 0, c.cols, c.rows, ' ', { bg });
    for (const [i, { id, spans }] of rowsOf(c).slice(m.offset, m.offset + m.view).entries()) {
      const progress = fades.get(id);
      const line = progress === undefined
        ? spans
        : spans.map((span) => ({
            ...span,
            fg: mixColor(span.fg === undefined ? style.fresh : mixColor(span.fg, '#ffffff', 0.6), span.fg ?? style.text, progress),
          }));
      paintLine(painter, 0, i, line, { fg: style.text });
    }
    if (m.total <= m.view) return;
    paintScrollbar(painter, c.cols - 1, 0, c.rows, m, { ...style, thumb: c.focused ? style.focusThumb : style.thumb });
  },
  mounted(c) {
    const { live } = c.state;
    listen(c);
    return () => stopListening(live);
  },
  changed(c, previous) {
    if (c.props.log === previous.log) return;
    stopListening(c.state.live);
    c.setState({ anchor: null });
    listen(c);
  },
  focusable(c) {
    const { total, view } = metrics(c);
    return total > view;
  },
  onWheel: (c, event) => event.rows !== 0 && scrollTo(c, metrics(c).offset + event.rows),
  onPointer: (c, event) => barPointer(c, event, metrics(c), (offset) => scrollTo(c, offset)),
  onKey: (c, event) => barKey(event, metrics(c), (offset) => scrollTo(c, offset)),
});
