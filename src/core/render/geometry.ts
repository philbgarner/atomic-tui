import { CELL_HEIGHT, CELL_WIDTH } from '../glyphs/shapes';

/** Font size as a multiple of the font's own size, in CSS pixels. */
export const DEFAULT_SCALE = 2;

export interface GridMetrics {
  /** Size of the screen in cells. */
  cols: number;
  rows: number;
  /** Device pixels per font pixel, a whole number. */
  scale: number;
  /** Device pixels from the canvas's top left to the grid. */
  left: number;
  top: number;
}
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LayerBox {
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  cols: number;
  rows: number;
}

/** Device pixels per font pixel. */
export function deviceScale(scale: number, dpr: number): number {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`The text scale must be a number above 0, not ${scale}.`);
  }
  return Math.max(1, Math.round(scale * dpr));
}

/** The largest grid that fits, centred. `scale` is the device scale. */
export function computeGrid(deviceWidth: number, deviceHeight: number, scale: number): GridMetrics {
  const cellWidth = CELL_WIDTH * scale;
  const cellHeight = CELL_HEIGHT * scale;
  const cols = Math.max(1, Math.floor(deviceWidth / cellWidth));
  const rows = Math.max(1, Math.floor(deviceHeight / cellHeight));
  return {
    cols,
    rows,
    scale,
    left: Math.max(0, Math.floor((deviceWidth - cols * cellWidth) / 2)),
    top: Math.max(0, Math.floor((deviceHeight - rows * cellHeight) / 2)),
  };
}

export function sameGrid(a: GridMetrics, b: GridMetrics): boolean {
  return a.cols === b.cols && a.rows === b.rows && a.scale === b.scale && a.left === b.left && a.top === b.top;
}

/** The device pixels covered by a CSS length, with both of its edges snapped as browsers do. */
export function snappedSize(start: number, length: number, dpr: number): number {
  return Math.max(0, Math.round((start + length) * dpr) - Math.round(start * dpr));
}

/** Where a layer goes on the canvas, in whole device pixels, so gliding text stays sharp. */
export function layerRect(box: LayerBox, grid: GridMetrics): PixelRect {
  return {
    x: grid.left + Math.round((box.x * CELL_WIDTH + box.offsetX) * grid.scale),
    y: grid.top + Math.round((box.y * CELL_HEIGHT + box.offsetY) * grid.scale),
    width: box.cols * CELL_WIDTH * grid.scale,
    height: box.rows * CELL_HEIGHT * grid.scale,
  };
}

/** The whole grid, without the leftover strip around it. */
export function gridRect(grid: GridMetrics): PixelRect {
  return {
    x: grid.left,
    y: grid.top,
    width: grid.cols * CELL_WIDTH * grid.scale,
    height: grid.rows * CELL_HEIGHT * grid.scale,
  };
}

/** The rectangle grown by `by` on every side. */
export function padRect(rect: PixelRect, by: number): PixelRect {
  return { x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by };
}

/** Whether they share at least one pixel. */
export function overlaps(a: PixelRect, b: PixelRect): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
    Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y)
  );
}

/** The cell under a point given in client (CSS) pixels, or null outside the grid. `canvas` is its client rectangle. */
export function clientToCell(
  clientX: number,
  clientY: number,
  canvas: PixelRect,
  deviceWidth: number,
  deviceHeight: number,
  grid: GridMetrics,
): { x: number; y: number } | null {
  if (canvas.width === 0 || canvas.height === 0 || deviceWidth === 0 || deviceHeight === 0) return null;
  const deviceX = ((clientX - canvas.x) * deviceWidth) / canvas.width;
  const deviceY = ((clientY - canvas.y) * deviceHeight) / canvas.height;
  const x = Math.floor((deviceX - grid.left) / (CELL_WIDTH * grid.scale));
  const y = Math.floor((deviceY - grid.top) / (CELL_HEIGHT * grid.scale));
  return x >= 0 && x < grid.cols && y >= 0 && y < grid.rows ? { x, y } : null;
}

/** A cell's rectangle in client (CSS) pixels. Cells outside the grid are allowed. */
export function cellToClient(
  x: number,
  y: number,
  canvas: PixelRect,
  deviceWidth: number,
  deviceHeight: number,
  grid: GridMetrics,
): PixelRect {
  if (deviceWidth === 0 || deviceHeight === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const cssPerDeviceX = canvas.width / deviceWidth;
  const cssPerDeviceY = canvas.height / deviceHeight;
  return {
    x: canvas.x + (grid.left + x * CELL_WIDTH * grid.scale) * cssPerDeviceX,
    y: canvas.y + (grid.top + y * CELL_HEIGHT * grid.scale) * cssPerDeviceY,
    width: CELL_WIDTH * grid.scale * cssPerDeviceX,
    height: CELL_HEIGHT * grid.scale * cssPerDeviceY,
  };
}
