// Reads a 9x16 bitmap font from an .otb file and writes it as a TypeScript module. Every number in the file is
// big-endian.

const CELL_WIDTH = 9;
const CELL_HEIGHT = 16;
const BYTES_PER_GLYPH = (CELL_WIDTH * CELL_HEIGHT) / 8;

/** Code point to glyph index, from the Windows Unicode (3, 1) subtable. */
function readCmap(view, cmap) {
  const count = view.getUint16(cmap + 2);
  let table = 0;
  for (let i = 0; i < count; i++) {
    const record = cmap + 4 + i * 8;
    if (view.getUint16(record) === 3 && view.getUint16(record + 2) === 1) table = cmap + view.getUint32(record + 4);
  }
  if (!table) throw new Error('The font has no Unicode cmap subtable (platform 3, encoding 1).');
  const format = view.getUint16(table);
  if (format !== 4) throw new Error(`Unsupported cmap format ${format}; only format 4 is read.`);

  const segments = view.getUint16(table + 6) / 2;
  const ends = table + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  const map = new Map();
  for (let s = 0; s < segments; s++) {
    const start = view.getUint16(starts + s * 2);
    const end = view.getUint16(ends + s * 2);
    const delta = view.getUint16(deltas + s * 2);
    const rangeOffset = view.getUint16(rangeOffsets + s * 2);
    for (let code = start; code <= end && code < 0xffff; code++) {
      let glyph = code;
      if (rangeOffset) glyph = view.getUint16(rangeOffsets + s * 2 + rangeOffset + (code - start) * 2);
      if (!rangeOffset || glyph) glyph = (glyph + delta) & 0xffff;
      if (glyph) map.set(code, glyph);
    }
  }
  return map;
}

const readMetrics = (view, at) => ({
  height: view.getUint8(at),
  width: view.getUint8(at + 1),
  left: view.getInt8(at + 2),
  top: view.getInt8(at + 3),
  advance: view.getUint8(at + 4),
});

/** Where each glyph of the first strike is, as glyph index to `{ data, metrics, format }`. */
function readStrike(view, eblc, ebdt) {
  const record = eblc + 8;
  const array = eblc + view.getUint32(record);
  const count = view.getUint32(record + 8);
  const ascent = view.getInt8(record + 16);
  const bitmaps = new Map();
  for (let i = 0; i < count; i++) {
    const entry = array + i * 8;
    const first = view.getUint16(entry);
    const last = view.getUint16(entry + 2);
    const header = array + view.getUint32(entry + 4);
    const indexFormat = view.getUint16(header);
    const imageFormat = view.getUint16(header + 2);
    const start = ebdt + view.getUint32(header + 4);
    if (![1, 2, 5, 6, 7].includes(imageFormat)) throw new Error(`Unsupported EBDT image format ${imageFormat}.`);
    if (![1, 2, 3].includes(indexFormat)) throw new Error(`Unsupported EBLC index format ${indexFormat}.`);
    if (imageFormat === 5 && indexFormat !== 2) throw new Error('Image format 5 needs index format 2.');
    for (let glyph = first; glyph <= last; glyph++) {
      const n = glyph - first;
      if (indexFormat === 2) {
        const size = view.getUint32(header + 8);
        bitmaps.set(glyph, { data: start + n * size, metrics: readMetrics(view, header + 12), format: imageFormat });
      } else {
        const wide = indexFormat === 1;
        const offset = (k) => (wide ? view.getUint32(header + 8 + k * 4) : view.getUint16(header + 8 + k * 2));
        // Two equal offsets mark a glyph with no bitmap.
        if (offset(n) !== offset(n + 1)) bitmaps.set(glyph, { data: start + offset(n), format: imageFormat });
      }
    }
  }
  return { bitmaps, ascent };
}

const emptyRows = () => Array.from({ length: CELL_HEIGHT }, () => new Array(CELL_WIDTH).fill(false));

function readRows(view, code, { data, metrics, format }, ascent) {
  // Formats 1 and 2 start with 5 metric bytes and formats 6 and 7 with 8; format 5 has them in the index.
  let at = data;
  let shape = metrics;
  if (format !== 5) {
    shape = readMetrics(view, at);
    at += format === 1 || format === 2 ? 5 : 8;
  }
  const { width, height, left, top, advance } = shape;
  if (advance !== CELL_WIDTH) {
    throw new Error(`U+${hex(code)} advances ${advance} pixels, not ${CELL_WIDTH}.`);
  }
  const stride = format === 1 || format === 6 ? Math.ceil(width / 8) * 8 : width;
  const rows = emptyRows();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const bit = y * stride + x;
      if (!(view.getUint8(at + (bit >> 3)) & (0x80 >> (bit & 7)))) continue;
      const column = x + left;
      const row = ascent - top + y;
      if (column < 0 || column >= CELL_WIDTH || row < 0 || row >= CELL_HEIGHT) {
        throw new Error(`U+${hex(code)} has a pixel outside the ${CELL_WIDTH}x${CELL_HEIGHT} cell.`);
      }
      rows[row][column] = true;
    }
  }
  return rows;
}

const hex = (code) => code.toString(16).toUpperCase().padStart(4, '0');

/** The glyphs of an .otb font, ascending by code point. `rows` is 16 rows of 9 booleans. */
export function readOtb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(record, record + 4));
    tables.set(tag, view.getUint32(record + 8));
  }
  for (const tag of ['cmap', 'EBLC', 'EBDT']) {
    if (!tables.has(tag)) throw new Error(`The font has no ${tag} table.`);
  }
  const cmap = readCmap(view, tables.get('cmap'));
  const { bitmaps, ascent } = readStrike(view, tables.get('EBLC'), tables.get('EBDT'));
  const glyphs = [];
  for (const [code, index] of [...cmap].sort((a, b) => a[0] - b[0])) {
    const bitmap = bitmaps.get(index);
    if (bitmap) glyphs.push({ code, rows: readRows(view, code, bitmap, ascent) });
    // A font may store its spaces as "no bitmap"; without them every space would show as a missing character.
    else if (code === 0x20 || code === 0xa0) glyphs.push({ code, rows: emptyRows() });
  }
  return glyphs;
}

// Surrogates, the private use area, and everything `isBlankId` in src/core/glyphs/fallback.ts accepts, because the
// atlas refuses a font with a glyph at one of those.
const DROPPED = [
  [0x00, 0x1f], [0x7f, 0x9f], [0x0300, 0x036f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f],
  [0x20d0, 0x20ff], [0xd800, 0xf8ff], [0xfe00, 0xfe0f], [0xfe20, 0xfe2f], [0xfeff, 0xfeff],
];

/** False for code points that the glyph atlas reserves or never draws. */
export function keepCode(code) {
  return !DROPPED.some(([first, last]) => code >= first && code <= last);
}

/** The base64 strings that `decodeBakedFont` reads. */
export function packGlyphs(glyphs) {
  const kept = glyphs.filter((glyph) => keepCode(glyph.code));
  const codes = Buffer.alloc(kept.length * 2);
  const bits = Buffer.alloc(kept.length * BYTES_PER_GLYPH);
  kept.forEach(({ code, rows }, i) => {
    codes.writeUInt16LE(code, i * 2);
    rows.forEach((row, y) =>
      row.forEach((lit, x) => {
        const bit = y * CELL_WIDTH + x;
        if (lit) bits[i * BYTES_PER_GLYPH + (bit >> 3)] |= 0x80 >> (bit & 7);
      }),
    );
  });
  return { codePoints: codes.toString('base64'), bits: bits.toString('base64') };
}

/** The text of the generated font module. */
export function fontModule({ name, credit, licence, exportName, importPath, codePoints, bits }) {
  if (!/^[A-Za-z_$][\w$]*$/.test(exportName)) throw new Error(`Not an export name: "${exportName}"`);
  return [
    '// Generated by scripts/bake-font.mjs. Do not edit.',
    `/* ${[credit, licence].filter(Boolean).join('\n   ').replaceAll('*/', '* /')} */`,
    `import { decodeBakedFont, type BakedFont } from ${JSON.stringify(importPath)};`,
    '',
    `export const ${exportName}: BakedFont = /*#__PURE__*/ decodeBakedFont({`,
    `  name: ${JSON.stringify(name)},`,
    `  credit: ${JSON.stringify(credit)},`,
    `  codePoints: ${JSON.stringify(codePoints)},`,
    `  bits: ${JSON.stringify(bits)},`,
    '});',
    '',
  ].join('\n');
}
