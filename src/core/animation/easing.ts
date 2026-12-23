/** Maps 0-1 to a progress; must give 0 at 0 and 1 at 1. */
export type Easing = (t: number) => number;

export const linear: Easing = (t) => t;
export const easeIn: Easing = (t) => t * t;
export const easeOut: Easing = (t) => 1 - (1 - t) * (1 - t);
export const easeInOut: Easing = (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

/** `count` equal jumps instead of a smooth change. */
export function steps(count: number): Easing {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError(`steps() needs a whole number of at least 1, not ${count}.`);
  }
  return (t) => (t >= 1 ? 1 : Math.floor(t * count) / count);
}
