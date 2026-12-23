import { useEffect, useRef, useState } from 'react';
import {
  animations,
  closeLayer,
  createBuffer,
  createGlyphAtlas,
  createLayerStack,
  createRenderer,
  fadeLayer,
  frames,
  mixColor,
  moveLayer,
  openLayer,
  revealText,
  steps,
  typeDuration,
  type Animation,
} from 'atomic-tui';
import { countDraws } from './countDraws';

const STRIPES = 'repeating-linear-gradient(45deg, #26402a 0 24px, #35573a 24px 48px)';
const STORY = 'The door creaks open.\nSomething small and green\nlooks up from its supper.';
const WINDOW_X = 3;
const TEXT_WIDTH = 30;

function createScene(container: HTMLElement, onDraw: () => void) {
  const stack = createLayerStack();
  const renderer = createRenderer({
    container,
    layers: stack,
    atlas: createGlyphAtlas(),
    scheduler: countDraws(onDraw),
  });

  // What the animations change. They only store values here; `paint` writes the cells.
  let shown = 0;
  let cursorOn = true;
  let pulse = 0;

  const screen = createBuffer(renderer.grid.cols, renderer.grid.rows);
  const paint = () => {
    const lines = revealText(STORY, shown).split('\n');
    const style = { fg: '#ffffff', bg: '#000000' };
    for (let row = 0; row < 3; row++) screen.text(3, 12 + row, (lines[row] ?? '').padEnd(TEXT_WIDTH), style);
    screen.text(3, 16, '> ', style);
    screen.put(5, 16, cursorOn ? '█' : ' ', style);
    screen.text(3, 17, ' PULSE ', { fg: '#ffffff', bg: mixColor('#000080', '#cc2222', pulse) });
  };
  const resize = () => {
    screen.resize(renderer.grid.cols, renderer.grid.rows);
    screen.clear();
    paint();
  };
  resize();
  renderer.onGridChange(resize);
  stack.add(screen);

  const contents = createBuffer(30, 9);
  contents.box(0, 0, 30, 9, { border: 'double', fg: '#ffcc00', bg: '#000080', fill: ' ' });
  contents.text(2, 2, 'A window with some text,', { fg: '#ffffff' });
  contents.text(2, 4, 'which the tile glides over', { fg: '#ffffff' });
  contents.text(2, 6, 'and must leave intact.', { fg: '#ffffff' });
  const pane = stack.add(contents, { x: WINDOW_X, y: 2, order: 1 });

  const mark = createBuffer(1, 1);
  mark.put(0, 0, '☻', { fg: '#000000', bg: '#55ff55', passThrough: true });
  const tile = stack.add(mark, { x: 1, y: 6, order: 2 });

  const typist = {};
  let typing: Animation;
  const type = () => {
    typing = animations.play({
      target: typist,
      duration: typeDuration(STORY),
      onUpdate(p) {
        shown = Math.round(p * STORY.length);
        frames.request(paint, 'paint');
      },
    });
  };

  let loops: Animation[] = [];
  const startLoops = () => {
    loops = [
      animations.play({
        duration: 1000,
        repeat: Infinity,
        ease: steps(2),
        onUpdate(p) {
          cursorOn = p === 0;
          frames.request(paint, 'paint');
        },
      }),
      animations.play({
        duration: 900,
        repeat: Infinity,
        alternate: true,
        onUpdate(p) {
          pulse = p;
          frames.request(paint, 'paint');
        },
      }),
    ];
  };
  const stopLoops = () => {
    for (const loop of loops) loop.cancel();
    loops = [];
    cursorOn = true;
    frames.request(paint, 'paint');
  };

  type();
  startLoops();

  let open = true;
  let right = false;
  let faded = false;
  let tileRight = false;
  /** Layer animations, so that leaving the page can cancel them. */
  const running = new Set<Animation>();
  const track = (animation: Animation) => {
    running.add(animation);
    void animation.finished.then(() => running.delete(animation));
  };
  const frameOptions = { fg: '#ffcc00', bg: '#000080', border: 'double' } as const;
  const move = (glide: boolean) => {
    right = !right;
    track(moveLayer(pane, { x: WINDOW_X + (right ? 10 : 0) }, { glide, duration: 500 }));
  };
  const fade = (stepped: boolean) => {
    faded = !faded;
    track(fadeLayer(pane, faded ? 0.15 : 1, { duration: 600, ease: stepped ? steps(4) : undefined }));
  };

  return {
    toggle() {
      open = !open;
      track(open ? openLayer(stack, pane, frameOptions) : closeLayer(stack, pane, frameOptions));
    },
    move: () => move(false),
    glide: () => move(true),
    fade: () => fade(false),
    fadeStepped: () => fade(true),
    glideTile() {
      tileRight = !tileRight;
      track(moveLayer(tile, { x: tileRight ? 45 : 1 }, { glide: true, duration: 2000 }));
    },
    type,
    skip: () => typing.finish(),
    toggleLoops() {
      if (loops.length > 0) stopLoops();
      else startLoops();
    },
    destroy() {
      for (const animation of running) animation.cancel();
      typing.cancel();
      stopLoops();
      frames.cancel(paint);
      renderer.destroy();
    },
  };
}

type Motion = 'system' | 'on' | 'off';

/** Every kind of animation, on the shared animator. */
export function AnimationDemo() {
  const game = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createScene> | null>(null);
  const [draws, setDraws] = useState(0);
  const [motion, setMotion] = useState<Motion>('system');
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    if (!game.current) return;
    const created = createScene(game.current, () => setDraws((count) => count + 1));
    scene.current = created;
    return () => {
      created.destroy();
      scene.current = null;
    };
  }, []);

  // The shared animator outlives this page, so its settings are put back.
  useEffect(() => {
    animations.setReducedMotion(motion === 'system' ? null : motion === 'on');
    animations.setSpeed(speed);
    return () => {
      animations.setReducedMotion(null);
      animations.setSpeed(1);
    };
  }, [motion, speed]);

  const buttons = [
    ['Open/close', 'toggle'],
    ['Move 10', 'move'],
    ['Glide 10', 'glide'],
    ['Fade smooth', 'fade'],
    ['Fade stepped', 'fadeStepped'],
    ['Glide tile', 'glideTile'],
    ['Type again', 'type'],
    ['Skip', 'skip'],
    ['Stop/start loops', 'toggleLoops'],
  ] as const;

  return (
    <>
      <div ref={game} style={{ width: '100%', height: '100%', background: STRIPES }} />
      <div
        style={{ position: 'fixed', left: 8, bottom: 8, display: 'flex', flexWrap: 'wrap', gap: 6, font: '14px sans-serif' }}
      >
        {buttons.map(([label, action]) => (
          <button key={label} onClick={() => scene.current?.[action]()}>
            {label}
          </button>
        ))}
        <label style={{ color: '#fff', background: '#000', padding: '2px 6px' }}>
          Reduced motion{' '}
          <select value={motion} onChange={(event) => setMotion(event.target.value as Motion)}>
            <option value="system">system</option>
            <option value="on">on</option>
            <option value="off">off</option>
          </select>
        </label>
        <label style={{ color: '#fff', background: '#000', padding: '2px 6px' }}>
          Speed{' '}
          <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
            {[0, 0.1, 1].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <span id="draws" style={{ color: '#fff', background: '#000', padding: '2px 6px' }}>
          Frames drawn: {draws}
        </span>
      </div>
    </>
  );
}
