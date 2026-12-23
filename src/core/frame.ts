export type FrameTask = (time: number) => void;
/** Run in this order: `update` moves animations on, `paint` writes cells, `draw` is the GPU. */
export type FramePhase = 'update' | 'paint' | 'draw';

export interface FrameScheduler {
  /** Run `task` once, in the next frame. Asking again before then changes nothing. Default phase: `update`. */
  request(task: FrameTask, phase?: FramePhase): void;
  /** Drop `task` from every phase. */
  cancel(task: FrameTask): void;
  /** Run the frame now. Does nothing when called from a task. Default time: `performance.now()`. */
  flush(time?: number): void;
}

/** Where frames come from; the browser's `requestAnimationFrame` by default. */
export interface FrameSource {
  request(callback: (time: number) => void): number;
  cancel(handle: number): void;
}

const PHASES = ['update', 'paint', 'draw'] as const;

// Called inside functions, never at import, so this module loads in Node.
const browserSource: FrameSource = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
};

export function createFrameScheduler(source: FrameSource = browserSource): FrameScheduler {
  const waiting: Record<FramePhase, Set<FrameTask>> = { update: new Set(), paint: new Set(), draw: new Set() };
  /** The tasks of the phase that is running now. */
  let batch = new Set<FrameTask>();
  let handle: number | null = null;
  let running = false;

  const isIdle = (): boolean => PHASES.every((phase) => waiting[phase].size === 0);
  const ask = (): void => {
    if (!running && handle === null) handle = source.request(run);
  };
  const drop = (): void => {
    if (handle === null) return;
    source.cancel(handle);
    handle = null;
  };

  function run(time: number): void {
    handle = null;
    running = true;
    const errors: unknown[] = [];
    for (const phase of PHASES) {
      // Requests made from here on for this phase go into the new set, so they wait for the next frame.
      batch = waiting[phase];
      waiting[phase] = new Set();
      // A task cancelled meanwhile is deleted from `batch`, and the loop then never reaches it.
      for (const task of batch) {
        try {
          task(time);
        } catch (error) {
          errors.push(error);
        }
      }
    }
    batch = new Set();
    running = false;
    if (!isIdle()) ask();
    if (errors.length > 0) throw errors[0];
  }

  return {
    request(task, phase = 'update') {
      waiting[phase].add(task);
      ask();
    },
    cancel(task) {
      batch.delete(task);
      for (const phase of PHASES) waiting[phase].delete(task);
      if (!running && isIdle()) drop();
    },
    flush(time = performance.now()) {
      if (running) return;
      drop();
      run(time);
    },
  };
}

/** The scheduler everything shares, so that one frame serves the whole page. */
export const frames: FrameScheduler = createFrameScheduler();
