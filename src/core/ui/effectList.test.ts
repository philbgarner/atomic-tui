import { describe, expect, it, vi } from 'vitest';
import type { EffectDef, EffectParams } from '../effects/effect';
import { syncEffects } from './effectList';

const effect = (name: string): EffectDef => ({ name, glsl: 'vec4 effect(vec2 pos) { return picture(pos); }', params: { size: 1, speed: 2 } });
const [a, b] = [effect('a'), effect('b')];
function adder() {
  const log: string[] = [];
  const add = vi.fn((def: EffectDef, params: EffectParams) => {
    log.push(`+${def.name}`);
    return { params, enabled: true, set: vi.fn(), remove: () => void log.push(`-${def.name}`) };
  });
  return { log, add };
}

describe('syncEffects', () => {
  it('sets the full params of the same list', () => {
    const { add, log } = adder();
    const active = syncEffects([], [a, { effect: b, params: { size: 5 }, enabled: false }], add);
    expect(add.mock.calls.map((call) => call[1])).toEqual([{ size: 1, speed: 2 }, { size: 5, speed: 2 }]);
    expect(active.map(({ handle }) => handle.enabled)).toEqual([true, false]);
    const next = syncEffects(active, [{ effect: a, params: { speed: 9 } }, b], add);
    expect(next).toBe(active);
    expect(active[0].handle.set).toHaveBeenCalledWith({ size: 1, speed: 9 });
    // Left out: back to its default.
    expect(active[1].handle.set).toHaveBeenCalledWith({ size: 1, speed: 2 });
    expect(active[1].handle.enabled).toBe(true);
    expect(log).toEqual(['+a', '+b']);
  });

  it('makes a changed list anew', () => {
    const { add, log } = adder();
    const active = syncEffects([], [a, b], add);
    log.length = 0;
    const next = syncEffects(active, [b, a], add);
    expect(next.map(({ def }) => def)).toEqual([b, a]);
    expect(log.sort()).toEqual(['+a', '+b', '-a', '-b']);
    expect(syncEffects(next, [], add)).toEqual([]);
  });

  it('keeps the old list when a new effect fails', () => {
    const { add, log } = adder();
    const active = syncEffects([], [a], add);
    add.mockImplementationOnce(add.getMockImplementation()!).mockImplementationOnce(() => {
      throw new Error('GLSL');
    });
    log.length = 0;
    expect(() => syncEffects(active, [b, a], add)).toThrow('GLSL');
    expect(log).toEqual(['+b', '-b']);
  });
});
