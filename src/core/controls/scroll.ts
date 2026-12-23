import type { Color } from '../buffer/color';
import { isInFlow } from '../input/hit';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import { barKey, barPointer, maxOffset, paintScrollbar, scrollbarStyle, type ScrollMetrics, type ScrollbarStyle } from './scrollbar';

export interface ScrollProps {
  /** In rows. The host holds it. */
  offset?: number;
  /** Or the control does, starting here. */
  defaultOffset?: number;
  onChange?(offset: number): void;
  /** Stay at the end while it is there. Ignored when `offset` is given. */
  stickToEnd?: boolean;
  /** Empty rows between the children. */
  gap?: number;
}
export interface ScrollState {
  offset: number;
  /** It is at the end and stays there. */
  stick: boolean;
  /** Where the thumb is held. */
  grab: number | null;
}
export interface ScrollStyle extends ScrollbarStyle {
  /** Of the thumb while focused. */
  focusThumb: Color;
}

type ScrollView = ControlView<ScrollProps, ScrollState, ScrollStyle>;

const sticks = ({ props, state }: ScrollView): boolean => props.stickToEnd === true && state.stick;

/** The sizes are from the last layout, but the offset is the current one: more than one event can come between two frames. */
function metrics(c: ScrollView): ScrollMetrics {
  const size = { total: c.content?.size.rows ?? 0, view: c.content?.rect.rows ?? 0, offset: 0 };
  const wanted = c.props.offset ?? (sticks(c) ? Infinity : c.state.offset);
  return { ...size, offset: Math.min(maxOffset(size), Math.max(0, Math.floor(wanted))) };
}

/** Scroll to a row; `Infinity` is the end, also of what was added just now. Returns whether anything changed. */
export function scrollBoxTo(c: ControlView<ScrollProps, ScrollState, ScrollStyle>, offset: number): boolean {
  if (Number.isNaN(offset)) throw new RangeError('A scroll offset must be a number, not NaN.');
  if (!c.content || offset > maxOffset(metrics(c))) c.ui?.flush();
  if (c.content) return scrollTo(c, offset);
  // Not laid out yet. `settle` limits it once it is.
  if (c.props.offset !== undefined) return false;
  c.setState({ offset: Math.max(0, Math.floor(offset)), stick: c.props.stickToEnd === true && offset === Infinity });
  return true;
}

/** Once drawn: forget an offset past the end, and stick again when the end has come to the view instead of the other way round. */
function settle(c: ScrollView, m: ScrollMetrics): void {
  if (c.props.offset !== undefined || sticks(c)) return;
  const end = maxOffset(m);
  if (c.props.stickToEnd && m.offset >= end) c.setState({ offset: end, stick: true });
  else if (c.state.offset > end) c.setState({ offset: end });
}

function scrollTo(c: ScrollView, offset: number): boolean {
  const m = metrics(c);
  const next = Math.min(maxOffset(m), Math.max(0, Math.floor(offset)));
  const stick = c.props.stickToEnd === true && next >= maxOffset(m);
  const moved = next !== m.offset;
  if (!moved && stick === sticks(c)) return false;
  c.setState({ offset: next, stick });
  if (moved) c.props.onChange?.(next);
  return true;
}

/** A column that scrolls up and down, with a bar in its last column. */
export const scrollBox: ControlDef<ScrollProps, ScrollState, ScrollStyle> = defineControl<ScrollProps, ScrollState, ScrollStyle>({
  name: 'scroll',
  defaults: { height: 'fill' },
  init: ({ defaultOffset = 0, stickToEnd = false }) => ({ offset: defaultOffset, stick: stickToEnd, grab: null }),
  style: (theme) => ({ ...scrollbarStyle(theme), focusThumb: theme.colors.accent }),
  content: (c) => ({
    direction: 'column',
    gap: c.props.gap,
    align: 'stretch',
    insets: { right: 1 },
    scroll: { y: c.props.offset ?? (sticks(c) ? Infinity : c.state.offset) },
  }),
  paint(c, painter) {
    const m = metrics(c);
    settle(c, m);
    if (m.total <= m.view) return;
    const thumb = c.focused ? c.style.focusThumb : c.style.thumb;
    paintScrollbar(painter, c.cols - 1, 0, c.rows, m, { ...c.style, thumb });
  },
  changed(c, previous) {
    const { stickToEnd = false } = c.props;
    if (stickToEnd === (previous.stickToEnd ?? false)) return;
    // Switching it moves nothing.
    const { content } = c;
    if (!content) c.setState({ stick: stickToEnd });
    else {
      const offset = content.scroll.y;
      c.setState({ offset, stick: stickToEnd && offset >= content.size.rows - content.rect.rows });
    }
  },
  focusable(c) {
    const { total, view } = metrics(c);
    return total > view;
  },
  // A window that floats over the content is inside this in the tree, but doesn't scroll with it.
  onWheel: (c, event) =>
    event.rows !== 0 && isInFlow(event.target, c.node) && scrollTo(c, metrics(c).offset + event.rows),
  onPointer: (c, event) => barPointer(c, event, metrics(c), (offset) => scrollTo(c, offset)),
  onKey(c, event) {
    if (!isInFlow(c.ui?.input?.focused ?? null, c.node)) return false;
    // With a control inside focused, the arrows move the focus, and `onReveal` follows it.
    if (!c.focused && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) return false;
    return barKey(event, metrics(c), (offset) => scrollTo(c, offset));
  },
  onReveal(c, area) {
    if (!c.content) return;
    const { offset, view } = metrics(c);
    // `area` is from the last layout; the offset may have changed since.
    const top = c.content.scroll.y + area.y;
    const lowest = Math.min(top, top + area.rows - view);
    if (offset > top) scrollTo(c, top);
    else if (offset < lowest) scrollTo(c, lowest);
  },
});
