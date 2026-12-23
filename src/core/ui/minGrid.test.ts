import { expect, it } from 'vitest';
import { chooseScale, type ScaleChoice } from './minGrid';

const choose = (deviceWidth: number, deviceHeight: number, more: Partial<ScaleChoice> = {}) =>
  chooseScale({ scale: 2, minCols: 80, minRows: 25, deviceWidth, deviceHeight, dpr: 1, ...more });

it('keeps the preferred scale unless the grid does not fit', () => {
  expect(choose(100, 100, { minCols: undefined, minRows: undefined })).toBe(2);
  expect(choose(1366, 768)).toBe(1);
  expect(choose(1920, 1080)).toBe(2);
  expect(choose(100, 100)).toBe(1);
  expect(choose(1920, 1080, { scale: 3 })).toBe(2);
  expect(choose(1920, 1080, { scale: 2.5 })).toBe(2);
  expect(choose(0, 0)).toBe(2);
  expect(choose(100, 100, { scale: 0.5 })).toBe(0.5);
  // On a dense screen, the same scale takes twice the device pixels.
  expect(choose(1920, 1080, { dpr: 2 })).toBe(1);
  expect(choose(1366, 768, { minCols: undefined, minRows: 20 })).toBe(2);
});
