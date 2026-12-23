import { describe, expect, it } from 'vitest';
import type { ControlDef } from './control';
import { createNode } from './node';
import { keepParts, keptPart, part } from './parts';

const a: ControlDef<{ n?: number }> = { name: 'a' };
const b: ControlDef<{ n?: number }> = { name: 'b' };

describe('keepParts', () => {
  it('keeps and updates a part with the same key and definition', () => {
    const owner = createNode(a, {});
    const [one, two] = keepParts(owner, [part('1', a, { n: 1 }), part('2', a, { n: 2 })]);
    const again = keepParts(owner, [part('2', a, { n: 3 }), part('1', a, { n: 1 })]);
    expect(again).toEqual([two, one]);
    expect(again[0]).toBe(two);
    expect(two.props).toEqual({ n: 3 });
    expect(keptPart(owner, '1')).toBe(one);
  });

  it('makes a new one for another definition, and after a key was gone', () => {
    const owner = createNode(a, {});
    const [first] = keepParts(owner, [part('1', a, {})]);
    const [second] = keepParts(owner, [part('1', b, {})]);
    expect([second === first, second.def]).toEqual([false, b]);
    expect(keepParts(owner, [])).toEqual([]);
    expect(keptPart(owner, '1')).toBeNull();
    expect(keepParts(owner, [part('1', b, {})])[0]).not.toBe(second);
  });

  it('refuses a key used twice, changing nothing', () => {
    const owner = createNode(a, {});
    const [first] = keepParts(owner, [part('1', a, { n: 1 })]);
    expect(() => keepParts(owner, [part('1', a, { n: 2 }), part('1', a, {})])).toThrow('two parts with the key "1"');
    expect(first.props).toEqual({ n: 1 });
    expect(keptPart(owner, '1')).toBe(first);
  });
});
