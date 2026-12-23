/** A 9x16 font. `codePoints` ascends. `bits` holds 18 bytes per glyph in the same order: 144 pixels,
 *  row by row from the top left, most significant bit first, with no padding between rows. */
export interface BakedFont {
  readonly name: string;
  readonly credit: string;
  readonly codePoints: Uint16Array;
  readonly bits: Uint8Array;
}

export const BYTES_PER_GLYPH = 18;

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function decodeBakedFont(src: { name: string; credit: string; codePoints: string; bits: string }): BakedFont {
  const codeBytes = fromBase64(src.codePoints);
  if (codeBytes.length % 2 !== 0) throw new Error(`Font "${src.name}": odd number of code point bytes.`);
  const codePoints = new Uint16Array(codeBytes.length / 2);
  for (let i = 0; i < codePoints.length; i++) {
    codePoints[i] = codeBytes[i * 2] | (codeBytes[i * 2 + 1] << 8);
    if (i > 0 && codePoints[i] <= codePoints[i - 1]) {
      throw new Error(`Font "${src.name}": code points are not strictly ascending.`);
    }
  }
  const bits = fromBase64(src.bits);
  if (bits.length !== codePoints.length * BYTES_PER_GLYPH) {
    throw new Error(`Font "${src.name}": expected ${codePoints.length * BYTES_PER_GLYPH} bytes of bits, got ${bits.length}.`);
  }
  return { name: src.name, credit: src.credit, codePoints, bits };
}
