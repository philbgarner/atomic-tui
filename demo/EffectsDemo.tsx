import { useEffect, useRef, useState } from 'react';
import {
  animations,
  createBuffer,
  createGlyphAtlas,
  createLayerStack,
  createRenderer,
  crt,
  dissolve,
  glow,
  wave,
  type EffectDef,
  type EffectTarget,
} from 'atomic-tui';
import { countDraws } from './countDraws';

type Place = 'screen' | 'window' | 'rectangle';
interface Setting {
  key: string;
  max: number;
  step: number;
}

const EFFECTS: { def: EffectDef; settings: Setting[] }[] = [
  {
    def: crt,
    settings: [
      { key: 'scanlines', max: 1, step: 0.05 },
      { key: 'glow', max: 1, step: 0.05 },
      { key: 'corners', max: 1, step: 0.05 },
    ],
  },
  {
    def: glow,
    settings: [
      { key: 'strength', max: 3, step: 0.1 },
      { key: 'radius', max: 20, step: 1 },
    ],
  },
  {
    def: wave,
    settings: [
      { key: 'amplitude', max: 12, step: 1 },
      { key: 'waveLength', max: 160, step: 4 },
      { key: 'speed', max: 3, step: 0.1 },
    ],
  },
];
const RECTANGLE = { x: 10, y: 5, cols: 24, rows: 8 };
const WORDS = 'The lantern gutters. Somewhere below, water drips on stone.';

function createScene(container: HTMLElement, onDraw: () => void) {
  const stack = createLayerStack();
  const renderer = createRenderer({
    container,
    layers: stack,
    atlas: createGlyphAtlas(),
    scheduler: countDraws(onDraw),
  });

  const screen = createBuffer(renderer.grid.cols, renderer.grid.rows);
  const drawScreen = () => {
    screen.resize(renderer.grid.cols, renderer.grid.rows);
    screen.clear();
    screen.text(1, 0, WORDS, { fg: '#ffffff' });
    screen.text(1, 14, 'Plain text over the game, with nothing behind it.', { fg: '#ffe080' });
  };
  drawScreen();
  renderer.onGridChange(drawScreen);
  stack.add(screen);

  const back = createBuffer(28, 8);
  back.box(0, 0, 28, 8, { border: 'double', fg: '#ffcc00', bg: '#000080', fill: ' ' });
  back.text(2, 2, 'The effects window', { fg: '#ffffff' });
  back.text(2, 4, 'bright ████', { fg: '#80ffff' });
  back.text(17, 4, 'dim', { fg: '#404060' });
  const target = stack.add(back, { x: 3, y: 3 });

  const front = createBuffer(24, 6);
  front.box(0, 0, 24, 6, { fg: '#80ff80', bg: '#103018c0', fill: ' ' });
  front.text(2, 2, 'Another window', { fg: '#ffffff' });
  stack.add(front, { x: 20, y: 7 });

  const targets: Record<Place, EffectTarget> = { screen: 'screen', window: { layer: target }, rectangle: RECTANGLE };
  const handles = EFFECTS.map(({ def }) => {
    const handle = renderer.addEffect(def);
    handle.enabled = false;
    return handle;
  });
  const dissolving = renderer.addEffect(dissolve, targets.window);

  return {
    setOn: (index: number, on: boolean) => {
      handles[index].enabled = on;
    },
    setPlace: (index: number, place: Place) => {
      const { enabled, params } = handles[index];
      handles[index].remove();
      handles[index] = renderer.addEffect(EFFECTS[index].def, targets[place], params);
      handles[index].enabled = enabled;
    },
    setValue: (index: number, key: string, value: number) => handles[index].set({ [key]: value }),
    setAll: (on: boolean) => {
      renderer.effectsEnabled = on;
    },
    dissolve: () => {
      animations.play({
        duration: 1200,
        repeat: 2,
        alternate: true,
        target: dissolving,
        channel: 'progress',
        onUpdate: (progress) => dissolving.set({ progress }),
      });
    },
    move: () => target.set({ x: (target.x + 1) % 12 }),
    setScale: (scale: number) => renderer.setScale(scale),
    destroy: () => renderer.destroy(),
  };
}
type Scene = ReturnType<typeof createScene>;

const STRIPES = 'repeating-linear-gradient(45deg, #26402a 0 24px, #35573a 24px 48px)';

function EffectControls({ index, scene }: { index: number; scene: () => Scene | null }) {
  const { def, settings } = EFFECTS[index];
  const [values, setValues] = useState(() => settings.map(({ key }) => Number(def.params?.[key])));
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <label style={{ width: 60 }}>
        <input type="checkbox" onChange={(event) => scene()?.setOn(index, event.target.checked)} /> {def.name}
      </label>
      <select aria-label={`${def.name} on`} onChange={(event) => scene()?.setPlace(index, event.target.value as Place)}>
        <option value="screen">screen</option>
        <option value="window">window</option>
        <option value="rectangle">rectangle</option>
      </select>
      {settings.map(({ key, max, step }, i) => (
        <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {key}
          <input
            type="range"
            min={key === 'waveLength' ? step : 0}
            max={max}
            step={step}
            value={values[i]}
            style={{ width: 90 }}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              setValues(values.map((old, other) => (other === i ? value : old)));
              scene()?.setValue(index, key, value);
            }}
          />
          <span style={{ width: 32 }}>{values[i]}</span>
        </label>
      ))}
    </div>
  );
}

/** The ready-made effects on the screen, a window or a rectangle, over a striped background that stands in for the game. */
export function EffectsDemo() {
  const game = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const [draws, setDraws] = useState(0);

  useEffect(() => {
    if (!game.current) return;
    const created = createScene(game.current, () => setDraws((count) => count + 1));
    scene.current = created;
    return () => {
      created.destroy();
      scene.current = null;
    };
  }, []);

  return (
    <>
      <div ref={game} style={{ width: '100%', height: '100%', background: STRIPES }} />
      <div
        style={{
          position: 'fixed', left: 8, bottom: 8, display: 'grid', gap: 6, padding: 8, font: '14px sans-serif',
          color: '#fff', background: '#000c',
        }}
      >
        {EFFECTS.map(({ def }, index) => (
          <EffectControls key={def.name} index={index} scene={() => scene.current} />
        ))}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button onClick={() => scene.current?.dissolve()}>Dissolve window</button>
          <button onClick={() => scene.current?.move()}>Move window</button>
          {[1, 2, 3].map((scale) => (
            <button key={scale} onClick={() => scene.current?.setScale(scale)}>
              Scale {scale}
            </button>
          ))}
          <label>
            <input type="checkbox" defaultChecked onChange={(event) => scene.current?.setAll(event.target.checked)} />{' '}
            effectsEnabled
          </label>
          <span id="draws">Frames drawn: {draws}</span>
        </div>
      </div>
    </>
  );
}
