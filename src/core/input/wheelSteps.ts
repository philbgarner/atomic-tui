/** Adds up small wheel movements, as from a touchpad, to whole cells. */
export interface WheelSteps {
  /** `time` in ms. Returns the whole cells to scroll now. */
  add(cols: number, rows: number, time: number): { cols: number; rows: number };
  reset(): void;
}

/** After a pause this long, in ms, the part of a cell that is left no longer counts. */
const PAUSE = 300;

export function createWheelSteps(): WheelSteps {
  let restCols = 0;
  let restRows = 0;
  let last = -Infinity;

  const step = (rest: number, change: number): { whole: number; rest: number } => {
    const sum = (rest * change < 0 ? 0 : rest) + change;
    const whole = Math.trunc(sum) || 0; // never -0
    return { whole, rest: sum - whole };
  };
  const reset = (): void => {
    restCols = restRows = 0;
  };

  return {
    add(cols, rows, time) {
      if (time - last > PAUSE) reset();
      last = time;
      const x = step(restCols, cols);
      const y = step(restRows, rows);
      restCols = x.rest;
      restRows = y.rest;
      return { cols: x.whole, rows: y.whole };
    },
    reset,
  };
}
