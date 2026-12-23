import { describe, expect, it, vi } from 'vitest';
import { createTheme } from '../theme/theme';
import type { ControlDef } from './control';
import { NodeImpl, createNode, setInteraction, type NodeHost } from './node';
import type { Ui } from './ui';

const box: ControlDef = { name: 'box' };
const make = (def: ControlDef = box, props: object = {}) => createNode(def, props) as NodeImpl;
function hosted(node: NodeImpl, theme = createTheme()) {
  const host = { ui: { theme } as Ui, layoutChanged: vi.fn(), paintChanged: vi.fn(), failed: vi.fn() } satisfies NodeHost;
  node.host = host;
  node.dirty = false;
  return host;
}

describe('update', () => {
  it('ignores a new handler but keeps it', () => {
    const node = make(box, { onChange: () => 1, size: 1 });
    const host = hosted(node);
    const onChange = () => 2;
    node.update({ onChange, size: 1 });
    expect(node.dirty).toBe(false);
    expect(host.layoutChanged).not.toHaveBeenCalled();
    expect((node.props as { onChange: unknown }).onChange).toBe(onChange);
  });

  it('reports the oldest props of several updates', () => {
    const node = make(box, { size: 1 });
    const host = hosted(node);
    node.update({ size: 2 });
    node.update({ size: 3, extra: true });
    node.update({});
    expect(node.dirty).toBe(true);
    expect(host.layoutChanged).toHaveBeenCalledTimes(3);
    expect(node.pendingPrevious).toEqual({ size: 1 });
  });

  it('fills in the defaults', () => {
    const node = make({ name: 'wide', defaults: { width: 'fill', height: 2 } }, { height: 3, width: undefined });
    expect(node.props).toEqual({ width: 'fill', height: 3 });
    node.update({});
    expect(node.props).toEqual({ width: 'fill', height: 2 });
  });

  it('refuses props that layout cannot use', () => {
    for (const props of [{ width: NaN }, { height: '50' }, { x: Infinity }, { at: 'middle' }, { alignSelf: null }, { maxWidth: NaN }, { layer: NaN }]) {
      expect(() => make(box, props), JSON.stringify(props)).toThrow('Control "box"');
    }
    const node = make(box, { width: 1 });
    expect(() => node.update({ width: '1' })).toThrow('"1"');
    expect(node.props).toEqual({ width: 1 });
    expect(() => make(box, { width: '12.5%', maxWidth: Infinity })).not.toThrow();
  });
});

describe('setChildren', () => {
  it('moves a child from its old parent', () => {
    const [a, b, child] = [make(), make(), make()];
    a.setChildren([child]);
    const [hostA, hostB] = [hosted(a), hosted(b)];
    b.setChildren([child]);
    expect(a.children).toEqual([]);
    expect(child.parent).toBe(b);
    expect(hostA.layoutChanged).toHaveBeenCalled();
    expect(hostB.layoutChanged).toHaveBeenCalledTimes(1);
    b.setChildren([child]);
    expect(hostB.layoutChanged).toHaveBeenCalledTimes(1);
    b.setChildren([]);
    expect(child.parent).toBeNull();
  });

  it('refuses duplicates and cycles, changing nothing', () => {
    const [a, b, c] = [make(), make(), make()];
    a.setChildren([b]);
    b.setChildren([c]);
    expect(() => c.setChildren([a])).toThrow('inside itself');
    expect(() => c.setChildren([c])).toThrow('inside itself');
    expect(() => a.setChildren([c, c])).toThrow('twice');
    expect(() => a.setChildren([{} as NodeImpl])).toThrow('createNode');
    expect([a.children, b.children, c.children]).toEqual([[b], [c], []]);
  });
});

describe('state', () => {
  it('is replaced, and only when something differs', () => {
    const init = vi.fn(() => ({ n: 1, m: 1 }));
    const node = make({ name: 'counter', init });
    const host = hosted(node);
    const first = node.state;
    node.view.setState({ n: 1 });
    expect(host.layoutChanged).not.toHaveBeenCalled();
    node.view.setState({ n: 2 });
    expect(node.state).toEqual({ n: 2, m: 1 });
    expect(first).toEqual({ n: 1, m: 1 });
    expect(init).toHaveBeenCalledTimes(1);
  });
});

describe('style', () => {
  const def: ControlDef = { name: 'constructor', style: ({ colors }) => ({ a: colors.accent, b: 1, c: 1 }) };
  it('goes from the theme to the prop', () => {
    const node = make(def, { style: { c: 3, b: undefined } });
    expect(node.view.style).toEqual({ a: 0xffb000ff, b: 1, c: 3 });
    hosted(node, createTheme({ colors: { accent: '#000001' }, controls: { constructor: { b: 2, c: 2 } } }));
    expect(node.view.style).toEqual({ a: 0x000001ff, b: 2, c: 3 });
    expect(node.view.style).toBe(node.view.style);
    node.update({ style: { a: 9 } });
    expect(node.view.style).toEqual({ a: 9, b: 2, c: 2 });
  });
});

describe('interaction', () => {
  it('repaints when it changes, and is off while disabled', () => {
    const node = make();
    const parent = make();
    parent.setChildren([node]);
    const host = hosted(node);
    setInteraction(node, { hovered: true });
    setInteraction(node, { hovered: true });
    expect(host.paintChanged).toHaveBeenCalledTimes(1);
    expect([node.view.hovered, node.view.disabled]).toEqual([true, false]);
    parent.update({ disabled: true });
    expect([node.view.hovered, node.view.disabled, node.disabled]).toEqual([false, true, true]);
  });
});

it('reports a bad place from placeFloat and does without it', () => {
  const size = { cols: 1, rows: 1 };
  expect(make().placeFloat(size, size)).toBeNull();
  const node = make({ name: 'lost', layer: 1, placeFloat: () => ({ x: NaN, y: 0 }) });
  const host = hosted(node);
  expect(node.placeFloat(size, size)).toBeNull();
  expect(host.failed).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('"lost"') }));
});

describe('parts', () => {
  const lead: ControlDef = { name: 'lead', lead: true };

  it('are around the children it was given, which can be changed alone', () => {
    const [owner, first, last, a, b] = [make(), make(lead), make(), make(), make()];
    owner.setChildren([a]);
    expect(owner.setParts([last, first])).toBe(true);
    expect(owner.children).toEqual([first, a, last]);
    owner.setChildren([b]);
    expect(owner.children).toEqual([first, b, last]);
    expect([first.parent, first.partOf, b.partOf, a.parent]).toEqual([owner, owner, null, null]);
    expect(owner.setParts([last, first])).toBe(false);
    // One of its children moves away.
    make().setChildren([b]);
    expect(owner.children).toEqual([first, last]);
  });

  it('let go of a part that is gone', () => {
    const [owner, one, two] = [make(), make(), make()];
    owner.setParts([one, two]);
    owner.setParts([two]);
    expect([one.parent, one.partOf, two.parent]).toEqual([null, null, owner]);
    expect(owner.children).toEqual([two]);
  });

  it('cannot be given away or taken from another', () => {
    const [owner, other, one] = [make(), make(), make()];
    owner.setParts([one]);
    expect(() => other.setChildren([one])).toThrow('is a part of');
    expect(() => owner.setChildren([one])).toThrow('is a part of');
    expect(() => other.setParts([one])).toThrow('already inside');
    expect(() => other.setParts([other])).toThrow('part of itself');
    const fresh = make();
    expect(() => other.setParts([fresh, fresh])).toThrow('twice');
    expect([other.children, fresh.parent, one.parent]).toEqual([[], null, owner]);
  });
});
