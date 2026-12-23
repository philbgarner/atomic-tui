import { useEffect, useRef, useState } from 'react';
import { createGlyphAtlas, type GlyphAtlas, type GlyphRows, type ImageLike } from 'atomic-tui';

const HEART: GlyphRows = [
  '.........', '.........', '.........', '.........', '.##...##.', '####.####', '#########', '#########',
  '.#######.', '..#####..', '...###...', '....#....', '.........', '.........', '.........', '.........',
];
const HOLLOW_HEART: GlyphRows = [
  '.........', '.........', '.........', '.........', '.##...##.', '#..#.#..#', '#...#...#', '#.......#',
  '.#.....#.', '..#...#..', '...#.#...', '....#....', '.........', '.........', '.........', '.........',
];

function makeImage(width: number, height: number, pixel: (x: number, y: number) => number[]): ImageLike {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

function makeAtlas(): GlyphAtlas {
  const atlas = createGlyphAtlas();
  atlas.registerGlyph('heart', HEART);
  atlas.registerTile('tile', makeImage(9, 16, (x, y) => [x * 28, y * 16, 160, 255]));
  // A ring, 3 x 2 cells.
  const ring = makeImage(27, 32, (x, y) => {
    const distance = Math.hypot(x - 13, y - 15.5);
    return [255, 255, 255, distance > 9 && distance < 13 ? 255 : 0];
  });
  atlas.registerArt('ring', ring, { tint: true });
  return atlas;
}

/** A debug view of the glyph sheet. Any key swaps the heart's picture. */
export function AtlasSheet() {
  const [atlas] = useState(makeAtlas);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const draw = () => {
      const element = canvas.current;
      const context = element?.getContext('2d');
      if (!element || !context) return;
      element.width = atlas.sheetWidth;
      element.height = atlas.sheetHeight;
      element.style.width = `${atlas.sheetWidth * 2}px`;
      const data = new Uint8ClampedArray(atlas.pixels);
      context.putImageData(new ImageData(data, atlas.sheetWidth, atlas.sheetHeight), 0, 0);
    };
    let hollow = false;
    const swap = () => {
      hollow = !hollow;
      atlas.registerGlyph('heart', hollow ? HOLLOW_HEART : HEART);
    };
    draw();
    const unsubscribe = atlas.subscribe(draw);
    window.addEventListener('keydown', swap);
    return () => {
      unsubscribe();
      window.removeEventListener('keydown', swap);
    };
  }, [atlas]);

  return (
    <div style={{ height: '100%', overflow: 'auto' }}>
      <canvas ref={canvas} style={{ display: 'block', imageRendering: 'pixelated', background: '#333' }} />
    </div>
  );
}
