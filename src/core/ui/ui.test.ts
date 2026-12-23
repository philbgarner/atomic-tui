import { describe, expect, it, vi } from 'vitest';
import { createAnimator } from '../animation/animator';
import { moveLayer } from '../animation/layerMotion';
import { createBuffer, type CellPainter } from '../buffer/buffer';
import { createLayerStack, type Layer } from '../buffer/layers';
import { column, stack } from '../controls/containers';
import { text } from '../controls/text';
import { wave } from '../effects/builtins';
import { createTheme } from '../theme/theme';
import type { ControlDef, ControlView } from './control';
import { createNode, setInteraction, type UiNode } from './node';
import { fakeRenderer, manualFrames } from './testControl';
import { createUi } from './ui';

function setup(cols = 20, rows = 6) {
  const renderer = fakeRenderer(cols, rows);
  const manual = manualFrames();
  const layers = createLayerStack();
  const animator = createAnimator({ scheduler: manual.scheduler, motionQuery: null });
  const ui = createUi({ renderer, layers, scheduler: manual.scheduler, animator });
  const show = (...nodes: UiNode[]) => {
    ui.root.setChildren(nodes);
    manual.frame();
  };
  const lines = (layer: Layer | null = ui.root.layer) => layer!.buffer.toText().split('\n').map((line) => line.trimEnd());
  return { ui, renderer, layers, animator, manual, frame: manual.frame, show, lines };
}

/** Fills itself with one letter. */
const fill: ControlDef<{ char: string }> = {
  name: 'fill',
  defaults: { width: 4, height: 2 },
  paint: (c, painter) => painter.fill(0, 0, c.cols, c.rows, c.props.char),
};
const panel: ControlDef<{ char: string }> = {
  ...fill, name: 'panel', layer: 100, content: () => ({ direction: 'stack' }),
};
const label = (value: string, props: object = {}) => createNode(text, { text: value, ...props });
const spied = (more: Partial<ControlDef<{ n?: number }, { s: number }>> = {}) => {
  const calls = { paint: vi.fn(), mounted: vi.fn(), left: vi.fn(), changed: vi.fn() };
  const def: ControlDef<{ n?: number }, { s: number }> = {
    name: 'spied',
    defaults: { width: 1, height: 1 },
    init: () => ({ s: 0 }),
    paint: () => void calls.paint(),
    mounted: () => {
      calls.mounted();
      return calls.left;
    },
    changed: (_c, previous) => void calls.changed(previous),
    ...more,
  };
  return { def, calls };
};

describe('the pass', () => {
  it('runs once for several changes, and not at all for none', () => {
    const { ui, manual, show, frame } = setup();
    const { def, calls } = spied();
    const node = createNode(def, { n: 1 });
    const updated = vi.fn();
    ui.afterUpdate(updated);
    show(node);
    expect(calls.paint).toHaveBeenCalledTimes(1);
    node.update({ n: 2 });
    node.update({ n: 3 });
    node.view.setState({ s: 1 });
    node.view.repaint();
    frame();
    expect(calls.paint).toHaveBeenCalledTimes(2);
    expect(calls.changed.mock.calls).toEqual([[expect.objectContaining({ n: 1 })]]);
    expect(updated).toHaveBeenCalledTimes(2);

    const { version } = ui.root.layer!.buffer;
    node.update({ n: 3 });
    node.view.setState({ s: 1 });
    expect(manual.waiting).toBe(false);
    frame();
    ui.flush();
    expect(ui.root.layer!.buffer.version).toBe(version);
    expect(updated).toHaveBeenCalledTimes(2);
  });

  it('lays out again without painting when nothing moved', () => {
    const { ui, show, frame } = setup();
    const { def, calls } = spied();
    show(createNode(def, {}));
    const { version } = ui.layers;
    ui.requestUpdate();
    frame();
    expect(calls.paint).toHaveBeenCalledTimes(1);
    expect(ui.layers.version).toBe(version);
  });

  it('calls mounted and its cleanup once', () => {
    const { ui, show, frame } = setup();
    const { def, calls } = spied();
    const node = createNode(def, {});
    show(node);
    expect(calls.mounted).toHaveBeenCalledTimes(1);
    ui.root.setChildren([]);
    ui.root.setChildren([node]);
    frame();
    expect([calls.mounted, calls.left].map((fn) => fn.mock.calls.length)).toEqual([1, 0]);
    setInteraction(node, { hovered: true });
    show();
    expect(calls.left).toHaveBeenCalledTimes(1);
    expect([node.view.ui, node.layer, node.shown, node.view.hovered]).toEqual([null, null, false, false]);
    show(node);
    expect(calls.mounted).toHaveBeenCalledTimes(2);
  });

  it('takes in what hooks change, also in other nodes', () => {
    const { ui, show, frame, lines, manual } = setup();
    const target = label('old');
    const late = spied();
    const lateNode = createNode(late.def, {});
    const { def } = spied({
      changed: () => target.update({ text: 'new' }),
      mounted: (c) => c.node.parent!.setChildren([...c.node.parent!.children, lateNode]),
    });
    const node = createNode(def, { width: 0 } as object);
    show(target, node);
    expect(late.calls.mounted).toHaveBeenCalledTimes(1);
    expect(late.calls.paint).toHaveBeenCalledTimes(1);
    node.update({ n: 2, width: 0 });
    frame();
    expect(lines()[0]).toBe('new');
    expect(manual.waiting).toBe(false);
    expect(ui.root.children).toHaveLength(3);
  });

  it('keeps a change made while painting for the next frame', () => {
    const { show, frame, manual } = setup();
    const paint = vi.fn((c: ControlView<object, { s: number }>) => {
      if (c.state.s === 0) c.setState({ s: 1 });
    });
    const { def } = spied({ paint });
    show(createNode(def, {}));
    expect(manual.waiting).toBe(true);
    frame();
    expect(paint).toHaveBeenCalledTimes(2);
    expect(manual.waiting).toBe(false);
  });

  it('draws in the same frame what beforeUpdate brings', () => {
    const { ui, frame, lines } = setup();
    const off = ui.beforeUpdate(() => ui.root.setChildren([label('hello')]));
    frame();
    expect(lines()[0]).toBe('hello');
    off();
  });

  it('survives being destroyed from a hook', () => {
    const { ui, show, layers } = setup();
    const { def, calls } = spied({ paint: () => ui.destroy() });
    const after = vi.fn();
    ui.afterUpdate(after);
    show(createNode(def, {}));
    expect(layers.layers).toEqual([]);
    expect(calls.left).toHaveBeenCalledTimes(1);
    expect(after).not.toHaveBeenCalled();
  });

  it('moves a node to another UI without leaving traces', () => {
    const [one, two] = [setup(), setup()];
    const { def, calls } = spied();
    const node = createNode(def, {});
    one.show(node);
    two.show(node);
    one.frame();
    expect(node.view.ui).toBe(two.ui);
    expect(node.layer).toBe(two.ui.root.layer);
    expect([calls.mounted, calls.left].map((fn) => fn.mock.calls.length)).toEqual([2, 1]);
  });
});

describe('drawing', () => {
  it('clips to the parent, later siblings on top', () => {
    const { show, lines } = setup();
    const box = createNode(stack, { width: 5, height: 2 });
    box.setChildren([createNode(fill, { char: 'a', width: 9, height: 9 }), createNode(fill, { char: 'b', x: 3, y: 1 })]);
    show(box);
    expect(lines().slice(0, 3)).toEqual(['aaaaa', 'aaabb', '']);
  });

  it('repaints only the layer that changed', () => {
    const { show, frame } = setup();
    const [a, b] = [spied(), spied()];
    const [first, second] = [createNode(a.def, {}), createNode(b.def, { layer: true })];
    show(first, second);
    second.view.repaint();
    frame();
    expect([a.calls.paint.mock.calls.length, b.calls.paint.mock.calls.length]).toEqual([1, 2]);
    first.update({ n: 1 });
    frame();
    expect([a.calls.paint.mock.calls.length, b.calls.paint.mock.calls.length]).toEqual([2, 2]);
  });

  it('hides, shows and moves into and out of a layer', () => {
    const { ui, show, frame, lines, layers } = setup();
    const [a, b] = [label('aa'), label('bb', { y: 1 })];
    show(a, b);
    a.update({ text: 'aa', hidden: true });
    frame();
    expect([lines()[0], a.shown, a.layer]).toEqual(['', false, null]);
    a.update({ text: 'aa', layer: 5, x: 3 });
    frame();
    expect(layers.layers.map((layer) => [layer.order, layer.x, layer.buffer.toText()])).toEqual([
      [0, 0, ui.root.layer!.buffer.toText()], [5, 3, 'aa'],
    ]);
    expect(a.view.layer).toBe(layers.layers[1]);
    a.update({ text: 'aa' });
    frame();
    expect(layers.layers).toHaveLength(1);
    expect(lines().slice(0, 2)).toEqual(['aa', 'bb']);
  });

  it('repaints everything for another theme', () => {
    const { ui, show, frame } = setup();
    const [inner, own] = [label('a'), label('b', { layer: true })];
    show(inner, own);
    ui.setTheme(createTheme({ colors: { text: '#123456' } }));
    frame();
    expect([inner, own].map((node) => node.layer!.buffer.get(0, 0)!.fg)).toEqual([0x123456ff, 0x123456ff]);
  });

  it('paints a new grid before the listener returns', () => {
    const { ui, show, renderer, lines, manual } = setup();
    show(label('x', { at: 'bottom-right' }));
    renderer.resize(5, 2);
    expect(ui.root.layer!.buffer.cols).toBe(5);
    expect(lines()).toEqual(['', '    x']);
    expect(manual.waiting).toBe(false);
  });
});

describe('errors', () => {
  it('leaves the other controls drawn when one throws', () => {
    const { ui, frame, lines, manual } = setup();
    const boom = (message: string) => () => {
      throw new Error(message);
    };
    const bad = (more: Partial<ControlDef>) => createNode({ name: 'bad', ...more } as ControlDef, {});
    const after = vi.fn();
    ui.afterUpdate(after);
    const container = bad({ content: boom('content') });
    container.setChildren([label('lost')]);
    ui.root.setChildren([
      bad({ mounted: boom('first') }), bad({ measure: boom('measure') }), bad({ measure: () => ({ cols: NaN, rows: 1 }) }),
      container, bad({ defaults: { width: 1, height: 1 }, paint: boom('paint') }), bad({ visible: boom('visible') }), label('fine'),
    ]);
    expect(() => frame()).toThrow('first');
    expect(lines()[0]).toBe('fine');
    expect(after).toHaveBeenCalledTimes(1);
    // Reported once, not again every frame.
    expect(manual.waiting).toBe(false);
    frame();
  });

  it('throws in the next frame, not into a resize', () => {
    const { show, frame, renderer, lines } = setup();
    let broken = false;
    const def: ControlDef = {
      ...fill, name: 'broken', paint: () => {
        if (broken) throw new Error('paint');
      },
    };
    show(createNode(def, {}), label('ok', { x: 5 }));
    broken = true;
    renderer.resize(9, 3);
    expect(lines()[0]).toBe('     ok');
    expect(() => frame()).toThrow('paint');
    expect(() => frame()).not.toThrow();
  });

  it('goes on after a throwing listener, and drops only a layer that cannot be made', () => {
    const { ui, frame, lines, layers } = setup();
    const off = ui.beforeUpdate(() => {
      throw new Error('listener');
    });
    ui.root.setChildren([label('fine')]);
    expect(() => frame()).toThrow('listener');
    expect(lines()[0]).toBe('fine');
    off();
    const huge = createNode(fill, { char: 'x', layer: true, width: 1e9, height: 1e9 });
    ui.root.setChildren([label('still'), huge]);
    expect(() => frame()).toThrow();
    expect(lines()[0]).toBe('still');
    expect(huge.layer).toBeNull();
    huge.update({ char: 'x', layer: true });
    frame();
    expect(layers.layers).toHaveLength(2);
  });

  it('keeps the first error of a cleanup in destroy, and finishes', () => {
    const { ui, show, layers } = setup();
    const { def } = spied({
      mounted: () => () => {
        throw new Error('cleanup');
      },
    });
    show(createNode(def, {}));
    expect(() => ui.destroy()).toThrow('cleanup');
    expect(layers.layers).toEqual([]);
  });
});

describe('layers', () => {
  it('leaves a moved layer alone until the layout changes', () => {
    const { show, frame, animator } = setup();
    const node = createNode(panel, { char: 'a', x: 2, y: 1 });
    show(node);
    const layer = node.layer!;
    expect([layer.x, layer.y]).toEqual([2, 1]);
    moveLayer(layer, { x: 9 }, { duration: 0, animator });
    node.update({ char: 'b', x: 2, y: 1 });
    frame();
    expect([layer.x, layer.y, layer.buffer.toText()[0]]).toEqual([9, 1, 'b']);
    node.update({ char: 'b', x: 3, y: 1 });
    frame();
    expect([layer.x, layer.y]).toEqual([3, 1]);
  });

  it('never writes opacity, offsets or visible', () => {
    const { show, frame, renderer } = setup();
    const node = createNode(panel, { char: 'a' });
    show(node);
    const outside = { opacity: 0.5, offsetX: 3, offsetY: 4, visible: false };
    node.layer!.set(outside);
    node.update({ char: 'b', x: 1, layer: 7, width: 6 });
    frame();
    renderer.resize(30, 9);
    expect(node.layer).toMatchObject({ ...outside, x: 1, order: 7 });
    expect(node.layer!.buffer.cols).toBe(6);
  });

  it('puts later floating controls in front, and raises them with their inner layers', () => {
    const { ui, show, frame, layers } = setup();
    const inner = label('i', { layer: true });
    const [a, b] = [createNode(panel, { char: 'a' }), createNode(panel, { char: 'b' })];
    a.setChildren([inner]);
    show(a, b);
    const order = () => layers.layers.map((layer) => [ui.root, a, b, inner].find((node) => node.layer === layer));
    expect(order()).toEqual([ui.root, a, inner, b]);
    ui.raise(inner);
    frame();
    expect(order()).toEqual([ui.root, b, a, inner]);

    // Hidden and shown again: in front.
    b.update({ char: 'b', hidden: true });
    frame();
    expect(order()).toEqual([ui.root, a, inner]);
    b.update({ char: 'b' });
    frame();
    expect(order()).toEqual([ui.root, a, inner, b]);
  });

  it('raises floating controls inside a floating one along', () => {
    const { ui, show, frame, layers } = setup();
    const [a, b, inA] = ['a', 'b', 'i'].map((char) => createNode(panel, { char }));
    a.setChildren([inA]);
    show(a, b);
    ui.raise(b);
    frame();
    ui.raise(a);
    frame();
    expect(layers.layers.slice(1)).toEqual([b.layer, a.layer, inA.layer]);
  });

  it('does nothing when it raises what is in front, or nothing that floats', () => {
    const { ui, show, frame, manual } = setup();
    const inner = label('i');
    const [a, b] = ['a', 'b'].map((char) => createNode(panel, { char }));
    b.setChildren([inner]);
    const flat = label('f');
    show(a, b, flat);
    ui.raise(b);
    ui.raise(inner);
    ui.raise(flat);
    expect(manual.waiting).toBe(false);
    ui.raise(a);
    expect(manual.waiting).toBe(true);
    frame();
  });

  it("leaves the host's layers alone when it swaps two of another order", () => {
    const { ui, show, frame, layers } = setup();
    const [a, b] = ['a', 'b'].map((char) => createNode(panel, { char }));
    show(a, b);
    const host = layers.add(createBuffer(2, 2));
    ui.raise(a);
    frame();
    expect(layers.layers).toEqual([ui.root.layer, host, b.layer, a.layer]);
  });

  it('takes layers inside a floating control along when its layer is animated', () => {
    const { ui, show, frame, layers } = setup();
    const inner = label('i', { layer: true, x: 1 });
    const node = createNode(panel, { char: 'a', x: 2, y: 1 });
    node.setChildren([inner]);
    show(node);
    node.layer!.set({ x: 8, offsetX: 3, opacity: 0.5, visible: false });
    expect(inner.layer).toMatchObject({ x: 9, y: 1, offsetX: 3, opacity: 0.5, visible: false });
    // One that comes later starts the same way.
    const late = label('l', { layer: true, y: 1 });
    node.setChildren([inner, late]);
    frame();
    expect(late.layer).toMatchObject({ x: 8, y: 2, offsetX: 3, opacity: 0.5, visible: false });
    node.layer!.set({ visible: true });
    inner.layer!.set({ opacity: 1 });
    node.update({ char: 'a', x: 4, y: 1 });
    frame();
    expect([node.layer!.x, inner.layer!.x, late.layer!.x, inner.layer!.opacity]).toEqual([4, 5, 4, 1]);
    const { version } = layers;
    ui.requestUpdate();
    frame();
    expect(layers.version).toBe(version);
  });

  it('puts a new layer inside right after an animation went where layout goes', () => {
    const { show, frame } = setup();
    const node = createNode(panel, { char: 'a', x: 2 });
    show(node);
    node.layer!.set({ x: 7 });
    const inner = label('i', { layer: true });
    node.update({ char: 'a', x: 7 });
    node.setChildren([inner]);
    frame();
    expect([node.layer!.x, inner.layer!.x]).toEqual([7, 7]);
  });

  it('does not keep raising layers whose order decides', () => {
    const { ui, show, frame, layers } = setup();
    show(createNode(panel, { char: 'a' }), label('top', { layer: 150 }), createNode(panel, { char: 'b', layer: 50 }));
    expect(layers.layers.map((layer) => layer.order)).toEqual([0, 50, 100, 150]);
    const { version } = layers;
    ui.requestUpdate();
    frame();
    expect(layers.version).toBe(version);
  });

  it('calls layerAdded once the layer is sized and drawn', () => {
    const { show, frame } = setup();
    const seen: string[] = [];
    const def: ControlDef<{ char: string }> = {
      ...panel, layerAdded: (c, layer) => void seen.push(`${layer === c.layer} ${layer.buffer.toText()}`),
    };
    const node = createNode(def, { char: 'a', height: 1 });
    show(node);
    node.update({ char: 'b', height: 1 });
    frame();
    expect(seen).toEqual(['true aaaa']);
  });

  it('keeps effects in step with the prop', () => {
    const { show, frame, renderer } = setup();
    const node = label('a', { effects: [wave] });
    show(node);
    expect(renderer.effects.map(({ def, target }) => [def, target])).toEqual([[wave, { layer: node.layer }]]);
    node.update({ text: 'a', effects: [{ effect: wave, params: { amplitude: 5 } }] });
    frame();
    expect(renderer.effects).toHaveLength(1);
    expect(renderer.effects[0].handle.params.amplitude).toBe(5);
    node.update({ text: 'a', effects: [], layer: true });
    frame();
    expect(renderer.effects[0].removed).toBe(true);
  });
});

describe('nodeAt', () => {
  it('finds the deepest node, and nothing in the gaps of a column', () => {
    const { ui, show } = setup();
    const [a, b] = [label('ab\n a'), label('cd')];
    const group = createNode(column, { gap: 1 });
    group.setChildren([a, b]);
    show(group);
    const at = (x: number, y: number) => ui.nodeAt(ui.root.layer!, x, y);
    expect([at(0, 0), at(1, 1), at(0, 2), at(1, 3), at(5, 0), at(-1, 0)]).toEqual([a, a, null, b, null, null]);
  });

  it('gives gaps to a control that covers, and skips passThrough and what is clipped', () => {
    const { ui, show, frame } = setup();
    const inner = createNode(fill, { char: 'x', x: 2, width: 9 });
    const cover = createNode({ name: 'cover', content: () => ({ direction: 'stack' }) } as ControlDef, { width: 5, height: 3 });
    cover.setChildren([inner]);
    show(cover);
    const at = (x: number, y: number) => ui.nodeAt(ui.root.layer!, x, y);
    expect([at(0, 0), at(3, 1), at(3, 2), at(6, 0)]).toEqual([cover, inner, cover, null]);
    inner.update({ char: 'x', x: 2, passThrough: true });
    frame();
    expect(at(3, 1)).toBe(cover);
    expect(ui.root.layer!.buffer.isSolid(3, 1)).toBe(false);
    cover.update({ width: 5, height: 3, passThrough: true });
    frame();
    expect([at(3, 1), inner.passThrough]).toEqual([null, true]);
  });

  it('finds a control under the gaps of one laid over it', () => {
    const { ui, show } = setup();
    const under = createNode(fill, { char: 'u' });
    const over = createNode(column, { width: 'fill', height: 'fill' });
    const child = label('c', {});
    over.setChildren([child]);
    show(under, over);
    const at = (x: number, y: number) => ui.nodeAt(ui.root.layer!, x, y);
    expect([at(0, 0), at(1, 0), at(3, 1), at(5, 0)]).toEqual([child, under, under, null]);
  });

  it('keeps what a passThrough control is drawn over', () => {
    const { ui, show, lines } = setup();
    const under = label('under');
    show(under, label('xx', { passThrough: true, x: 3 }), label('y', { passThrough: true, x: 9 }));
    expect(lines()[0]).toBe('undxx    y');
    const { buffer } = ui.root.layer!;
    expect([buffer.isSolid(3, 0), buffer.isSolid(9, 0)]).toEqual([true, false]);
    expect(ui.nodeAt(ui.root.layer!, 3, 0)).toBe(under);
  });

  it('works in a layer that was moved, and not in a foreign one', () => {
    const { ui, show, layers } = setup();
    const node = createNode(panel, { char: 'a', x: 6, y: 2 });
    show(node);
    node.layer!.set({ x: 0, y: 0 });
    expect(ui.nodeAt(node.layer!, 0, 0)).toBe(node);
    expect(ui.nodeAt(node.layer!, 4, 0)).toBeNull();
    expect(ui.nodeAt(layers.add(createBuffer(2, 2)), 0, 0)).toBeNull();
  });
});

it('focusables lists shown, enabled controls in tree order', () => {
  const { ui, show } = setup();
  const key: ControlDef = { name: 'key', defaults: { width: 1, height: 1 }, focusable: () => true };
  const keys = Array.from({ length: 6 }, () => createNode(key, {}));
  const groups = [createNode(column, {}), createNode(column, { disabled: true }), createNode(column, { hidden: true })];
  groups[0].setChildren([keys[1], keys[2]]);
  groups[1].setChildren([keys[3]]);
  groups[2].setChildren([keys[4]]);
  show(keys[0], label('no'), ...groups, keys[5]);
  expect(ui.focusables()).toEqual([keys[0], keys[1], keys[2], keys[5]]);
  expect(ui.focusables(groups[0])).toEqual([keys[1], keys[2]]);
  expect(ui.focusables(groups[1])).toEqual([]);
});

it('destroy cleans up once, and later calls do nothing', () => {
  const { ui, show, layers, renderer, manual } = setup();
  const own = layers.add(createBuffer(1, 1));
  const { def, calls } = spied();
  const node = createNode(def, {});
  show(node, createNode(panel, { char: 'a' }));
  ui.requestUpdate();
  ui.destroy();
  ui.destroy();
  expect(calls.left).toHaveBeenCalledTimes(1);
  expect(layers.layers).toEqual([own]);
  expect(manual.waiting).toBe(false);
  ui.requestUpdate();
  ui.flush();
  ui.raise(node);
  node.view.setState({ s: 5 });
  renderer.resize(9, 9);
  expect(manual.waiting).toBe(false);
  expect(ui.focusables()).toEqual([]);
  expect(layers.layers).toEqual([own]);
});

it('has a painter as large as the control, also when it is cut off', () => {
  const { show } = setup();
  const sizes: number[][] = [];
  const def: ControlDef = { name: 'size', paint: (_c, p: CellPainter) => void sizes.push([p.cols, p.rows]) };
  const box = createNode(stack, { width: 3, height: 1 });
  box.setChildren([createNode(def, { width: 8, height: 2 })]);
  show(box);
  expect(sizes).toEqual([[8, 2]]);
});
