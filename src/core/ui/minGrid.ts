import { computeGrid, deviceScale } from '../render/geometry';

export interface ScaleChoice {
  /** The preferred one. */
  scale: number;
  minCols?: number;
  minRows?: number;
  deviceWidth: number;
  deviceHeight: number;
  dpr: number;
}

/** The largest text scale, from the preferred one down to 1, at which the smallest grid the host needs still fits. */
export function chooseScale(choice: ScaleChoice): number {
  const { scale, minCols = 0, minRows = 0, deviceWidth, deviceHeight, dpr } = choice;
  if ((minCols <= 0 && minRows <= 0) || deviceWidth === 0 || deviceHeight === 0 || scale <= 1) return scale;
  for (let s = scale; s > 1; s = Math.ceil(s) - 1) {
    const grid = computeGrid(deviceWidth, deviceHeight, deviceScale(s, dpr));
    if (grid.cols >= minCols && grid.rows >= minRows) return s;
  }
  return 1;
}
