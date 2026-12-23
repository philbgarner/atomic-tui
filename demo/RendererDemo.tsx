import { useEffect, useRef, useState } from 'react';
import {
  createBuffer,
  createGlyphAtlas,
  createLayerStack,
  createRenderer,
  type ImageLike,
} from 'atomic-tui';
import { countDraws } from './countDraws';

/** A 9x16 gem that keeps its own colours. */
function gem(hue: 'red' | 'green'): ImageLike {
  const data = new Uint8Array(9 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 9; x++) {
      const distance = Math.abs(x - 4) + Math.abs(y - 8) * 0.7;
      if (distance > 4.5) continue;
      const light = 255 - Math.round(distance * 30);
      data.set(hue === 'red' ? [light, 60, 90, 255] : [60, light, 110, 255], (y * 9 + x) * 4);
    }
  }
  return { width: 9, height: 16, data };
}

function createScene(container: HTMLElement, onDraw: () => void) {
  const atlas = createGlyphAtlas();
  const icon = atlas.registerTile('gem', gem('red'));
  const stack = createLayerStack();
  const renderer = createRenderer({ container, layers: stack, atlas, scheduler: countDraws(onDraw) });

  const screen = createBuffer(renderer.grid.cols, renderer.grid.rows);
  const drawScreen = () => {
    const { cols, rows, scale } = renderer.grid;
    screen.resize(cols, rows);
    screen.clear();
    screen.text(1, 0, `Grid ${cols}x${rows}, ${scale} device pixels per font pixel`, { fg: '#ffffff', bg: '#000000' });
  };
  drawScreen();
  renderer.onGridChange(drawScreen);
  stack.add(screen);

  const solid = createBuffer(26, 7);
  solid.box(0, 0, 26, 7, { border: 'double', fg: '#ffcc00', bg: '#000080', fill: ' ' });
  solid.text(2, 1, 'Opaque box', { fg: '#ffffff' });
  solid.text(2, 3, `${icon.char} full colour ${icon.char}`);
  const box = stack.add(solid, { x: 3, y: 3 });

  const glass = createBuffer(24, 6);
  glass.box(0, 0, 24, 6, { fg: '#80ffff', bg: '#20404080', fill: ' ' });
  glass.text(2, 1, 'Half see-through', { fg: '#ffffff' });
  glass.text(2, 3, `faded ${icon.char} and text`, { fg: '#ffffff80' });
  const pane = stack.add(glass, { x: 14, y: 7 });

  let ticks = 0;
  let green = false;
  const gl = renderer.canvas.getContext('webgl2');
  const context = gl?.getExtension('WEBGL_lose_context');
  return {
    move: () => box.set({ x: (box.x + 1) % 12 }),
    fade: () => pane.set({ opacity: pane.opacity > 0.3 ? pane.opacity - 0.25 : 1 }),
    changeCell: () => solid.put(23, 1, String(++ticks % 10), { fg: '#ffffff' }),
    swapGlyph: () => {
      green = !green;
      atlas.registerTile('gem', gem(green ? 'green' : 'red'));
    },
    setScale: (scale: number) => renderer.setScale(scale),
    loseContext: () => context?.loseContext(),
    restoreContext: () => context?.restoreContext(),
    destroy: () => renderer.destroy(),
  };
}

const STRIPES = 'repeating-linear-gradient(45deg, #26402a 0 24px, #35573a 24px 48px)';

/** A few layers over a striped background that stands in for the game. */
export function RendererDemo() {
  const game = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const [draws, setDraws] = useState(0);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (!game.current) return;
    const created = createScene(game.current, () => setDraws((count) => count + 1));
    scene.current = created;
    return () => {
      created.destroy();
      scene.current = null;
    };
  }, []);

  const toggleContext = () => {
    if (lost) scene.current?.restoreContext();
    else scene.current?.loseContext();
    setLost(!lost);
  };

  return (
    <>
      <div ref={game} style={{ width: '100%', height: '100%', background: STRIPES }} />
      <div style={{ position: 'fixed', left: 8, bottom: 8, display: 'flex', gap: 6, font: '14px sans-serif' }}>
        <button onClick={() => scene.current?.move()}>Move box</button>
        <button onClick={() => scene.current?.fade()}>Fade pane</button>
        <button onClick={() => scene.current?.changeCell()}>Change a cell</button>
        <button onClick={() => scene.current?.swapGlyph()}>Replace glyph</button>
        {[1, 2, 3].map((scale) => (
          <button key={scale} onClick={() => scene.current?.setScale(scale)}>
            Scale {scale}
          </button>
        ))}
        <button onClick={toggleContext}>{lost ? 'Restore context' : 'Lose context'}</button>
        <span id="draws" style={{ color: '#fff', background: '#000', padding: '2px 6px' }}>
          Frames drawn: {draws}
        </span>
      </div>
    </>
  );
}
