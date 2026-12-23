import { describe, expect, it, vi } from 'vitest';
import { createBuffer } from './buffer';
import { createLayerStack } from './layers';

const full = () => {
  const buffer = createBuffer(3, 2);
  buffer.fill(0, 0, 3, 2, ' ');
  return buffer;
};

describe('layer properties', () => {
  it('has defaults, floors positions and clamps opacity', () => {
    const stack = createLayerStack();
    expect(stack.add(createBuffer(1, 1))).toMatchObject({
      x: 0, y: 0, offsetX: 0, offsetY: 0, order: 0, opacity: 1, visible: true,
    });
    const layer = stack.add(createBuffer(1, 1), { x: 2.7, y: -1.2, opacity: 4, order: undefined });
    expect(layer).toMatchObject({ x: 2, y: -2, opacity: 1, order: 0 });
  });

  it('rejects non-finite numbers without changing anything', () => {
    const stack = createLayerStack();
    expect(() => stack.add(createBuffer(1, 1), { x: NaN })).toThrow(RangeError);
    expect(stack.layers).toHaveLength(0);
    const layer = stack.add(createBuffer(1, 1));
    expect(() => layer.set({ x: 5, opacity: Infinity })).toThrow(RangeError);
    expect(layer.x).toBe(0);
    expect(stack.version).toBe(2);
  });
});

describe('order', () => {
  it('sorts by order and then by when added, and raises within a group', () => {
    const stack = createLayerStack();
    const top = stack.add(createBuffer(1, 1), { order: 1 });
    const a = stack.add(createBuffer(1, 1));
    const b = stack.add(createBuffer(1, 1));
    expect(stack.layers).toEqual([a, b, top]);
    const before = stack.layers;
    stack.raise(a);
    expect(stack.layers).toEqual([b, a, top]);
    expect(before).toEqual([a, b, top]);
    const version = stack.version;
    stack.raise(a);
    stack.raise(top);
    expect(stack.version).toBe(version);
    a.set({ order: 2 });
    expect(stack.layers).toEqual([b, top, a]);
  });
});

describe('notifications', () => {
  it('reports each change to the stack once', () => {
    const stack = createLayerStack();
    const listener = vi.fn();
    stack.subscribe(listener);
    const a = stack.add(createBuffer(1, 1));
    stack.add(createBuffer(1, 1));
    a.set({ x: 1, y: 1 });
    a.set({ x: 1, y: 1.5, visible: true });
    stack.raise(a);
    stack.remove(a);
    stack.remove(a);
    stack.raise(a);
    a.set({ x: 9 });
    expect(a.x).toBe(9);
    expect(listener.mock.calls).toEqual(Array(5).fill(['layers']));
    expect(stack.version).toBe(6);
  });

  it('reports cells only for visible layers, without a version step', () => {
    const stack = createLayerStack();
    const buffer = createBuffer(2, 2);
    const layer = stack.add(buffer);
    stack.add(buffer);
    const listener = vi.fn();
    const unsubscribe = stack.subscribe(listener);
    buffer.put(0, 0, 'a');
    expect(listener.mock.calls).toEqual([['cells'], ['cells']]);
    expect(stack.version).toBe(3);

    layer.set({ visible: false });
    listener.mockClear();
    buffer.put(0, 0, 'b');
    expect(listener.mock.calls).toEqual([['cells']]);

    stack.remove(stack.layers[1]);
    listener.mockClear();
    buffer.put(0, 0, 'c');
    expect(listener).not.toHaveBeenCalled();

    unsubscribe();
    unsubscribe();
    layer.set({ visible: true });
    expect(listener).not.toHaveBeenCalled();
  });

  it('leaves the buffer version alone when a layer moves', () => {
    const stack = createLayerStack();
    const buffer = full();
    stack.add(buffer).set({ x: 3, offsetX: -27 });
    expect(buffer.version).toBe(2);
  });
});

describe('hitTest', () => {
  it('takes the front layer and returns local coordinates, ignoring offsets', () => {
    const stack = createLayerStack();
    const back = stack.add(full(), { x: -1, y: -1 });
    const front = stack.add(full(), { offsetX: 100, offsetY: 100 });
    expect(stack.hitTest(1.5, 1.5)).toEqual({ layer: front, x: 1, y: 1 });
    expect(stack.hitTest(-1, -1)).toEqual({ layer: back, x: 0, y: 0 });
    expect(stack.hitTest(5, 5)).toBeNull();
  });

  it('falls through gaps, pass-through cells and unseen layers', () => {
    const stack = createLayerStack();
    const back = stack.add(full());
    const buffer = createBuffer(3, 2);
    const front = stack.add(buffer);
    expect(stack.hitTest(0, 0)!.layer).toBe(back);
    buffer.put(0, 0, 'a', { passThrough: true });
    expect(stack.hitTest(0, 0)!.layer).toBe(back);
    buffer.put(0, 0, 'a');
    expect(stack.hitTest(0, 0)!.layer).toBe(front);
    front.set({ visible: false });
    expect(stack.hitTest(0, 0)!.layer).toBe(back);
    front.set({ visible: true, opacity: 0 });
    expect(stack.hitTest(0, 0)!.layer).toBe(back);
  });
});
