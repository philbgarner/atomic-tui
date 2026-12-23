import { describe, expect, it } from 'vitest';
import { defineEffect, effectFragment, effectMargin, mergeParams, uniformValue, type EffectDef } from './effect';

const GLSL = 'vec4 effect(vec2 pos) { return picture(pos); }';
const make = (def: Partial<EffectDef> = {}): EffectDef => ({ name: 'test', glsl: GLSL, ...def });

describe('uniformValue', () => {
  it('converts every kind of value', () => {
    expect(uniformValue(2.5)).toEqual([2.5]);
    expect(uniformValue('#ff000080')).toEqual([1, 0, 0, 128 / 255]);
    expect(uniformValue([1, 2])).toEqual([1, 2]);
    expect(uniformValue([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
  });

  it('copies an array', () => {
    const value = [1, 2, 3];
    expect(uniformValue(value)).not.toBe(value);
  });

  it('throws for numbers that are not finite and for other lengths', () => {
    for (const bad of [NaN, Infinity, [1, NaN], [1], [], [1, 2, 3, 4, 5]]) {
      expect(() => uniformValue(bad)).toThrow(RangeError);
    }
    expect(() => uniformValue(null as unknown as number)).toThrow(RangeError);
    expect(() => uniformValue('red')).toThrow('Invalid colour');
  });
});

describe('defineEffect', () => {
  it('gives the same object back', () => {
    const def = make({ params: { strength: 1, constructor: 2 } });
    expect(defineEffect(def)).toBe(def);
  });

  it('throws for a bad or reserved setting name, naming the effect', () => {
    for (const name of ['Strength', 'u_time', '1st', 'a-b', '', 'picture', 'main', 'gridColour']) {
      expect(() => defineEffect(make({ params: { [name]: 1 } })), name).toThrow('"test"');
    }
  });

  it('throws without an effect function', () => {
    expect(() => defineEffect(make({ glsl: 'vec4 effects(vec2 pos) {}' }))).toThrow('"test"');
    expect(() => defineEffect(make({ glsl: 'float effect(vec2 pos) {}' }))).toThrow('"test"');
    expect(() => defineEffect(make({ glsl: 'vec4  effect (vec2 pos) {}' }))).not.toThrow();
  });

  it('throws for a bad default', () => {
    expect(() => defineEffect(make({ params: { size: NaN } }))).toThrow(RangeError);
    expect(() => defineEffect(make({ params: { size: [1, 2, 3, 4, 5] } }))).toThrow(RangeError);
  });
});

describe('mergeParams', () => {
  const def = make({ params: { size: 1, tint: '#ff0000', shift: [1, 2] } });
  const defaults = def.params!;

  it('changes only the given settings and never the defaults', () => {
    const merged = mergeParams(def, defaults, { size: 3, shift: undefined as unknown as number });
    expect(merged).toEqual({ size: 3, tint: '#ff0000', shift: [1, 2] });
    expect(defaults).toEqual({ size: 1, tint: '#ff0000', shift: [1, 2] });
  });

  it('returns the current object when every value is equal', () => {
    expect(mergeParams(def, defaults, {})).toBe(defaults);
    expect(mergeParams(def, defaults, { size: 1, tint: '#F00', shift: [1, 2] })).toBe(defaults);
  });

  it('keeps its own copy of an array', () => {
    const shift = [5, 6];
    const merged = mergeParams(def, defaults, { shift });
    shift[0] = 9;
    expect(merged.shift).toEqual([5, 6]);
    expect(mergeParams(def, merged, { shift })).not.toBe(merged);
  });

  it('throws for an unknown setting and for another kind of value', () => {
    expect(() => mergeParams(def, defaults, { other: 1 })).toThrow('no setting "other"');
    expect(() => mergeParams(def, defaults, { constructor: 1 })).toThrow('no setting "constructor"');
    expect(() => mergeParams(def, defaults, { size: [1, 2] })).toThrow('"size"');
    expect(() => mergeParams(def, defaults, { tint: 1 })).toThrow('"tint"');
    expect(() => mergeParams(def, defaults, { size: NaN })).toThrow(RangeError);
  });
});

describe('effectMargin', () => {
  it('takes a number or a function, rounded up', () => {
    expect(effectMargin(make(), {})).toBe(0);
    expect(effectMargin(make({ margin: 2.2 }), {})).toBe(3);
    expect(effectMargin(make({ margin: (params) => Number(params.size) * 2 }), { size: 4 })).toBe(8);
  });

  it('keeps it between 0 and 64', () => {
    for (const [margin, expected] of [[-3, 0], [NaN, 0], [Infinity, 0], [65, 64]]) {
      expect(effectMargin(make({ margin }), {})).toBe(expected);
    }
  });
});

describe('effectFragment', () => {
  it('starts with the version, declares each setting and numbers lines from the author’s own', () => {
    const source = effectFragment(make({ params: { a: 1, b: [1, 2], c: [1, 2, 3], d: '#fff' } }));
    expect(source.startsWith('#version 300 es')).toBe(true);
    for (const line of ['uniform float a;', 'uniform vec2 b;', 'uniform vec3 c;', 'uniform vec4 d;']) {
      expect(source).toContain(`\n${line}\n`);
    }
    expect(source).toContain(`\n#line 1\n${GLSL}\n`);
  });
});
