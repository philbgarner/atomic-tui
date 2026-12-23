import { frames, type FrameScheduler } from '../frame';
import { linear, type Easing } from './easing';

export const DEFAULT_DURATION = 150;
/** The most one frame can advance an animation, in milliseconds. */
export const MAX_FRAME_DELTA = 100;

export type AnimationEnd = 'finished' | 'cancelled' | 'replaced';

export interface PlayOptions {
  /** Milliseconds for one pass. */
  duration?: number;
  /** Milliseconds before the first pass. */
  delay?: number;
  ease?: Easing;
  /** Passes in total; `Infinity` loops. */
  repeat?: number;
  /** Every second pass runs backwards. */
  alternate?: boolean;
  /** With `channel`: replaces the running animation with the same pair. */
  target?: object;
  channel?: string;
  onUpdate?(progress: number): void;
  onEnd?(end: AnimationEnd): void;
}

export interface Animation {
  /** Eased. */
  readonly progress: number;
  readonly done: boolean;
  /** Never rejects. */
  readonly finished: Promise<AnimationEnd>;
  /** Jump to the end. */
  finish(): void;
  /** Stop where it is. */
  cancel(): void;
}

/** The part of a `MediaQueryList` the animator uses. */
export interface MotionQuery {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export interface AnimatorOptions {
  /** Default: the shared `frames`. */
  scheduler?: FrameScheduler;
  /** Default null: follow the system. */
  reducedMotion?: boolean | null;
  /** For tests; default the browser's. */
  motionQuery?: MotionQuery | null;
}

export interface Animator {
  readonly reducedMotion: boolean;
  /** Null follows the system. */
  setReducedMotion(value: boolean | null): void;
  readonly speed: number;
  /** 0 pauses. */
  setSpeed(speed: number): void;
  play(options: PlayOptions): Animation;
  destroy(): void;
}

interface Entry {
  readonly options: PlayOptions;
  readonly duration: number;
  readonly repeat: number;
  readonly channel: string;
  /** Milliseconds since the first pass began; starts at `-delay`. */
  elapsed: number;
  /** True until its first tick, so the time before it started never counts. */
  fresh: boolean;
  /** A loop stopped by reduced motion. */
  held: boolean;
  progress: number;
  done: boolean;
  readonly resolve: (end: AnimationEnd) => void;
}

/** Where a finished animation rests: back at the start after an even number of alternating passes. */
function endValue(entry: Entry): number {
  if (!entry.options.alternate) return 1;
  return entry.repeat === Infinity || entry.repeat % 2 === 0 ? 0 : 1;
}

function sample(entry: Entry): { progress: number; ended: boolean } {
  const { elapsed, duration, repeat } = entry;
  const ended = elapsed >= duration * repeat && (elapsed > 0 || duration === 0);
  let raw: number;
  if (ended) raw = endValue(entry);
  else if (elapsed <= 0) raw = 0;
  else {
    const pass = Math.floor(elapsed / duration);
    const t = elapsed / duration - pass;
    raw = entry.options.alternate && pass % 2 === 1 ? 1 - t : t;
  }
  const progress = raw === 0 || raw === 1 ? raw : (entry.options.ease ?? linear)(raw);
  return { progress, ended };
}

export function createAnimator(options: AnimatorOptions = {}): Animator {
  const scheduler = options.scheduler ?? frames;
  let host: boolean | null = options.reducedMotion ?? null;
  /** Undefined until first needed, so that nothing touches the browser at import. */
  let query: MotionQuery | null | undefined;
  /** The reduced-motion value the running entries have been brought in line with. */
  let applied = false;
  let entries: Entry[] = [];
  const targets = new WeakMap<object, Map<string, Entry>>();
  let last: number | null = null;
  let speed = 1;
  let destroyed = false;

  const motionQuery = (): MotionQuery | null => {
    if (query !== undefined) return query;
    if (destroyed) return null;
    if (options.motionQuery !== undefined) query = options.motionQuery;
    else query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    query?.addEventListener('change', onMotionChange);
    applied = isReduced();
    return query;
  };
  const isReduced = (): boolean => host ?? motionQuery()?.matches ?? false;

  const needsTick = (): boolean => speed > 0 && entries.some((entry) => !entry.held);
  const stop = (): void => {
    scheduler.cancel(tick);
    last = null;
  };
  const stopIfIdle = (): void => {
    if (!needsTick()) stop();
  };

  function end(entry: Entry, reason: AnimationEnd): void {
    if (entry.done) return;
    entry.done = true;
    entries = entries.filter((other) => other !== entry);
    const { target } = entry.options;
    const channels = target && targets.get(target);
    if (channels && channels.get(entry.channel) === entry) channels.delete(entry.channel);
    stopIfIdle();
    try {
      entry.options.onEnd?.(reason);
    } finally {
      entry.resolve(reason);
    }
  }

  const update = (entry: Entry, progress: number): void => {
    if (progress === entry.progress) return;
    entry.progress = progress;
    entry.options.onUpdate?.(progress);
  };

  function finish(entry: Entry): void {
    if (entry.done) return;
    update(entry, endValue(entry));
    end(entry, 'finished');
  }

  /** Run `step` on every entry. One that throws is cancelled, the rest go on, and the first error is returned. */
  function each(step: (entry: Entry) => void): { error: unknown } | null {
    let failure: { error: unknown } | null = null;
    // A copy: an animation started from a callback waits for the next frame.
    for (const entry of [...entries]) {
      if (entry.done) continue;
      try {
        step(entry);
      } catch (error) {
        failure ??= { error };
        try {
          end(entry, 'cancelled');
        } catch {
          // The first error is the one to report.
        }
      }
    }
    return failure;
  }

  function tick(time: number): void {
    const delta = last === null ? 0 : Math.min(MAX_FRAME_DELTA, Math.max(0, time - last)) * speed;
    last = time;
    const failure = each((entry) => {
      if (entry.held) return;
      if (entry.fresh) entry.fresh = false;
      else entry.elapsed += delta;
      const { progress, ended } = sample(entry);
      update(entry, progress);
      if (ended) end(entry, 'finished');
    });
    if (needsTick()) scheduler.request(tick, 'update');
    else last = null;
    if (failure) throw failure.error;
  }

  function applyMotion(): void {
    const reduced = isReduced();
    if (reduced === applied) return;
    applied = reduced;
    let failure: { error: unknown } | null = null;
    if (reduced) {
      failure = each((entry) => {
        if (entry.repeat !== Infinity) return finish(entry);
        entry.held = true;
        entry.elapsed = 0;
        update(entry, 0);
      });
      stopIfIdle();
    } else {
      for (const entry of entries) {
        if (!entry.held) continue;
        entry.held = false;
        entry.fresh = true;
      }
      if (needsTick()) scheduler.request(tick, 'update');
    }
    if (failure) throw failure.error;
  }

  function onMotionChange(): void {
    applyMotion();
  }

  return {
    get reducedMotion() {
      return isReduced();
    },
    setReducedMotion(value) {
      // Looked up before the change, so that `applied` still holds the old value.
      motionQuery();
      host = value;
      applyMotion();
    },
    get speed() {
      return speed;
    },
    setSpeed(value) {
      if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`Animation speed must be 0 or more, not ${value}.`);
      }
      speed = value;
      if (speed === 0) stop();
      else if (needsTick()) scheduler.request(tick, 'update');
    },
    play(playOptions) {
      const { duration = DEFAULT_DURATION, delay = 0, repeat = 1, target, channel = 'default' } = playOptions;
      if (!Number.isFinite(duration) || duration < 0) {
        throw new RangeError(`Animation duration must be 0 or more, not ${duration}.`);
      }
      if (!Number.isFinite(delay) || delay < 0) {
        throw new RangeError(`Animation delay must be 0 or more, not ${delay}.`);
      }
      if (repeat !== Infinity && (!Number.isInteger(repeat) || repeat < 1)) {
        throw new RangeError(`Animation repeat must be a whole number of at least 1 or Infinity, not ${repeat}.`);
      }
      if (duration === 0 && repeat === Infinity) throw new RangeError('A looping animation needs a duration.');

      motionQuery();
      const reduced = isReduced();
      let resolve!: (end: AnimationEnd) => void;
      const finished = new Promise<AnimationEnd>((done) => {
        resolve = done;
      });
      const entry: Entry = {
        // A copy, so that the caller reusing its object changes nothing.
        options: { ...playOptions },
        duration,
        repeat,
        channel,
        elapsed: -delay,
        fresh: true,
        held: false,
        progress: 0,
        done: false,
        resolve,
      };

      let replaced: Entry | undefined;
      if (target) {
        let channels = targets.get(target);
        if (!channels) targets.set(target, (channels = new Map()));
        replaced = channels.get(channel);
        channels.set(channel, entry);
      }

      const atOnce = destroyed || (duration === 0 && delay === 0) || (reduced && repeat !== Infinity);
      if (atOnce) entry.progress = endValue(entry);
      else {
        entries.push(entry);
        entry.held = reduced;
        if (needsTick()) scheduler.request(tick, 'update');
      }

      // A callback that throws must not leave the other steps undone, so the first error waits until they are.
      let failure: { error: unknown } | null = null;
      const attempt = (step: () => void): void => {
        try {
          step();
        } catch (error) {
          failure ??= { error };
        }
      };
      attempt(() => entry.options.onUpdate?.(entry.progress));
      const broken = failure !== null;
      attempt(() => replaced && end(replaced, 'replaced'));
      if (broken) attempt(() => end(entry, 'cancelled'));
      else if (atOnce) attempt(() => end(entry, 'finished'));
      if (failure) throw (failure as { error: unknown }).error;

      return {
        get progress() {
          return entry.progress;
        },
        get done() {
          return entry.done;
        },
        finished,
        finish() {
          try {
            finish(entry);
          } catch (error) {
            end(entry, 'cancelled');
            throw error;
          }
        },
        cancel: () => end(entry, 'cancelled'),
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      query?.removeEventListener('change', onMotionChange);
      const failure = each((entry) => end(entry, 'cancelled'));
      stop();
      if (failure) throw failure.error;
    },
  };
}

/** The animator everything shares. */
export const animations: Animator = createAnimator();
