export const CELL_WIDTH = 9;
export const CELL_HEIGHT = 16;

/** Same shape as the browser's ImageData, so one can be passed directly. RGBA, straight alpha. */
export interface ImageLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}
/** Rows of text: '#' is lit, '.' or space is empty. */
export type GlyphRows = readonly string[];

export function rowsToImage(rows: GlyphRows): ImageLike {
  if (rows.length === 0 || typeof rows[0] !== 'string' || rows[0].length === 0) {
    throw new Error('Glyph rows are empty.');
  }
  const width = rows[0].length;
  const height = rows.length;
  const data = new Uint8Array(width * height * 4);
  rows.forEach((row, y) => {
    if (typeof row !== 'string' || row.length !== width) {
      throw new Error(`Glyph row ${y + 1} is not ${width} characters long.`);
    }
    for (let x = 0; x < width; x++) {
      const char = row[x];
      if (char !== '#' && char !== '.' && char !== ' ') {
        throw new Error(`Glyph row ${y + 1} has "${char}"; only '#', '.' and space are allowed.`);
      }
      data.set([255, 255, 255, char === '#' ? 255 : 0], (y * width + x) * 4);
    }
  });
  return { width, height, data };
}

export function checkImage(image: ImageLike): void {
  const { width, height, data } = image ?? {};
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`Invalid image size: ${width}x${height}.`);
  }
  if (data?.length !== width * height * 4) {
    throw new Error(`Image data must hold ${width * height * 4} bytes for ${width}x${height}, not ${data?.length}.`);
  }
}

/** A copy with every pixel white and its alpha kept, to be tinted by the foreground. */
export function toWhite(image: ImageLike): ImageLike {
  checkImage(image);
  const data = new Uint8Array(image.data);
  for (let i = 0; i < data.length; i += 4) data.fill(255, i, i + 3);
  return { width: image.width, height: image.height, data };
}

/** Cut an image into 9x16 cells, left to right then down. Pixels past the edges are transparent. */
export function splitCells(image: ImageLike): { cols: number; rows: number; cells: Uint8Array[] } {
  checkImage(image);
  const cols = Math.ceil(image.width / CELL_WIDTH);
  const rows = Math.ceil(image.height / CELL_HEIGHT);
  const cells: Uint8Array[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = new Uint8Array(CELL_WIDTH * CELL_HEIGHT * 4);
      const left = col * CELL_WIDTH;
      const top = row * CELL_HEIGHT;
      const width = Math.min(CELL_WIDTH, image.width - left);
      for (let y = 0; y < Math.min(CELL_HEIGHT, image.height - top); y++) {
        const from = ((top + y) * image.width + left) * 4;
        cell.set(image.data.subarray(from, from + width * 4), y * CELL_WIDTH * 4);
      }
      cells.push(cell);
    }
  }
  return { cols, rows, cells };
}
