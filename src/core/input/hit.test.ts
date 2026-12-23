import { describe, expect, it } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { column } from '../controls/containers';
import type { ControlDef } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { hitUi, isWithin, nodeArea, nodeOrigin } from './hit';

const box: ControlDef = { name: 'box', content: () => ({ direction: 'column', insets: { top: 1, left: 1 } }) };
const floating: ControlDef = { ...box, name: 'floating', layer: 100 };

/** `back` fills the top left 6 x 3; `front` floats over its right part. */
function setup() {
  const inner = createNode(box, { width: 2, height: 1 });
  const front = createNode(floating, { x: 4, y: 0, width: 4, height: 3 });
  front.setChildren([inner]);
  const back = createNode(box, { width: 6, height: 3 });
  const t = testControl(column, {}, { children: [back, front] });
  const hit = (col: number, row: number): UiNode | null | undefined => hitUi(t.layers, t.ui, col, row)?.node;
  return { ...t, inner, front, back, hit };
}

describe('hitUi', () => {
  it('takes the front layer, and what covers its gaps', () => {
    const { hit, front, back, inner } = setup();
    expect([hit(0, 0), hit(4, 0), hit(5, 1), hit(7, 2)]).toEqual([back, front, inner, front]);
    expect(hit(10, 4)).toBeUndefined();
    expect(hit(-1, 0)).toBeUndefined();
  });

  it('skips layers that cannot be seen', () => {
    const { hit, front, back } = setup();
    front.layer!.set({ visible: false });
    expect(hit(4, 0)).toBe(back);
    front.layer!.set({ visible: true, opacity: 0 });
    expect(hit(4, 0)).toBe(back);
  });

  it('gives no node for a solid cell that no control drew', () => {
    const { layers, hit } = setup();
    const buffer = createBuffer(2, 1);
    buffer.put(0, 0, '#');
    const layer = layers.add(buffer, { order: 500 });
    expect(hit(0, 0)).toBeNull();
    expect(hit(1, 0)?.def.name).toBe('box');
    layers.remove(layer);
  });
});

it('finds where a node is now', () => {
  const { front, inner, back, hit } = setup();
  expect(nodeOrigin(inner)).toEqual({ x: 5, y: 1 });
  front.layer!.set({ x: 10, y: 2 });
  expect(nodeArea(inner)).toEqual({ x: 11, y: 3, cols: 2, rows: 1 });
  expect(hit(11, 3)).toBe(inner);
  expect(nodeOrigin(back)).toEqual({ x: 0, y: 0 });
  expect(nodeOrigin(createNode(box, {}))).toEqual({ x: 0, y: 0 });
});

it('knows what is within what', () => {
  const { front, inner, back } = setup();
  expect([isWithin(inner, front), isWithin(front, front), isWithin(front, inner), isWithin(back, front), isWithin(null, front)]).toEqual([
    true, true, false, false, false,
  ]);
});
