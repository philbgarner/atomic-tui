import { expect, it } from 'vitest';
import { createWheelSteps } from './wheelSteps';

it('adds up to whole cells on both axes', () => {
  const wheel = createWheelSteps();
  expect([0, 10, 20].map((time) => wheel.add(0, 0.4, time).rows)).toEqual([0, 0, 1]);
  expect(wheel.add(-2.5, 3.9, 30)).toEqual({ cols: -2, rows: 4 });
});

it('drops the rest on a turn, after a pause and on reset', () => {
  const wheel = createWheelSteps();
  wheel.add(0, 0.9, 0);
  const turned = wheel.add(0, -0.5, 10);
  expect(turned).toStrictEqual({ cols: 0, rows: 0 }); // toStrictEqual tells -0 from 0
  expect(wheel.add(0, -0.5, 310)).toEqual({ cols: 0, rows: -1 });
  wheel.add(0, 0.9, 320);
  expect(wheel.add(0, 0.9, 621).rows).toBe(0);
  wheel.reset();
  expect(wheel.add(0, 0.2, 622).rows).toBe(0);
});
