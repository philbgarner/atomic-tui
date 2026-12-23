import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFrameScheduler, type FrameSource } from '../frame';
import { createAnimator, type AnimationEnd, type AnimatorOptions, type MotionQuery } from './animator';
import { steps } from './easing';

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

function setup(options: AnimatorOptions = {}) {
  const clock = testClock();
  const animator = createAnimator({ scheduler: clock.scheduler, motionQuery: null, ...options });
  /** An animation that records what its callbacks get. */
  const play = (extra: Parameters<typeof animator.play>[0] = {}) => {
    const values: number[] = [];
    const ends: AnimationEnd[] = [];
    const animation = animator.play({
      duration: 100,
      ...extra,
      onUpdate: (p) => {
        values.push(p);
        extra.onUpdate?.(p);
      },
      onEnd: (end) => {
        ends.push(end);
        extra.onEnd?.(end);
      },
    });
    return { animation, values, ends };
  };
  return { clock, animator, play };
}

function fakeQuery(matches = false) {
  const listeners = new Set<() => void>();
  const query = {
    matches,
    addEventListener: (_type: 'change', listener: () => void) => void listeners.add(listener),
    removeEventListener: (_type: 'change', listener: () => void) => void listeners.delete(listener),
  } satisfies MotionQuery;
  const change = (value: boolean): void => {
    query.matches = value;
    for (const listener of listeners) listener();
  };
  return { query, change, listeners };
}

afterEach(() => vi.unstubAllGlobals());

describe('timing', () => {
  it('applies the first value at once, adds no time on the first tick and ends at 1', async () => {
    const { clock, play } = setup();
    const { animation, values, ends } = play();
    expect(values).toEqual([0]);
    clock.frame(5000);
    expect(animation.progress).toBe(0);
    clock.run(100);
    expect(values.at(-1)).toBe(1);
    expect(animation.done).toBe(true);
    expect(ends).toEqual(['finished']);
    expect(clock.waiting()).toBe(false);
    await expect(animation.finished).resolves.toBe('finished');
  });

  it('advances at most 100 ms a frame, and does not skip after being idle', () => {
    const { clock, play } = setup();
    const first = play({ duration: 1000 });
    clock.frame();
    clock.frame(5000);
    expect(first.animation.progress).toBeCloseTo(0.1);
    first.animation.cancel();
    const second = play({ duration: 1000 });
    clock.frame(60000);
    clock.frame(50);
    expect(second.animation.progress).toBeCloseTo(0.05);
  });

  it('waits for the delay', () => {
    const { clock, play } = setup();
    const { animation } = play({ delay: 50 });
    clock.frame();
    clock.run(50);
    expect(animation.progress).toBe(0);
    clock.run(20);
    expect(animation.progress).toBeCloseTo(0.2);
  });

  it('repeats', () => {
    const { clock, play } = setup();
    const { animation } = play({ repeat: 3 });
    clock.frame();
    clock.run(250);
    expect(animation.progress).toBeCloseTo(0.5);
    clock.run(50);
    expect(animation.done).toBe(true);
    expect(animation.progress).toBe(1);
  });

  it.each([
    [2, 0],
    [3, 1],
  ])('alternates over %i passes, ending at %i', (repeat, last) => {
    const { clock, play } = setup();
    const { animation } = play({ repeat, alternate: true });
    clock.frame();
    clock.run(130);
    expect(animation.progress).toBeCloseTo(0.7);
    clock.run(repeat * 100);
    expect(animation.done).toBe(true);
    expect(animation.progress).toBe(last);
  });

  it('never ends a loop by itself', () => {
    const { clock, play } = setup();
    const { animation } = play({ repeat: Infinity });
    clock.frame();
    clock.run(1000);
    expect(animation.done).toBe(false);
    expect(clock.waiting()).toBe(true);
  });

  it('skips an update that changes nothing', () => {
    const { clock, play } = setup();
    const { values } = play({ ease: steps(2) });
    clock.frame();
    clock.run(100);
    expect(values).toEqual([0, 0.5, 1]);
  });

  it('ends inside play with a duration of 0', () => {
    const { clock, play } = setup();
    const { animation, values, ends } = play({ duration: 0 });
    expect([values, ends, animation.done, clock.waiting()]).toEqual([[1], ['finished'], true, false]);
  });

  it('ends a delayed animation with a duration of 0 after the delay', () => {
    const { clock, play } = setup();
    const { animation } = play({ duration: 0, delay: 30 });
    clock.frame();
    clock.run(20);
    expect(animation.done).toBe(false);
    clock.run(10);
    expect([animation.done, animation.progress]).toEqual([true, 1]);
  });
});

describe('replacing and ending', () => {
  it('replaces by target and channel', () => {
    const { clock, play } = setup();
    const target = {};
    const order: string[] = [];
    const old = play({ target, onEnd: (end) => order.push(end) });
    const next = play({ target, onUpdate: () => order.push('new') });
    expect(order).toEqual(['new', 'replaced']);
    clock.frame();
    clock.run(100);
    expect(old.values).toEqual([0]);
    expect(next.ends).toEqual(['finished']);
  });

  it('runs different channels together', () => {
    const { clock, play } = setup();
    const target = {};
    const a = play({ target, channel: 'a' });
    const b = play({ target, channel: 'b' });
    clock.frame();
    clock.run(100);
    expect([a.ends, b.ends]).toEqual([['finished'], ['finished']]);
  });

  it('finishes and cancels once', async () => {
    const { clock, play } = setup();
    const a = play();
    const b = play();
    a.animation.finish();
    a.animation.finish();
    a.animation.cancel();
    b.animation.cancel();
    b.animation.cancel();
    b.animation.finish();
    expect([a.values, a.ends]).toEqual([[0, 1], ['finished']]);
    expect([b.values, b.ends]).toEqual([[0], ['cancelled']]);
    await expect(a.animation.finished).resolves.toBe('finished');
    await expect(b.animation.finished).resolves.toBe('cancelled');
    expect(clock.waiting()).toBe(false);
  });

  it('can be cancelled from onUpdate', () => {
    const { clock, play } = setup();
    const made = play({ onUpdate: (p) => p > 0 && made.animation.cancel() });
    clock.frame();
    clock.run(100);
    expect(made.ends).toEqual(['cancelled']);
    expect(made.values).toHaveLength(2);
    expect(clock.waiting()).toBe(false);
  });

  it.each(['onUpdate', 'onEnd'] as const)('starts an animation played from %s in the next frame', (from) => {
    const { clock, play } = setup();
    let inner: ReturnType<typeof play> | undefined;
    const start = () => {
      inner ??= play();
    };
    play(from === 'onEnd' ? { onEnd: start } : { onUpdate: (p) => p === 1 && start() });
    clock.frame();
    clock.run(100);
    expect(inner?.values).toEqual([0]);
    expect(clock.waiting()).toBe(true);
    clock.frame(10);
    clock.frame(100);
    expect(inner?.values).toEqual([0, 1]);
  });

  it('cancels only the animation that throws, and rethrows', () => {
    const { clock, play } = setup();
    const bad = play({
      onUpdate: (p) => {
        if (p > 0) throw new Error('boom');
      },
    });
    const good = play();
    clock.frame();
    expect(() => clock.frame(50)).toThrow('boom');
    expect(bad.ends).toEqual(['cancelled']);
    expect(good.values.at(-1)).toBe(0.5);
    expect(clock.waiting()).toBe(true);
  });

  it('rejects bad options without replacing anything', () => {
    const { play } = setup();
    const target = {};
    const running = play({ target });
    for (const bad of [
      { duration: -1 },
      { duration: NaN },
      { delay: -1 },
      { delay: Infinity },
      { repeat: 0 },
      { repeat: 1.5 },
      { duration: 0, repeat: Infinity },
    ]) {
      expect(() => play({ target, ...bad })).toThrow(RangeError);
    }
    expect(running.animation.done).toBe(false);
  });
});

describe('speed', () => {
  it('pauses at 0 and resumes without a jump', () => {
    const { clock, animator, play } = setup();
    const { animation } = play();
    clock.frame();
    clock.run(30);
    animator.setSpeed(0);
    expect(clock.waiting()).toBe(false);
    animator.setSpeed(1);
    clock.frame(5000);
    expect(animation.progress).toBeCloseTo(0.3);
  });

  it('takes twice as long at 0.5', () => {
    const { clock, animator, play } = setup();
    animator.setSpeed(0.5);
    const { animation } = play();
    clock.frame();
    clock.run(100);
    expect(animation.progress).toBeCloseTo(0.5);
    expect(() => animator.setSpeed(-1)).toThrow(RangeError);
  });
});

describe('reduced motion', () => {
  it('ends finite animations at once and holds loops at 0', () => {
    const { clock, play } = setup({ reducedMotion: true });
    const once = play({ delay: 500 });
    const loop = play({ repeat: Infinity });
    expect([once.values, once.ends]).toEqual([[1], ['finished']]);
    expect([loop.values, loop.animation.done, clock.waiting()]).toEqual([[0], false, false]);
  });

  it('can be switched while running', () => {
    const { clock, animator, play } = setup();
    const once = play();
    const loop = play({ repeat: Infinity });
    clock.frame();
    clock.run(40);
    animator.setReducedMotion(true);
    expect(once.ends).toEqual(['finished']);
    expect([loop.animation.progress, clock.waiting()]).toEqual([0, false]);
    animator.setReducedMotion(false);
    clock.frame(5000);
    expect(loop.animation.progress).toBe(0);
    clock.run(20);
    expect(loop.animation.progress).toBeCloseTo(0.2);
  });

  it('follows the query unless the host says otherwise', () => {
    const fake = fakeQuery(true);
    const { animator, play } = setup({ motionQuery: fake.query });
    expect(animator.reducedMotion).toBe(true);
    animator.setReducedMotion(false);
    expect(animator.reducedMotion).toBe(false);
    animator.setReducedMotion(null);
    expect(animator.reducedMotion).toBe(true);
    fake.change(false);
    const { animation } = play();
    fake.change(true);
    expect(animation.done).toBe(true);
  });
});

describe('callbacks that throw at the end', () => {
  const fail = () => {
    throw new Error('host');
  };

  it('still starts or finishes the animation that replaces one', () => {
    const { animator } = setup();
    const target = {};
    const ends: AnimationEnd[] = [];
    animator.play({ target, onEnd: fail });
    expect(() => animator.play({ target, duration: 0, onEnd: (end) => void ends.push(end) })).toThrow('host');
    expect(ends).toEqual(['finished']);
  });

  it('still destroys the rest', () => {
    const { animator } = setup();
    const ends: AnimationEnd[] = [];
    animator.play({ onEnd: fail });
    animator.play({ onEnd: (end) => void ends.push(end) });
    expect(() => animator.destroy()).toThrow('host');
    expect(ends).toEqual(['cancelled']);
  });
});

describe('destroy', () => {
  it('cancels everything and removes the listener', () => {
    const fake = fakeQuery();
    const { clock, animator, play } = setup({ motionQuery: fake.query });
    const running = play({ repeat: Infinity });
    animator.destroy();
    animator.destroy();
    expect([running.ends, clock.waiting(), fake.listeners.size]).toEqual([['cancelled'], false, 0]);
    expect(play().ends).toEqual(['finished']);
  });

  it('is not needed at import: no browser API is touched until the first use', async () => {
    const matchMedia = vi.fn(() => fakeQuery().query);
    vi.stubGlobal('matchMedia', matchMedia);
    vi.resetModules();
    const { animations } = await import('./animator');
    expect(matchMedia).not.toHaveBeenCalled();
    expect(animations.reducedMotion).toBe(false);
    expect(matchMedia).toHaveBeenCalledOnce();
  });
});

describe('frame phases', () => {
  it('runs update, paint and draw in one frame', () => {
    const { clock, play } = setup();
    const order: string[] = [];
    const paint = () => order.push('paint');
    const draw = () => order.push('draw');
    play({
      onUpdate: (p) => {
        if (p === 0) return;
        order.push('update');
        clock.scheduler.request(draw, 'draw');
        clock.scheduler.request(paint, 'paint');
      },
    });
    clock.frame();
    clock.frame(50);
    expect(order).toEqual(['update', 'paint', 'draw']);
  });
});
