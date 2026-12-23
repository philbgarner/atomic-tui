import { frames, type FrameScheduler, type FrameTask } from 'atomic-tui';

/** The shared scheduler, counting the draw tasks it runs. */
export function countDraws(onDraw: () => void): FrameScheduler {
  const wrapped = new Map<FrameTask, FrameTask>();
  return {
    request(task, phase) {
      if (phase !== 'draw') return frames.request(task, phase);
      let counted = wrapped.get(task);
      if (!counted) {
        counted = (time) => {
          onDraw();
          task(time);
        };
        wrapped.set(task, counted);
      }
      frames.request(counted, phase);
    },
    cancel: (task) => frames.cancel(wrapped.get(task) ?? task),
    flush: (time) => frames.flush(time),
  };
}
