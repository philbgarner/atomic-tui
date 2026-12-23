import { describe, expect, it, vi } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { createLayerStack } from '../buffer/layers';
import { createAttachments, type EffectTarget } from './attachments';
import type { EffectDef } from './effect';

const def = (name: string): EffectDef => ({
  name,
  glsl: 'vec4 effect(vec2 pos) { return picture(pos); }',
  params: { size: 1 },
});
const REGION = { x: 1, y: 2, cols: 3, rows: 4 };

function setup() {
  const changed = vi.fn();
  const stack = createLayerStack();
  const layer = stack.add(createBuffer(2, 2));
  const other = stack.add(createBuffer(2, 2));
  return { changed, stack, layer, other, attachments: createAttachments(changed) };
}
const names = (list: readonly { def: EffectDef }[]) => list.map((entry) => entry.def.name);

describe('the lists', () => {
  it('sort by target, in the order added, without disabled ones', () => {
    const { attachments, layer, other } = setup();
    attachments.add(def('a'), { layer });
    attachments.add(def('b'), 'screen');
    attachments.add(def('c'), REGION);
    const d = attachments.add(def('d'), { layer });
    attachments.add(def('e'), { layer: other });
    attachments.add(def('f'), { layer });
    expect(names(attachments.forLayer(layer))).toEqual(['a', 'd', 'f']);
    expect(names(attachments.forLayer(other))).toEqual(['e']);
    expect(names(attachments.regions())).toEqual(['c']);
    expect(names(attachments.screen())).toEqual(['b']);
    d.enabled = false;
    expect(names(attachments.forLayer(layer))).toEqual(['a', 'f']);
    d.enabled = true;
    expect(names(attachments.forLayer(layer))).toEqual(['a', 'd', 'f']);
  });

  it('floors a rectangle and refuses bad targets', () => {
    const { attachments, changed } = setup();
    attachments.add(def('a'), { x: 1.9, y: -0.5, cols: 3.7, rows: 4 });
    expect(attachments.regions()[0].target).toEqual({ x: 1, y: -1, cols: 3, rows: 4 });
    expect(() => attachments.add(def('b'), { ...REGION, cols: NaN })).toThrow(RangeError);
    expect(() => attachments.add(def('b'), 'window' as EffectTarget)).toThrow('"screen"');
    expect(() => attachments.add(def('b'), null as unknown as EffectTarget)).toThrow('"screen"');
    expect(attachments.regions()).toHaveLength(1);
    expect(changed).toHaveBeenCalledTimes(1);
  });
});

describe('a handle', () => {
  it('reports each real change once', () => {
    const { attachments, changed } = setup();
    const handle = attachments.add(def('a'), 'screen', { size: 2 });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(handle.params).toEqual({ size: 2 });
    handle.set({ size: 2 });
    handle.enabled = true;
    expect(changed).toHaveBeenCalledTimes(1);
    handle.set({ size: 3 });
    expect(handle.params).toEqual({ size: 3 });
    expect(changed).toHaveBeenCalledTimes(2);
    handle.enabled = false;
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('does nothing after it was removed', () => {
    const { attachments, changed } = setup();
    const handle = attachments.add(def('a'), 'screen');
    handle.remove();
    expect(attachments.screen()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(2);
    handle.remove();
    handle.set({ size: 9 });
    handle.enabled = false;
    expect(changed).toHaveBeenCalledTimes(2);
  });
});

describe('dropping', () => {
  it('drops only the effects of missing layers, silently', () => {
    const { attachments, changed, stack, layer, other } = setup();
    const gone = attachments.add(def('a'), { layer });
    attachments.add(def('b'), { layer: other });
    attachments.add(def('c'), REGION);
    attachments.add(def('d'), 'screen');
    stack.remove(layer);
    changed.mockClear();
    attachments.dropMissing(stack.layers);
    expect(attachments.forLayer(layer)).toEqual([]);
    expect(attachments.forLayer(other)).toHaveLength(1);
    expect(attachments.regions()).toHaveLength(1);
    expect(attachments.screen()).toHaveLength(1);
    gone.set({ size: 5 });
    gone.remove();
    attachments.clear();
    expect(attachments.forLayer(other)).toEqual([]);
    expect(attachments.regions()).toEqual([]);
    expect(attachments.screen()).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });
});
