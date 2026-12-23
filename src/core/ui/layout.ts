import type { CellRect } from '../effects/attachments';

/** Cells, a percentage of the parent's inside, all that is left, or as big as the content (the default). */
export type Size = number | `${number}%` | 'fill' | 'fit';
export type Anchor =
  'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export type Align = 'start' | 'center' | 'end' | 'stretch';
export interface Extent {
  cols: number;
  rows: number;
}
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface LayoutProps {
  /** Default `'fit'`. */
  width?: Size;
  height?: Size;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  /** Out of the flow, placed in the parent's inside. `x` and `y` count inwards from the anchored edge. */
  at?: Anchor;
  x?: number;
  y?: number;
  /** Overrides the parent's `align` for this one. */
  alignSelf?: Align;
}
export interface ContentLayout {
  direction: 'row' | 'column' | 'stack';
  gap?: number;
  insets?: Partial<Insets>;
  align?: Align;
  justify?: 'start' | 'center' | 'end';
  /** An axis scrolls when its key is set. `Infinity` means the end. */
  scroll?: { x?: number; y?: number };
  /** Lay the children out but show none of them. */
  hidden?: boolean;
  /** A row that is too wide for its place becomes a column, with a gap of at most 1. */
  stacks?: boolean;
}
/** Where a container's children went. */
export interface ContentBox {
  /** The inside, in grid cells. */
  rect: CellRect;
  size: Extent;
  scroll: { x: number; y: number };
}
/** Where a floating control wants to be, and how big; without a size it keeps its own. */
export interface FloatPlacement {
  x: number;
  y: number;
  cols?: number;
  rows?: number;
}
/** What `layoutTree` works on. */
export interface LayoutBox {
  readonly layoutProps: LayoutProps;
  readonly floating: boolean;
  readonly ownLayer: boolean;
  /** A floating box that is placed after all others, such as a popup, which can be anchored in one of them. */
  readonly late?: boolean;
  /** Who gets its room first in a row or column that is too small for all; default 0, and then in order. */
  readonly claim?: number;
  /** With a negative `claim`: how much of what it wants it gets before those with claim 0. */
  readonly keep?: number;
  readonly boxes: readonly LayoutBox[];
  measureOwn(maxCols: number): Extent | null;
  contentLayout(): ContentLayout | null;
  /** Asked of a floating box, with the size just worked out. Null: the normal place. */
  placeFloat?(size: Extent, screen: Extent): FloatPlacement | null;
  place(rect: CellRect, clip: CellRect, content: ContentBox | null, shown: boolean): void;
}
/** One child of a row or column; a null size takes a share of what is left. */
export interface Track {
  size: number | null;
  min: number;
  max: number;
}

export function intersect(a: CellRect, b: CellRect): CellRect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    cols: Math.max(0, Math.min(a.x + a.cols, b.x + b.cols) - x),
    rows: Math.max(0, Math.min(a.y + a.rows, b.y + b.rows) - y),
  };
}

/** The sizes of the tracks. Open ones share what is left, with the odd cells going to the first. */
export function distribute(tracks: readonly Track[], available: number): number[] {
  const sizes = tracks.map((t) => t.size ?? 0);
  let open = tracks.flatMap((t, i) => (t.size === null ? [i] : []));
  let left = Math.max(0, available - sum(sizes));
  while (open.length > 0) {
    const share = Math.floor(left / open.length);
    const extra = left - share * open.length;
    const want = open.map((_, n) => share + (n < extra ? 1 : 0));
    let bound: 'min' | 'max' = 'min';
    let fixed = open.filter((i, n) => want[n] < tracks[i].min);
    if (fixed.length === 0) {
      bound = 'max';
      fixed = open.filter((i, n) => want[n] > tracks[i].max);
    }
    if (fixed.length === 0) {
      open.forEach((i, n) => {
        sizes[i] = want[n];
      });
      break;
    }
    for (const i of fixed) {
      sizes[i] = tracks[i][bound];
      left = Math.max(0, left - sizes[i]);
    }
    open = open.filter((i) => !fixed.includes(i));
  }
  return sizes;
}

export function anchorPosition(
  at: Anchor,
  inX: number,
  inY: number,
  size: Extent,
  area: Extent,
): { x: number; y: number } {
  const freeX = area.cols - size.cols;
  const freeY = area.rows - size.rows;
  return {
    x: at.endsWith('left') ? inX : at.endsWith('right') ? freeX - inX : Math.floor(freeX / 2) + inX,
    y: at.startsWith('top') ? inY : at.startsWith('bottom') ? freeY - inY : Math.floor(freeY / 2) + inY,
  };
}

type Axis = 'cols' | 'rows';
interface Work {
  content: ContentLayout | null;
  insets: Insets;
  cols: number;
  rows: number;
  /** A row that has become a column. */
  stacked: boolean;
}

const isPlaced = (p: LayoutProps) => p.at !== undefined || p.x !== undefined || p.y !== undefined;
const whole = (n: number) => Math.max(0, Math.floor(n));
const minOf = (p: LayoutProps, axis: Axis) => whole((axis === 'cols' ? p.minWidth : p.minHeight) ?? 0);
const maxOf = (p: LayoutProps, axis: Axis) =>
  Math.max(minOf(p, axis), whole((axis === 'cols' ? p.maxWidth : p.maxHeight) ?? Infinity));
const sizeOf = (p: LayoutProps, axis: Axis): Size => (axis === 'cols' ? p.width : p.height) ?? 'fit';
const clampTo = (p: LayoutProps, axis: Axis, n: number) => Math.min(maxOf(p, axis), Math.max(minOf(p, axis), n));
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const biggest = (list: readonly number[]) => list.reduce((a, b) => Math.max(a, b), 0);

/** Give every visible box its place. All widths are settled before any height. */
export function layoutTree(root: LayoutBox, cols: number, rows: number): void {
  const works = new Map<LayoutBox, Work>();
  const floats: { box: LayoutBox; shown: boolean }[] = [];
  const late: { box: LayoutBox; shown: boolean }[] = [];

  function work(box: LayoutBox): Work {
    let w = works.get(box);
    if (!w) {
      // Without a content of its own, what is put in it lies over it.
      const content = box.contentLayout() ?? (box.boxes.length > 0 ? { direction: 'stack' as const } : null);
      w = { content, insets: { top: 0, right: 0, bottom: 0, left: 0, ...content?.insets }, cols: 0, rows: 0, stacked: false };
      works.set(box, w);
    }
    return w;
  }
  const edges = (w: Work, axis: Axis) =>
    axis === 'cols' ? w.insets.left + w.insets.right : w.insets.top + w.insets.bottom;
  const flowOf = (box: LayoutBox) => box.boxes.filter((b) => !b.floating && !isPlaced(b.layoutProps));
  const gapOf = ({ content, stacked }: Work) => (stacked ? Math.min(1, content?.gap ?? 0) : (content?.gap ?? 0));
  const gapsOf = (w: Work, count: number) => gapOf(w) * Math.max(0, count - 1);
  const directionOf = (w: Work) => (w.stacked ? 'column' : w.content?.direction);
  const mainAxis = (w: Work): Axis | null =>
    directionOf(w) === 'row' ? 'cols' : directionOf(w) === 'column' ? 'rows' : null;
  const scrolls = (w: Work, axis: Axis) =>
    (axis === 'cols' ? w.content?.scroll?.x : w.content?.scroll?.y) !== undefined;

  // The size a box wants. Widths are asked before any width is set; rows only once every width is.
  function fit(box: LayoutBox, axis: Axis, available: number): number {
    const w = work(box);
    if (axis === 'cols') w.stacked = false;
    let size = box.measureOwn(axis === 'cols' ? available : w.cols)?.[axis] ?? 0;
    if (w.content) {
      const flow = flowOf(box);
      const isMain = mainAxis(w) === axis;
      const gaps = isMain ? gapsOf(w, flow.length) : 0;
      let left = scrolls(w, axis) ? Infinity : Math.max(0, available - edges(w, axis) - gaps);
      const wanted = flow.map((child) => {
        const n = natural(child, axis, left);
        if (isMain) left = Math.max(0, left - n);
        return n;
      });
      size = Math.max(size, edges(w, axis) + (isMain ? sum(wanted) + gaps : biggest(wanted)));
    }
    return size;
  }
  function natural(box: LayoutBox, axis: Axis, available: number): number {
    const size = sizeOf(box.layoutProps, axis);
    const n = typeof size === 'number' ? whole(size) : Math.min(available, fit(box, axis, available));
    return clampTo(box.layoutProps, axis, n);
  }
  // `area` is what percentages and fill refer to; `limit` is the most a fit box may take.
  function resolve(box: LayoutBox, axis: Axis, area: number, limit: number, stretch: boolean): number {
    const size = sizeOf(box.layoutProps, axis);
    let n: number;
    if (typeof size === 'number') n = whole(size);
    else if (size === 'fill' || (size === 'fit' && stretch)) n = area;
    else if (size === 'fit') n = Math.min(limit, fit(box, axis, limit));
    else n = whole((area * parseFloat(size)) / 100);
    return clampTo(box.layoutProps, axis, n);
  }
  function assign(box: LayoutBox, axis: Axis, size: number): void {
    const w = work(box);
    w[axis] = size;
    if (!w.content) return;
    const area = Math.max(0, size - edges(w, axis));
    const flow = flowOf(box);
    if (axis === 'cols') {
      w.stacked = false;
      const { direction, stacks } = w.content;
      if (stacks && direction === 'row') {
        w.stacked = sum(flow.map((child) => natural(child, axis, Infinity))) + gapsOf(w, flow.length) > area;
      }
    }
    if (mainAxis(w) === axis) {
      const gaps = gapsOf(w, flow.length);
      let left = scrolls(w, axis) ? Infinity : Math.max(0, area - gaps);
      const trackOf = (child: LayoutBox): Track => {
        const p = child.layoutProps;
        if (sizeOf(p, axis) === 'fill') return { size: null, min: minOf(p, axis), max: maxOf(p, axis) };
        const n = resolve(child, axis, area, left, false);
        left = Math.max(0, left - n);
        return { size: n, min: 0, max: 0 };
      };
      const byClaim = [...flow].sort((a, b) => (b.claim ?? 0) - (a.claim ?? 0));
      const claimed = new Map<LayoutBox, Track>();
      const later = byClaim.filter((child) => (child.claim ?? 0) < 0);
      const open = later.length > 0 ? flow.filter((f) => (f.claim ?? 0) >= 0 && sizeOf(f.layoutProps, axis) === 'fill') : [];
      const least = sum(open.map((f) => minOf(f.layoutProps, axis)));
      let kept: number | null = null;
      for (const child of byClaim) {
        const claim = child.claim ?? 0;
        if (claim <= 0 && kept === null) {
          left = Math.max(0, left - least);
          kept = Math.min(left, sum(later.map((l) => Math.min(l.keep ?? 0, natural(l, axis, left)))));
          left -= kept;
        }
        if (child === later[0] && left !== Infinity) {
          // What fills the rest has taken nothing yet. It goes first with what is in it, but for what these keep.
          const rest = Math.max(0, area - gaps - sum([...claimed.values()].map((track) => track.size ?? 0)));
          const wanted = sum(open.map((f) => natural(f, axis, rest)));
          left = Math.max(0, rest - wanted, Math.min(kept ?? 0, rest - least));
        }
        claimed.set(child, trackOf(child));
      }
      const tracks = flow.map((child) => claimed.get(child)!);
      distribute(tracks, area - gaps).forEach((n, i) => assign(flow[i], axis, n));
    } else {
      const limit = scrolls(w, axis) ? Infinity : area;
      for (const child of flow) {
        const align = child.layoutProps.alignSelf ?? w.content.align ?? 'start';
        assign(child, axis, resolve(child, axis, area, limit, align === 'stretch'));
      }
    }
    for (const child of box.boxes) {
      if (!child.floating && isPlaced(child.layoutProps)) assign(child, axis, resolve(child, axis, area, area, false));
    }
  }

  function put(box: LayoutBox, x: number, y: number, outerClip: CellRect, shown: boolean): void {
    const w = work(box);
    const rect: CellRect = { x, y, cols: w.cols, rows: w.rows };
    const clip = box.ownLayer ? rect : intersect(outerClip, rect);
    if (!w.content) {
      box.place(rect, clip, null, shown);
      return;
    }
    const { justify = 'start', align: groupAlign = 'start' } = w.content;
    const [direction, gap] = [directionOf(w), gapOf(w)];
    const inner: CellRect = {
      x: x + w.insets.left,
      y: y + w.insets.top,
      cols: Math.max(0, w.cols - edges(w, 'cols')),
      rows: Math.max(0, w.rows - edges(w, 'rows')),
    };
    const main = mainAxis(w);
    const flow = flowOf(box);
    const extent = (axis: Axis) => {
      const sizes = flow.map((child) => work(child)[axis]);
      return main === axis ? sum(sizes) + gapsOf(w, flow.length) : biggest(sizes);
    };
    const size: Extent = { cols: extent('cols'), rows: extent('rows') };
    const limit = (want: number | undefined, over: number) => Math.min(Math.max(0, over), whole(want ?? 0));
    const scroll = {
      x: limit(w.content.scroll?.x, size.cols - inner.cols),
      y: limit(w.content.scroll?.y, size.rows - inner.rows),
    };
    box.place(rect, clip, { rect: inner, size, scroll }, shown);

    const childClip = intersect(clip, inner);
    const childShown = shown && !w.content.hidden;
    const free = main ? Math.max(0, inner[main] - size[main]) : 0;
    let along = justify === 'end' ? free : justify === 'center' ? Math.floor(free / 2) : 0;
    for (const child of flow) {
      const c = work(child);
      const align = child.layoutProps.alignSelf ?? groupAlign;
      const across = (axis: Axis) => {
        const spare = Math.max(0, inner[axis] - c[axis]);
        return align === 'end' ? spare : align === 'center' ? Math.floor(spare / 2) : 0;
      };
      const dx = direction === 'row' ? along : across('cols');
      const dy = direction === 'column' ? along : across('rows');
      put(child, inner.x + dx - scroll.x, inner.y + dy - scroll.y, childClip, childShown);
      if (main) along += c[main] + gap;
    }
    for (const child of box.boxes) {
      if (child.floating) (child.late ? late : floats).push({ box: child, shown: childShown });
      else if (isPlaced(child.layoutProps)) {
        const p = child.layoutProps;
        const pos = anchorPosition(p.at ?? 'top-left', Math.floor(p.x ?? 0), Math.floor(p.y ?? 0), work(child), inner);
        put(child, inner.x + pos.x, inner.y + pos.y, childClip, childShown);
      }
    }
  }

  const screen: CellRect = { x: 0, y: 0, cols, rows };
  assign(root, 'cols', cols);
  assign(root, 'rows', rows);
  put(root, 0, 0, screen, true);
  // Floating boxes found inside a floating box join the end of their list while this runs.
  for (let next = floats.shift() ?? late.shift(); next; next = floats.shift() ?? late.shift()) {
    const { box, shown } = next;
    const p = box.layoutProps;
    assign(box, 'cols', resolve(box, 'cols', cols, cols, false));
    assign(box, 'rows', resolve(box, 'rows', rows, rows, false));
    const w = work(box);
    const placed = box.placeFloat?.({ cols: w.cols, rows: w.rows }, { cols, rows }) ?? null;
    if (placed) {
      const wantCols = placed.cols === undefined ? w.cols : whole(placed.cols);
      const wantRows = placed.rows === undefined ? undefined : whole(placed.rows);
      if (wantCols !== w.cols || (wantRows !== undefined && wantRows !== w.rows)) {
        // Lay the whole subtree out again. Widths first: heights of wrapped text depend on them.
        assign(box, 'cols', wantCols);
        assign(box, 'rows', wantRows ?? resolve(box, 'rows', rows, rows, false));
      }
    }
    const at = p.at ?? (isPlaced(p) ? 'top-left' : 'center');
    const pos = placed ?? anchorPosition(at, Math.floor(p.x ?? 0), Math.floor(p.y ?? 0), w, screen);
    const inside = (want: number, free: number) => Math.max(0, Math.min(Math.floor(want), free));
    put(box, inside(pos.x, cols - w.cols), inside(pos.y, rows - w.rows), screen, shown);
  }
}
