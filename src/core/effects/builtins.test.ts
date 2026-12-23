import { describe, expect, it } from 'vitest';
import { crt, dissolve, glow, wave } from './builtins';
import { defineEffect, effectMargin } from './effect';

const ALL = [crt, glow, wave, dissolve];

describe('the ready-made effects', () => {
  it('are valid', () => {
    for (const def of ALL) expect(defineEffect(def)).toBe(def);
    expect(ALL.map(({ name }) => name)).toEqual(['crt', 'glow', 'wave', 'dissolve']);
  });

  it('have margins that follow their settings', () => {
    expect(effectMargin(glow, glow.params!)).toBe(6);
    expect(effectMargin(glow, { ...glow.params, radius: 9 })).toBe(10);
    expect(effectMargin(wave, wave.params!)).toBe(2);
    expect(effectMargin(wave, { ...wave.params, amplitude: -5 })).toBe(5);
    expect(effectMargin(crt, crt.params!)).toBe(0);
    expect(effectMargin(dissolve, dissolve.params!)).toBe(0);
  });

  it('are still, except wave', () => {
    expect(ALL.filter(({ animated }) => animated)).toEqual([wave]);
  });
});
