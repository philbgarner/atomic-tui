import { describe, expect, it } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { barHalves, fraction, paintBarCells } from './barCells';

const F = 0x00ff00ff;
const T = 0xffffffff;
const E = 0x202020ff;

it('fraction', () => {
  expect([fraction(5, 10), fraction(-1, 10), fraction(11, 10), fraction(Infinity, 10)]).toEqual([0.5, 0, 1, 1]);
  expect([fraction(NaN, 10), fraction(5, 0), fraction(5, -1), fraction(5, NaN), fraction(5, Infinity)]).toEqual([0, 0, 0, 0, 0]);
});

it('barHalves rounds, but never to empty or full', () => {
  expect([barHalves(0, 10), barHalves(0.5, 10), barHalves(0.52, 10), barHalves(0.53, 10), barHalves(1, 10)]).toEqual([0, 10, 10, 11, 20]);
  expect([barHalves(0.001, 10), barHalves(0.999, 10), barHalves(0.5, 0), barHalves(1, -2)]).toEqual([1, 19, 0, 0]);
});

describe('paintBarCells', () => {
  function paint(fill: number, trail: number, direction: 'right' | 'up' = 'right', thickness = 1) {
    const buffer = createBuffer(5, 5);
    paintBarCells(buffer, {
      x: 1, y: 1, length: 3, thickness, direction, fill, trail, colors: { fill: F, trail: T, track: E }, halfAcross: '▌', halfUp: '▄',
    });
    return (x: number, y: number) => {
      const { glyph, fg, bg, solid } = buffer.get(x, y)!;
      return !solid ? null : glyph === 32 ? bg : [String.fromCharCode(glyph), fg, bg];
    };
  }

  it('whole cells, and halves between any two colours', () => {
    const whole = paint(2, 4);
    expect([0, 1, 2, 3, 4].map((x) => whole(x, 1))).toEqual([null, F, T, E, null]);
    const halves = paint(1, 3);
    expect([1, 2, 3].map((x) => halves(x, 1))).toEqual([['▌', F, T], ['▌', T, E], E]);
    expect(paint(3, 0)(2, 1)).toEqual(['▌', F, E]);
    expect(halves(1, 2)).toBeNull();
  });

  it('upwards, from the bottom', () => {
    const at = paint(3, 5, 'up');
    expect([1, 2, 3].map((y) => at(1, y))).toEqual([['▄', T, E], ['▄', F, T], F]);
  });

  it('with a thickness', () => {
    const across = paint(1, 1, 'right', 2);
    expect([across(1, 1), across(1, 2), across(1, 3)]).toEqual([['▌', F, E], ['▌', F, E], null]);
    const up = paint(1, 1, 'up', 2);
    expect([up(1, 3), up(2, 3), up(3, 3)]).toEqual([['▄', F, E], ['▄', F, E], null]);
  });
});
