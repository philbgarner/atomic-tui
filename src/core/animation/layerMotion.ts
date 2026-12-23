import { borderIds, type BorderStyle } from '../buffer/box';
import { DEFAULT_FG, createBuffer } from '../buffer/buffer';
import { TRANSPARENT, toColor, type Color } from '../buffer/color';
import type { Layer, LayerStack } from '../buffer/layers';
import { CELL_HEIGHT, CELL_WIDTH } from '../glyphs/shapes';
import { DEFAULT_DURATION, animations, type Animation, type AnimationEnd, type Animator } from './animator';
import { easeOut, linear, type Easing } from './easing';
import { lerp } from './values';

export interface LayerMotionOptions {
  duration?: number;
  delay?: number;
  ease?: Easing;
  onEnd?(end: AnimationEnd): void;
  /** Default: the shared `animations`. */
  animator?: Animator;
}
export interface MoveOptions extends LayerMotionOptions {
  /** Move smoothly between cells instead of in whole ones. */
  glide?: boolean;
}
export interface FrameOptions {
  border?: BorderStyle;
  fg?: Color;
  /** Default transparent. */
  bg?: Color;
  /** For the whole way, closed to open. */
  duration?: number;
  ease?: Easing;
  onEnd?(end: AnimationEnd): void;
  animator?: Animator;
}

type LayerValue = 'x' | 'y' | 'offsetX' | 'offsetY' | 'opacity';

/**
 * A writer for one animation of a layer. It remembers what it wrote; if the layer no longer holds that, other code has
 * set it, so it writes nothing and returns false.
 */
function ownWriter<K extends LayerValue>(layer: Layer, keys: readonly K[]) {
  let written: Record<K, number> | null = null;
  const intact = (): boolean => written === null || keys.every((key) => layer[key] === written![key]);
  return {
    intact,
    write(values: Record<K, number>): boolean {
      if (!intact()) return false;
      layer.set(values as Partial<Record<LayerValue, number>>);
      written = Object.fromEntries(keys.map((key) => [key, layer[key]])) as Record<K, number>;
      return true;
    },
    wrote: (key: K): boolean => written !== null && layer[key] === written[key],
  };
}

/** Where the move running on a layer is heading. `intact` is false once other code has set the layer. */
const destinations = new WeakMap<Layer, { x: number; y: number; intact(): boolean }>();

export function moveLayer(layer: Layer, to: { x?: number; y?: number }, options: MoveOptions = {}): Animation {
  const running = destinations.get(layer);
  const heading = running?.intact() ? running : layer;
  const axis = (name: 'x' | 'y'): number => {
    const value = to[name];
    if (value === undefined) return heading[name];
    if (!Number.isFinite(value)) throw new RangeError(`Move ${name} must be a finite number, not ${value}.`);
    return Math.floor(value);
  };
  const [toX, toY] = [axis('x'), axis('y')];
  // Where it is on screen, in font pixels, so that a new move carries on from there.
  const fromX = layer.x * CELL_WIDTH + layer.offsetX;
  const fromY = layer.y * CELL_HEIGHT + layer.offsetY;
  const { glide = false, animator = animations, duration, delay, onEnd } = options;
  const own = ownWriter(layer, ['x', 'y', 'offsetX', 'offsetY']);
  const destination = { x: toX, y: toY, intact: own.intact };
  let animation: Animation | undefined;
  let started = false;

  const step = (p: number): void => {
    started = true;
    const next = glide
      ? {
          x: destination.x,
          y: destination.y,
          // `|| 0` turns -0 into 0.
          offsetX: (fromX - destination.x * CELL_WIDTH) * (1 - p) || 0,
          offsetY: (fromY - destination.y * CELL_HEIGHT) * (1 - p) || 0,
        }
      : {
          x: Math.round(lerp(fromX / CELL_WIDTH, destination.x, p)),
          y: Math.round(lerp(fromY / CELL_HEIGHT, destination.y, p)),
          offsetX: 0,
          offsetY: 0,
        };
    if (!own.write(next)) animation?.cancel();
  };

  destinations.set(layer, destination);
  try {
    animation = animator.play({
      duration,
      delay,
      ease: options.ease ?? (glide ? easeOut : linear),
      target: layer,
      channel: 'move',
      onUpdate: step,
      onEnd(end) {
        // Replaced: the layer and the destination belong to the new move.
        if (end !== 'replaced') {
          if (destinations.get(layer) === destination) destinations.delete(layer);
          if (end === 'cancelled' && own.wrote('offsetX') && own.wrote('offsetY')) {
            layer.set({ offsetX: 0, offsetY: 0 });
          }
        }
        onEnd?.(end);
      },
    });
  } catch (error) {
    // Refused before it began: the old move goes on. Otherwise `onEnd` has cleaned up, or will when this move ends.
    if (!started) {
      if (running) destinations.set(layer, running);
      else destinations.delete(layer);
    }
    throw error;
  }
  return animation;
}

export function fadeLayer(layer: Layer, opacity: number, options: LayerMotionOptions = {}): Animation {
  if (!Number.isFinite(opacity)) throw new RangeError(`Opacity must be a finite number, not ${opacity}.`);
  const target = Math.min(1, Math.max(0, opacity));
  const start = layer.opacity;
  const { animator = animations, duration, delay, ease, onEnd } = options;
  const own = ownWriter(layer, ['opacity']);
  let animation: Animation | undefined = undefined;
  animation = animator.play({
    duration,
    delay,
    ease,
    target: layer,
    channel: 'opacity',
    onUpdate(p) {
      // `lerp` alone can miss the target by a rounding error.
      if (!own.write({ opacity: p === 1 ? target : lerp(start, target, p) })) animation?.cancel();
    },
    onEnd,
  });
  return animation;
}

/** The cells cut from each side of a window `size` cells long, at `amount` (0 closed, 1 full size). */
export function growInset(size: number, amount: number): number {
  return Math.round((1 - amount) * Math.floor((size - 1) / 2));
}

interface Transition {
  /** 0 closed, 1 full size. */
  amount: number;
  /** The temporary layer that shows the growing frame. The window's own buffer is never touched. */
  frame: Layer | null;
  cols: number;
  rows: number;
  /** Which call owns this now; matters when two calls use different animators. */
  run: number;
}

const transitions = new WeakMap<Layer, Transition>();

function run(stack: LayerStack, layer: Layer, opening: boolean, options: FrameOptions): Animation {
  const { border = 'single', duration = DEFAULT_DURATION, ease, onEnd, animator = animations } = options;
  // Everything that can be wrong is checked before anything is changed.
  const fg = toColor(options.fg ?? DEFAULT_FG);
  const bg = toColor(options.bg ?? TRANSPARENT);
  borderIds(border);
  if (!Number.isFinite(duration) || duration < 0) {
    throw new RangeError(`Animation duration must be 0 or more, not ${duration}.`);
  }

  let found = transitions.get(layer);
  let nothingToShow = false;
  if (!found) {
    const inStack = stack.layers.includes(layer);
    if (opening && !inStack) throw new Error('openLayer: the layer is not in the stack.');
    nothingToShow = !opening && (!inStack || !layer.visible);
    found = { amount: opening ? 0 : 1, frame: null, cols: 0, rows: 0, run: 0 };
    transitions.set(layer, found);
  }
  const transition = found;
  // Other code has shown the window during its animation, so it is fully open now.
  if (transition.run > 0 && layer.visible) transition.amount = 1;
  const id = ++transition.run;
  layer.set({ visible: false });

  const from = transition.amount;
  const target = opening ? 1 : 0;
  let first = true;
  let animation: Animation | undefined = undefined;

  const removeFrame = (): void => {
    if (transition.frame) stack.remove(transition.frame);
    transition.frame = null;
  };

  const step = (p: number): void => {
    const redraw = first;
    first = false;
    if (!redraw && (transition.run !== id || layer.visible || (opening && !stack.layers.includes(layer)))) {
      animation?.cancel();
      return;
    }
    transition.amount = lerp(from, target, p);
    // The end handler takes over, so no last frame is drawn.
    if (p === 1) return;
    const { cols: width, rows: height } = layer.buffer;
    if (width === 0 || height === 0) return removeFrame();
    const amount = Math.min(1, Math.max(0, transition.amount));
    const insetX = growInset(width, amount);
    const insetY = growInset(height, amount);
    const cols = width - 2 * insetX;
    const rows = height - 2 * insetY;
    const place = {
      x: layer.x + insetX,
      y: layer.y + insetY,
      offsetX: layer.offsetX,
      offsetY: layer.offsetY,
      order: layer.order,
      opacity: layer.opacity,
    };
    const added = !transition.frame;
    transition.frame ??= stack.add(createBuffer(cols, rows), place);
    if (added || redraw || cols !== transition.cols || rows !== transition.rows) {
      const { buffer } = transition.frame;
      buffer.resize(cols, rows);
      buffer.box(0, 0, cols, rows, { border, fg, bg, fill: ' ', passThrough: !opening });
      transition.cols = cols;
      transition.rows = rows;
    }
    transition.frame.set(place);
  };

  animation = animator.play({
    duration: nothingToShow ? 0 : duration * Math.abs(target - from),
    ease,
    target: layer,
    channel: 'frame',
    onUpdate: step,
    onEnd(end) {
      if (end !== 'replaced' && transition.run === id) {
        // Shown even when cancelled, so a window is never left stuck hidden.
        if (opening) layer.set({ visible: true });
        removeFrame();
        transitions.delete(layer);
      }
      onEnd?.(end);
    },
  });
  return animation;
}

/** Show a hidden window: an empty frame grows from its middle, then the contents appear. */
export function openLayer(stack: LayerStack, layer: Layer, options: FrameOptions = {}): Animation {
  return run(stack, layer, true, options);
}

/** Hide a window behind a shrinking frame. The layer stays in the stack; its owner removes it. */
export function closeLayer(stack: LayerStack, layer: Layer, options: FrameOptions = {}): Animation {
  return run(stack, layer, false, options);
}
