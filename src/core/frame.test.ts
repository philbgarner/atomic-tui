import { describe, expect, it, vi } from 'vitest';
import { createFrameScheduler } from './frame';

function setup() {
  const pending = new Map<number, (time: number) => void>();
  let next = 0; // the first handle is 0, which must not look like "none"
  const source = {
    request: vi.fn((callback: (time: number) => void) => {
      pending.set(next, callback);
      return next++;
    }),
    cancel: vi.fn((handle: number) => void pending.delete(handle)),
  };
  const log: string[] = [];
  return {
    scheduler: createFrameScheduler(source),
    source,
    pending,
    log,
    note: (name: string) => () => void log.push(name),
    /** Run the frame that was asked for. */
    frame(time = 0) {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(time);
    },
  };
}

describe('frame scheduler', () => {
  it('asks for one frame for many tasks, runs each once and then goes idle', () => {
    const { scheduler, source, pending, frame } = setup();
    const a = vi.fn();
    const b = vi.fn();
    scheduler.request(a);
    scheduler.request(a);
    scheduler.request(b, 'draw');
    expect(source.request).toHaveBeenCalledTimes(1);
    frame(42);
    expect(a.mock.calls).toEqual([[42]]);
    expect(b.mock.calls).toEqual([[42]]);
    expect(pending.size).toBe(0);
    expect(source.request).toHaveBeenCalledTimes(1);
  });

  it('runs updates, then paints, then draws', () => {
    const { scheduler, log, note, frame } = setup();
    scheduler.request(note('draw'), 'draw');
    scheduler.request(note('paint'), 'paint');
    scheduler.request(note('update'));
    frame();
    expect(log).toEqual(['update', 'paint', 'draw']);
  });

  it('runs a paint and a draw requested along the way in the same frame', () => {
    const { scheduler, log, note, frame, pending } = setup();
    const paint = () => {
      log.push('paint');
      scheduler.request(note('draw'), 'draw');
    };
    scheduler.request(() => {
      log.push('update');
      scheduler.request(paint, 'paint');
    });
    frame();
    expect(log).toEqual(['update', 'paint', 'draw']);
    expect(pending.size).toBe(0);
  });

  it('leaves a request for a phase that has already run to the next frame', () => {
    const { scheduler, log, note, frame, pending } = setup();
    scheduler.request(() => scheduler.request(note('late'), 'update'), 'paint');
    frame();
    expect(log).toEqual([]);
    expect(pending.size).toBe(1);
    frame();
    expect(log).toEqual(['late']);
  });

  it('leaves a request made during its own phase to the next frame', () => {
    const { scheduler, frame, pending } = setup();
    let runs = 0;
    const task = () => {
      runs += 1;
      if (runs < 3) scheduler.request(task);
    };
    scheduler.request(task);
    frame();
    expect(runs).toBe(1);
    frame();
    frame();
    expect(runs).toBe(3);
    expect(pending.size).toBe(0);
  });

  it('cancels the frame with its only task', () => {
    const { scheduler, source, pending } = setup();
    const a = vi.fn();
    const b = vi.fn();
    scheduler.request(a);
    scheduler.request(b, 'draw');
    scheduler.cancel(a);
    expect(source.cancel).not.toHaveBeenCalled();
    scheduler.cancel(b);
    expect(source.cancel).toHaveBeenCalledTimes(1);
    expect(pending.size).toBe(0);
  });

  it('skips a task cancelled earlier in the frame, but not one requested again since', () => {
    const { scheduler, log, note, frame } = setup();
    const same = note('same phase');
    const later = note('later phase');
    const again = note('again');
    scheduler.request(() => {
      scheduler.cancel(same);
      scheduler.cancel(later);
      scheduler.cancel(again);
      scheduler.request(again, 'draw');
    });
    scheduler.request(same);
    scheduler.request(later, 'paint');
    scheduler.request(again);
    frame();
    expect(log).toEqual(['again']);
  });

  it('runs the rest after a throw, then rethrows the first error', () => {
    const { scheduler, log, note, frame, pending } = setup();
    scheduler.request(() => {
      scheduler.request(note('next frame'));
      throw new Error('first');
    });
    scheduler.request(() => {
      throw new Error('second');
    });
    scheduler.request(note('draw'), 'draw');
    expect(() => frame()).toThrow('first');
    expect(log).toEqual(['draw']);
    expect(pending.size).toBe(1);
    frame();
    expect(log).toEqual(['draw', 'next frame']);
  });

  it('flushes at once, drops the pending frame and ignores a flush from a task', () => {
    const { scheduler, source, pending } = setup();
    const task = vi.fn(() => scheduler.flush());
    scheduler.request(task);
    scheduler.flush(7);
    expect(task.mock.calls).toEqual([[7]]);
    expect(source.cancel).toHaveBeenCalledTimes(1);
    expect(pending.size).toBe(0);
  });
});
