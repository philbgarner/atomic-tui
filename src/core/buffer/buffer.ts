import { toGlyphId, toGlyphIds, type Glyph } from '../glyphs/codepoints';
import { ARM_ALL, ARM_DOWN, ARM_LEFT, ARM_RIGHT, ARM_UP, borderIds, joinGlyph, type BorderStyle } from './box';
import { toColor, type Color } from './color';

export const CELL_WORDS = 4;
export const GLYPH_MASK = 0xffff;
/** Bit 16 of word 0: the cell belongs to the UI. */
export const SOLID = 0x10000;
/** DOS light grey. */
export const DEFAULT_FG = 0xaaaaaaff;

export interface CellStyle {
  /** Omitted: keep the cell's colour. */
  fg?: Color;
  /** Omitted: keep the cell's colour. */
  bg?: Color;
  /** True: the cell does not belong to the UI. */
  passThrough?: boolean;
}
export interface LineOptions extends CellStyle {
  /** Default `'single'`. */
  border?: BorderStyle;
  /** Join with the line characters already there. */
  join?: boolean;
}
export interface BoxOptions extends LineOptions {
  fill?: Glyph | null;
}
export interface Cell {
  glyph: number;
  fg: number;
  bg: number;
  solid: boolean;
}

export interface CellPainter {
  readonly cols: number;
  readonly rows: number;
  put(x: number, y: number, glyph: Glyph | null, style?: CellStyle): void;
  text(x: number, y: number, text: string, style?: CellStyle): void;
  fill(x: number, y: number, cols: number, rows: number, glyph: Glyph | null, style?: CellStyle): void;
  hline(x: number, y: number, length: number, options?: LineOptions): void;
  vline(x: number, y: number, length: number, options?: LineOptions): void;
  box(x: number, y: number, cols: number, rows: number, options?: BoxOptions): void;
  clear(): void;
  clear(x: number, y: number, cols: number, rows: number): void;
  get(x: number, y: number): Cell | null;
  region(x: number, y: number, cols: number, rows: number, scroll?: { x?: number; y?: number }): CellPainter;
}

export interface TextBuffer extends CellPainter {
  /** For reading only. `resize` replaces the array. */
  readonly cells: Uint32Array;
  readonly version: number;
  /** One per row. For reading only. `resize` replaces the array. */
  readonly rowVersions: Float64Array;
  subscribe(listener: () => void): () => void;
  isSolid(x: number, y: number): boolean;
  resize(cols: number, rows: number): void;
  toText(): string;
}

/** The data behind a buffer, shared with its regions. */
interface Store {
  cols: number;
  rows: number;
  cells: Uint32Array;
  rowVersions: Float64Array;
  version: number;
  /** A cell has changed since the last `commit`. */
  dirty: boolean;
  readonly listeners: Set<() => void>;
}

/** A clip rectangle in buffer coordinates; x1 and y1 are exclusive. */
interface Clip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Who a painter draws for. */
interface Owner {
  /** Goes into word 3 of each cell drawn. */
  readonly id: number;
  /** Draw over cells without changing whom they belong to. */
  readonly passThrough: boolean;
}

/** A style resolved to numbers. A null colour keeps the stored one. */
interface Ink {
  fg: number | null;
  bg: number | null;
  solid: number;
}

function resolveInk(style: CellStyle | undefined): Ink {
  return {
    fg: style?.fg === undefined ? null : toColor(style.fg),
    bg: style?.bg === undefined ? null : toColor(style.bg),
    solid: style?.passThrough ? 0 : SOLID,
  };
}

const resolveGlyph = (glyph: Glyph | null): number | null => (glyph === null ? null : toGlyphId(glyph));

const toSize = (value: number): number => (value >= 1 ? Math.floor(value) : 0);

/** Make one call's changes visible: one version step and one notification. */
function commit(store: Store): void {
  if (!store.dirty) return;
  store.dirty = false;
  store.version += 1;
  for (const listener of [...store.listeners]) listener();
}

class Painter implements CellPainter {
  protected readonly store: Store;
  /** Buffer coordinates of local (0, 0). */
  private readonly originX: number;
  private readonly originY: number;
  private readonly clip: Clip;
  /** The requested size of a region; null for the buffer itself, which follows the store. */
  private readonly size: { cols: number; rows: number } | null;
  private readonly owner: Owner | null;

  constructor(
    store: Store,
    originX: number,
    originY: number,
    clip: Clip,
    size: { cols: number; rows: number } | null,
    owner: Owner | null = null,
  ) {
    this.store = store;
    this.originX = originX;
    this.originY = originY;
    this.clip = clip;
    this.size = size;
    this.owner = owner;
  }

  /** The same painter, drawing for an owner. */
  ownedBy(owner: Owner): Painter {
    return new Painter(this.store, this.originX, this.originY, this.clip, this.size, owner);
  }

  get cols(): number {
    return this.size ? this.size.cols : this.store.cols;
  }

  get rows(): number {
    return this.size ? this.size.rows : this.store.rows;
  }

  put(x: number, y: number, glyph: Glyph | null, style?: CellStyle): void {
    const ink = resolveInk(style);
    const id = resolveGlyph(glyph);
    this.write(this.absX(x), this.absY(y), id, ink);
    commit(this.store);
  }

  text(x: number, y: number, text: string, style?: CellStyle): void {
    const ink = resolveInk(style);
    const lines = text.split(/\r\n|\r|\n/).map(toGlyphIds);
    const left = this.absX(x);
    const top = this.absY(y);
    lines.forEach((ids, row) => ids.forEach((id, col) => this.write(left + col, top + row, id, ink)));
    commit(this.store);
  }

  fill(x: number, y: number, cols: number, rows: number, glyph: Glyph | null, style?: CellStyle): void {
    const ink = resolveInk(style);
    const id = resolveGlyph(glyph);
    this.fillCells(this.absX(x), this.absY(y), Math.floor(cols), Math.floor(rows), id, ink);
    commit(this.store);
  }

  hline(x: number, y: number, length: number, options?: LineOptions): void {
    const ink = resolveInk(options);
    const id = borderIds(options?.border ?? 'single').top;
    this.across(this.absX(x), this.absY(y), Math.floor(length), id, ink, options?.join ?? false);
    commit(this.store);
  }

  vline(x: number, y: number, length: number, options?: LineOptions): void {
    const ink = resolveInk(options);
    const id = borderIds(options?.border ?? 'single').left;
    this.down(this.absX(x), this.absY(y), Math.floor(length), id, ink, options?.join ?? false);
    commit(this.store);
  }

  box(x: number, y: number, cols: number, rows: number, options?: BoxOptions): void {
    const ink = resolveInk(options);
    const border = borderIds(options?.border ?? 'single');
    const fill = options?.fill === undefined ? undefined : resolveGlyph(options.fill);
    const join = options?.join ?? false;
    const left = this.absX(x);
    const top = this.absY(y);
    const width = Math.floor(cols);
    const height = Math.floor(rows);
    if (!(width >= 1 && height >= 1)) return;

    if (height === 1) {
      this.across(left, top, width, border.top, ink, join);
    } else if (width === 1) {
      this.down(left, top, height, border.left, ink, join);
    } else {
      const right = left + width - 1;
      const bottom = top + height - 1;
      const mask = join ? ARM_ALL : 0;
      this.write(left, top, border.topLeft, ink, mask);
      this.write(right, top, border.topRight, ink, mask);
      this.write(left, bottom, border.bottomLeft, ink, mask);
      this.write(right, bottom, border.bottomRight, ink, mask);
      const [colStart, colEnd] = this.span(left + 1, width - 2, 'x');
      for (let col = colStart; col < colEnd; col++) {
        this.write(col, top, border.top, ink, mask);
        this.write(col, bottom, border.bottom, ink, mask);
      }
      const [rowStart, rowEnd] = this.span(top + 1, height - 2, 'y');
      for (let row = rowStart; row < rowEnd; row++) {
        this.write(left, row, border.left, ink, mask);
        this.write(right, row, border.right, ink, mask);
      }
      if (fill !== undefined) this.fillCells(left + 1, top + 1, width - 2, height - 2, fill, ink);
    }
    commit(this.store);
  }

  clear(): void;
  clear(x: number, y: number, cols: number, rows: number): void;
  clear(x?: number, y?: number, cols?: number, rows?: number): void {
    const all = x === undefined;
    const [colStart, colEnd] = all ? this.span(this.clip.x0, Infinity, 'x') : this.span(this.absX(x), Math.floor(cols!), 'x');
    const [rowStart, rowEnd] = all ? this.span(this.clip.y0, Infinity, 'y') : this.span(this.absY(y!), Math.floor(rows!), 'y');
    const store = this.store;
    const cells = store.cells;
    for (let row = rowStart; row < rowEnd; row++) {
      for (let col = colStart; col < colEnd; col++) {
        const i = (row * store.cols + col) * CELL_WORDS;
        if ((cells[i] | cells[i + 1] | cells[i + 2] | cells[i + 3]) === 0) continue;
        cells.fill(0, i, i + CELL_WORDS);
        store.rowVersions[row] = store.version + 1;
        store.dirty = true;
      }
    }
    commit(store);
  }

  get(x: number, y: number): Cell | null {
    const col = this.absX(x);
    const row = this.absY(y);
    if (!this.contains(col, row)) return null;
    const { cells, cols } = this.store;
    const i = (row * cols + col) * CELL_WORDS;
    return {
      glyph: cells[i] & GLYPH_MASK,
      fg: cells[i + 1],
      bg: cells[i + 2],
      solid: (cells[i] & SOLID) !== 0,
    };
  }

  region(x: number, y: number, cols: number, rows: number, scroll?: { x?: number; y?: number }): CellPainter {
    const left = this.absX(x);
    const top = this.absY(y);
    const size = { cols: toSize(cols), rows: toSize(rows) };
    const clip: Clip = {
      x0: Math.max(this.clip.x0, left),
      y0: Math.max(this.clip.y0, top),
      x1: Math.min(this.clip.x1, left + size.cols),
      y1: Math.min(this.clip.y1, top + size.rows),
    };
    const originX = left - Math.floor(scroll?.x ?? 0);
    const originY = top - Math.floor(scroll?.y ?? 0);
    return new Painter(this.store, originX, originY, clip, size, this.owner);
  }

  private absX(x: number): number {
    return this.originX + Math.floor(x);
  }

  private absY(y: number): number {
    return this.originY + Math.floor(y);
  }

  /** Whether a cell in buffer coordinates is inside both the clip and the buffer. False for NaN. */
  private contains(x: number, y: number): boolean {
    const { x0, y0, x1, y1 } = this.clip;
    return x >= x0 && x < x1 && x < this.store.cols && y >= y0 && y < y1 && y < this.store.rows;
  }

  /** The visible part of `[start, start + length)` on one axis, as `[first, end)`. */
  private span(start: number, length: number, axis: 'x' | 'y'): [number, number] {
    const { x0, y0, x1, y1 } = this.clip;
    const [low, high, limit] = axis === 'x' ? [x0, x1, this.store.cols] : [y0, y1, this.store.rows];
    return [Math.max(start, low), Math.min(start + length, high, limit)];
  }

  /** Write one cell, in buffer coordinates. A non-zero `joinMask` joins the glyph with the stored one. */
  private write(x: number, y: number, glyph: number | null, ink: Ink, joinMask = 0): void {
    if (!this.contains(x, y)) return;
    const store = this.store;
    const cells = store.cells;
    const i = (y * store.cols + x) * CELL_WORDS;
    const stored = cells[i] & GLYPH_MASK;
    let id = glyph ?? stored;
    if (joinMask !== 0) id = joinGlyph(stored, id, joinMask);
    const { owner } = this;
    const solid = owner?.passThrough ? cells[i] & SOLID : ink.solid;
    const word = (id | solid) >>> 0;
    const ownerId = owner && !owner.passThrough ? owner.id : cells[i + 3];
    let fg = ink.fg ?? cells[i + 1];
    // Without this, text drawn on an empty buffer with no colour would be invisible.
    if (ink.fg === null && fg === 0 && glyph !== null) fg = DEFAULT_FG;
    const bg = ink.bg ?? cells[i + 2];
    if (cells[i] === word && cells[i + 1] === fg && cells[i + 2] === bg && cells[i + 3] === ownerId) return;
    cells[i] = word;
    cells[i + 1] = fg;
    cells[i + 2] = bg;
    cells[i + 3] = ownerId;
    store.rowVersions[y] = store.version + 1;
    store.dirty = true;
  }

  private fillCells(left: number, top: number, width: number, height: number, glyph: number | null, ink: Ink): void {
    if (!(width >= 1 && height >= 1)) return;
    const [colStart, colEnd] = this.span(left, width, 'x');
    const [rowStart, rowEnd] = this.span(top, height, 'y');
    for (let row = rowStart; row < rowEnd; row++) {
      for (let col = colStart; col < colEnd; col++) this.write(col, row, glyph, ink);
    }
  }

  /** A horizontal line. The masks follow the line's own ends, not where clipping cuts it. */
  private across(left: number, row: number, length: number, id: number, ink: Ink, join: boolean): void {
    if (!(length >= 1)) return;
    const [start, end] = this.span(left, length, 'x');
    for (let col = start; col < end; col++) {
      let mask = ARM_ALL;
      if (length > 1 && col === left) mask = ARM_RIGHT;
      else if (length > 1 && col === left + length - 1) mask = ARM_LEFT;
      this.write(col, row, id, ink, join ? mask : 0);
    }
  }

  private down(col: number, top: number, length: number, id: number, ink: Ink, join: boolean): void {
    if (!(length >= 1)) return;
    const [start, end] = this.span(top, length, 'y');
    for (let row = start; row < end; row++) {
      let mask = ARM_ALL;
      if (length > 1 && row === top) mask = ARM_DOWN;
      else if (length > 1 && row === top + length - 1) mask = ARM_UP;
      this.write(col, row, id, ink, join ? mask : 0);
    }
  }
}

function checkSize(cols: number, rows: number): [number, number] {
  if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 0 || rows < 0) {
    throw new RangeError(`Invalid buffer size: ${cols} x ${rows}`);
  }
  return [Math.floor(cols), Math.floor(rows)];
}

class BufferImpl extends Painter implements TextBuffer {
  constructor(cols: number, rows: number) {
    const [width, height] = checkSize(cols, rows);
    const store: Store = {
      cols: width,
      rows: height,
      cells: new Uint32Array(width * height * CELL_WORDS),
      rowVersions: new Float64Array(height).fill(1),
      version: 1,
      dirty: false,
      listeners: new Set(),
    };
    super(store, 0, 0, { x0: 0, y0: 0, x1: Infinity, y1: Infinity }, null);
  }

  get cells(): Uint32Array {
    return this.store.cells;
  }

  get version(): number {
    return this.store.version;
  }

  get rowVersions(): Float64Array {
    return this.store.rowVersions;
  }

  subscribe(listener: () => void): () => void {
    // A wrapper, so that subscribing the same function twice gives two independent subscriptions.
    const entry = (): void => listener();
    this.store.listeners.add(entry);
    return () => {
      this.store.listeners.delete(entry);
    };
  }

  isSolid(x: number, y: number): boolean {
    return this.get(x, y)?.solid ?? false;
  }

  resize(cols: number, rows: number): void {
    const [width, height] = checkSize(cols, rows);
    const store = this.store;
    if (width === store.cols && height === store.rows) return;
    const cells = new Uint32Array(width * height * CELL_WORDS);
    const copied = Math.min(width, store.cols) * CELL_WORDS;
    for (let row = 0; row < Math.min(height, store.rows); row++) {
      const from = row * store.cols * CELL_WORDS;
      cells.set(store.cells.subarray(from, from + copied), row * width * CELL_WORDS);
    }
    store.cols = width;
    store.rows = height;
    store.cells = cells;
    store.rowVersions = new Float64Array(height).fill(store.version + 1);
    store.dirty = true;
    commit(store);
  }

  toText(): string {
    const { cols, rows, cells } = this.store;
    const lines: string[] = [];
    for (let row = 0; row < rows; row++) {
      let line = '';
      for (let col = 0; col < cols; col++) {
        const id = cells[(row * cols + col) * CELL_WORDS] & GLYPH_MASK;
        line += id === 0 ? ' ' : String.fromCharCode(id);
      }
      lines.push(line);
    }
    return lines.join('\n');
  }
}

/** Internal, for the control tree: a painter for the whole buffer that marks what it draws with `id` (1 or more). */
export function ownedPainter(buffer: TextBuffer, id: number, passThrough: boolean): CellPainter {
  return (buffer as BufferImpl).ownedBy({ id, passThrough });
}

/** Internal: the id that the last owned painter left in a cell, or 0. */
export function ownerAt(buffer: TextBuffer, x: number, y: number): number {
  const [col, row] = [Math.floor(x), Math.floor(y)];
  if (!(col >= 0 && row >= 0 && col < buffer.cols && row < buffer.rows)) return 0;
  return buffer.cells[(row * buffer.cols + col) * CELL_WORDS + 3];
}

export function createBuffer(cols: number, rows: number): TextBuffer {
  return new BufferImpl(cols, rows);
}
