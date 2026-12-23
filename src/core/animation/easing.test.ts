import { describe, expect, it } from 'vitest';
import { easeIn, easeInOut, easeOut, linear, steps } from './easing';

describe('easing', () => {
  it.each([
    ['linear', linear, 0.25, 0.25],
    ['easeIn', easeIn, 0.5, 0.25],
    ['easeOut', easeOut, 0.5, 0.75],
    ['easeInOut low', easeInOut, 0.25, 0.125],
    ['easeInOut high', easeInOut, 0.75, 0.875],
    ['steps(4)', steps(4), 0.5, 0.5],
  ])('%s runs from 0 to 1', (_name, ease, t, value) => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(t)).toBe(value);
  });

  it('steps in equal jumps', () => {
    expect([0.24, 0.25, 0.99, 1].map(steps(4))).toEqual([0, 0.25, 0.75, 1]);
  });

  it('rejects a bad step count', () => {
    expect(() => steps(0)).toThrow(RangeError);
    expect(() => steps(1.5)).toThrow(RangeError);
  });
});
