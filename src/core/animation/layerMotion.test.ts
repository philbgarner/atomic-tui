import { describe, expect, it } from 'vitest';
import { createFrameScheduler, type FrameSource } from '../frame';
import { createBuffer } from '../buffer/buffer';
import { createLayerStack, type LayerProps } from '../buffer/layers';
import { createAnimator, type AnimationEnd } from './animator';
import { linear, steps } from './easing';
import { closeLayer, fadeLayer, growInset, moveLayer, openLayer } from './layerMotion';

/** A scheduler driven by hand, for the animation tests. */
function testClock() {
  let next: ((time: number) => void) | null = null;
  const source: FrameSource = {
    request(callback) {
      next = callback;
      return 1;
    },
    cancel() {
      next = null;
    },
  };
  let time = 1000;
  const scheduler = createFrameScheduler(source);
  /** Run the waiting frame, `ms` after the last one. */
  const frame = (ms = 0): void => {
    time += ms;
    const run = next;
    next = null;
    run?.(time);
  };
  return {
    scheduler,
    frame,
    waiting: () => next !== null,
    /** The first frame of a new animation, which adds no time, then `ms` in small frames. */
    run(ms: number): void {
      for (let left = ms; left > 0; left -= 10) frame(Math.min(10, left));
    },
  };
}

function setup(props: Partial<LayerProps> = {}, cols = 11, rows = 7, reducedMotion = false) {
  const clock = testClock();
  const animator = createAnimator({ scheduler: clock.scheduler, motionQuery: null, reducedMotion });
  const stack = createLayerStack();
  const buffer = createBuffer(cols, rows);
  buffer.fill(0, 0, cols, rows, 'x');
  const layer = stack.add(buffer, props);
  const ends: AnimationEnd[] = [];
  const options = { animator, duration: 100, onEnd: (end: AnimationEnd) => void ends.push(end) };
  /** The extra layer, if there is one. */
  const frame = () => stack.layers.find((other) => other !== layer);
  const size = () => {
    const found = frame();
    return found ? [found.x, found.y, found.buffer.cols, found.buffer.rows] : null;
  };
  /** The tick that adds no time, then `ms` of animation. */
  const run = (ms: number) => {
    clock.frame();
    clock.run(ms);
  };
  return { clock, animator, stack, buffer, layer, ends, options, frame, size, run };
}

describe('moveLayer', () => {
  it('visits each cell once and only changes the stack when the cell does', () => {
    const { layer, stack, options, clock } = setup();
    const version = stack.version;
    const seen = [layer.x];
    moveLayer(layer, { x: 4 }, options);
    clock.frame();
    for (let i = 0; i < 10; i++) {
      clock.frame(10);
      expect(layer.offsetX).toBe(0);
      if (layer.x !== seen.at(-1)) seen.push(layer.x);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4]);
    expect(stack.version).toBe(version + 4);
  });

  it('glides from where it is, with clicks at the destination', () => {
    const { layer, stack, options, run } = setup({ x: 2 });
    moveLayer(layer, { x: 20 }, { ...options, glide: true });
    expect(layer.x * 9 + layer.offsetX).toBe(18);
    expect(stack.hitTest(20, 0)?.layer).toBe(layer);
    run(100);
    expect([layer.x, layer.offsetX, layer.offsetY]).toEqual([20, 0, 0]);
  });

  it('retargets a glide without a jump, keeping the omitted axis', () => {
    const { layer, options, run, ends } = setup();
    moveLayer(layer, { x: 10, y: 4 }, { ...options, glide: true, ease: linear });
    run(50);
    const before = [layer.x * 9 + layer.offsetX, layer.y * 16 + layer.offsetY];
    moveLayer(layer, { x: -3 }, { ...options, glide: true });
    expect([layer.x * 9 + layer.offsetX, layer.y * 16 + layer.offsetY]).toEqual(before);
    expect([layer.x, layer.y]).toEqual([-3, 4]);
    expect(ends).toEqual(['replaced']);
    run(100);
    expect([layer.x, layer.y, layer.offsetX, layer.offsetY]).toEqual([-3, 4, 0, 0]);
  });

  it('starts a whole-cell move from the visual position of a glide', () => {
    const { layer, options, run } = setup();
    moveLayer(layer, { x: 10 }, { ...options, glide: true, ease: linear });
    run(30);
    moveLayer(layer, { x: 0 }, options);
    expect([layer.x, layer.offsetX]).toEqual([3, 0]);
  });

  it.each([false, true])('loses to an outside write (glide: %s)', (glide) => {
    const { layer, options, run, clock, ends } = setup();
    moveLayer(layer, { x: 10 }, { ...options, glide });
    run(30);
    layer.set({ x: 33 });
    clock.run(100);
    expect([layer.x, layer.offsetX]).toEqual([33, 0]);
    expect(ends).toEqual(['cancelled']);
  });

  it('leaves nothing between cells when a glide is cancelled', () => {
    const { layer, options, run } = setup();
    const move = moveLayer(layer, { x: 10 }, { ...options, glide: true });
    run(30);
    move.cancel();
    expect([layer.x, layer.offsetX]).toEqual([10, 0]);
  });

  it('floors the destination and rejects a bad one', () => {
    const { layer, options, run } = setup();
    moveLayer(layer, { x: 2.7 }, options);
    expect(() => moveLayer(layer, { y: Infinity }, options)).toThrow(RangeError);
    run(100);
    expect(layer.x).toBe(2);
  });
});

describe('moveLayer after something else', () => {
  it('keeps the other axis where outside code put it', () => {
    const { layer, options, run } = setup();
    moveLayer(layer, { x: 10, y: 4 }, options);
    run(30);
    layer.set({ x: 33, y: 7 });
    moveLayer(layer, { x: 0 }, options);
    run(200);
    expect([layer.x, layer.y]).toEqual([0, 7]);
  });

  it('forgets a move whose end threw', () => {
    const { layer, options, run } = setup();
    const onEnd = () => {
      throw new Error('host');
    };
    moveLayer(layer, { x: 20 }, { ...options, onEnd });
    expect(() => moveLayer(layer, { x: 5 }, options)).toThrow('host');
    run(200);
    moveLayer(layer, { y: 3 }, options);
    run(200);
    expect([layer.x, layer.y]).toEqual([5, 3]);
  });
});

describe('opening a window that outside code has shown', () => {
  it('closes from full size', () => {
    const { layer, stack, options, run } = setup();
    layer.set({ visible: false });
    openLayer(stack, layer, options);
    run(20);
    layer.set({ visible: true });
    closeLayer(stack, layer, options);
    const frame = stack.layers.find((other) => other !== layer)!;
    expect(frame.buffer.cols).toBe(layer.buffer.cols);
    run(200);
    expect(layer.visible).toBe(false);
    expect(stack.layers).toEqual([layer]);
  });
});

describe('fadeLayer', () => {
  it('fades smoothly or in steps, to the exact value', () => {
    const { layer, options, run, clock } = setup();
    fadeLayer(layer, 0.3, { ...options, ease: steps(2) });
    run(40);
    expect(layer.opacity).toBe(1);
    clock.run(60);
    expect(layer.opacity).toBe(0.3);
    fadeLayer(layer, 5, options);
    run(100);
    expect(layer.opacity).toBe(1);
    expect(() => fadeLayer(layer, NaN, options)).toThrow(RangeError);
  });

  it('loses to an outside write', () => {
    const { layer, options, run, clock, ends } = setup();
    fadeLayer(layer, 0, options);
    run(30);
    layer.set({ opacity: 0.9 });
    clock.run(100);
    expect(layer.opacity).toBe(0.9);
    expect(ends).toEqual(['cancelled']);
  });
});

describe('growInset', () => {
  it('cuts evenly from each side', () => {
    const at = (size: number) => [0, 0.5, 1].map((amount) => growInset(size, amount));
    expect([1, 2, 3, 10].map(at)).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [1, 1, 0],
      [4, 2, 0],
    ]);
  });
});

describe('openLayer and closeLayer', () => {
  it('opens behind a growing frame that blocks clicks', () => {
    const { stack, layer, buffer, options, frame, size, run, clock } = setup();
    const version = buffer.version;
    openLayer(stack, layer, options);
    expect(layer.visible).toBe(false);
    expect(size()).toEqual([5, 3, 1, 1]);
    run(50);
    expect(size()).toEqual([3, 2, 5, 3]);
    expect(stack.hitTest(5, 3)?.layer).toBe(frame());
    clock.run(50);
    expect([layer.visible, frame()]).toEqual([true, undefined]);
    expect(buffer.version).toBe(version);
  });

  it('closes, letting clicks through and keeping the layer', () => {
    const { stack, layer, options, frame, size, run, clock } = setup();
    closeLayer(stack, layer, options);
    expect(layer.visible).toBe(false);
    expect(size()).toEqual([0, 0, 11, 7]);
    expect(stack.hitTest(0, 0)).toBeNull();
    run(100);
    clock.run(10);
    expect(frame()).toBeUndefined();
    expect(stack.layers).toEqual([layer]);
    expect(layer.visible).toBe(false);
  });

  it('reverses an open into a close from the size it has', () => {
    const { stack, layer, options, frame, size, run, clock, ends } = setup();
    openLayer(stack, layer, options);
    run(40);
    const before = size();
    closeLayer(stack, layer, options);
    expect(size()).toEqual(before);
    expect(ends).toEqual(['replaced']);
    expect(stack.hitTest(5, 3)).toBeNull();
    run(30);
    expect(frame()).toBeDefined();
    clock.run(10);
    expect([frame(), layer.visible]).toEqual([undefined, false]);
    expect(ends).toEqual(['replaced', 'finished']);
  });

  it('reverses a close into an open from the size it has', () => {
    const { stack, layer, options, frame, size, run, clock, ends } = setup();
    closeLayer(stack, layer, options);
    run(40);
    const before = size();
    openLayer(stack, layer, options);
    expect(size()).toEqual(before);
    expect(stack.layers).toHaveLength(2);
    expect(stack.hitTest(5, 3)?.layer).toBe(frame());
    run(30);
    expect(layer.visible).toBe(false);
    clock.run(10);
    expect([frame(), layer.visible]).toEqual([undefined, true]);
    expect(ends).toEqual(['replaced', 'finished']);
  });

  it('drops the frame when the layer is removed while opening, but not while closing', () => {
    const opening = setup();
    openLayer(opening.stack, opening.layer, opening.options);
    opening.run(30);
    opening.stack.remove(opening.layer);
    opening.clock.run(10);
    expect(opening.stack.layers).toHaveLength(0);
    expect(opening.ends).toEqual(['cancelled']);

    const closing = setup();
    closeLayer(closing.stack, closing.layer, closing.options);
    closing.stack.remove(closing.layer);
    closing.run(50);
    expect(closing.stack.layers).toHaveLength(1);
    closing.clock.run(50);
    expect(closing.stack.layers).toHaveLength(0);
    expect(closing.ends).toEqual(['finished']);
  });

  it('follows a window that is moved and resized while opening', () => {
    const { stack, layer, buffer, options, size, run, clock } = setup();
    openLayer(stack, layer, options);
    run(40);
    layer.set({ x: 100 });
    buffer.resize(21, 7);
    clock.run(10);
    expect(size()).toEqual([105, 2, 11, 3]);
  });

  it('copes with a layer with no columns', () => {
    const { stack, layer, options, frame, run } = setup({}, 0, 7);
    openLayer(stack, layer, options);
    expect(frame()).toBeUndefined();
    run(100);
    expect(layer.visible).toBe(true);
  });

  it('adds no layer when closing a hidden one', () => {
    const { stack, layer, options, ends } = setup({ visible: false });
    const version = stack.version;
    closeLayer(stack, layer, options);
    expect([stack.version, ends]).toEqual([version, ['finished']]);
  });

  it('shows the layer when an open is cancelled', () => {
    const { stack, layer, options, frame, run } = setup();
    const open = openLayer(stack, layer, options);
    run(30);
    open.cancel();
    expect([layer.visible, frame()]).toEqual([true, undefined]);
  });

  it('gives way to the layer being shown while closing', () => {
    const { stack, layer, options, frame, run, clock, ends } = setup();
    closeLayer(stack, layer, options);
    run(30);
    layer.set({ visible: true });
    clock.run(10);
    expect([layer.visible, frame(), ends]).toEqual([true, undefined, ['cancelled']]);
  });

  it.each([
    ['reduced motion', true, 100],
    ['duration 0', false, 0],
  ])('adds no layer with %s', (_name, reduced, duration) => {
    const { stack, layer, options } = setup({}, 11, 7, reduced);
    let most = 0;
    stack.subscribe(() => (most = Math.max(most, stack.layers.length)));
    openLayer(stack, layer, { ...options, duration });
    expect(layer.visible).toBe(true);
    closeLayer(stack, layer, { ...options, duration });
    expect(layer.visible).toBe(false);
    expect(most).toBe(1);
  });

  it('changes nothing when it cannot open', () => {
    const { stack, layer, options } = setup();
    const version = stack.version;
    expect(() => openLayer(stack, layer, { ...options, fg: 'nope' })).toThrow();
    expect(() => closeLayer(stack, layer, { ...options, duration: -1 })).toThrow(RangeError);
    expect(stack.version).toBe(version);
    stack.remove(layer);
    expect(() => openLayer(stack, layer, options)).toThrow(/not in the stack/);
  });
});
