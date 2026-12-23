import { describe, expect, it, vi } from 'vitest';
import { createAnimator } from '../animation/animator';
import { fadeLayer, moveLayer, openLayer } from '../animation/layerMotion';
import { createLayerStack, type Layer } from '../buffer/layers';
import { text } from '../controls/text';
import { LAYER_ORDER, type ControlDef } from './control';
import { createNode, type UiNode } from './node';
import { keepParts, keptPart, part, type PartSpec } from './parts';
import { fakeRenderer, manualFrames } from './testControl';
import { createUi } from './ui';

function setup(cols = 20, rows = 6) {
  const manual = manualFrames();
  const layers = createLayerStack();
  const animator = createAnimator({ scheduler: manual.scheduler, motionQuery: null });
  const ui = createUi({ renderer: fakeRenderer(cols, rows), layers, scheduler: manual.scheduler, animator });
  const show = (...nodes: UiNode[]) => {
    ui.root.setChildren(nodes);
    manual.frame();
  };
  /** The letter each layer is filled with, back to front. */
  const order = () => layers.layers.slice(1).map((layer) => layer.buffer.toText()[0]).join('');
  const lines = (layer: Layer | null = ui.root.layer) => layer!.buffer.toText().split('\n').map((line) => line.trimEnd());
  return { ui, layers, animator, manual, frame: manual.frame, show, order, lines };
}

interface OwnerProps {
  char: string;
  specs?: readonly PartSpec[];
}
/** A floating block of one letter with the parts it is told to have. */
const owner: ControlDef<OwnerProps> = {
  name: 'owner',
  layer: LAYER_ORDER.window,
  defaults: { width: 6, height: 3 },
  parts: (c) => keepParts(c.node, c.props.specs ?? []),
  paint: (c, painter) => painter.fill(0, 0, c.cols, c.rows, c.props.char),
};
const inFlow: ControlDef<OwnerProps> = { ...owner, name: 'inFlow', layer: undefined };
const popup: ControlDef<OwnerProps> = { ...owner, name: 'popup', layer: LAYER_ORDER.popup };
const front: ControlDef<OwnerProps> = { ...owner, name: 'front' };
const behind: ControlDef<OwnerProps> = { ...owner, name: 'behind', layer: 7, behind: true };

describe('the walk', () => {
  it('mounts, changes and cleans up parts in the pass of their owner', () => {
    const { show, frame, manual, lines, ui } = setup();
    const log: string[] = [];
    const piece: ControlDef<{ n: number }> = {
      name: 'piece',
      mounted: (c) => {
        log.push(`mounted ${c.props.n}`);
        return () => void log.push('left');
      },
      changed: (c) => void log.push(`changed ${c.props.n}`),
      measure: () => ({ cols: 1, rows: 1 }),
      paint: (c, painter) => painter.text(0, 0, String(c.props.n)),
    };
    const maker: ControlDef<{ n: number }, { shown: number }> = {
      name: 'maker',
      init: ({ n }) => ({ shown: n }),
      changed: (c) => c.setState({ shown: c.props.n }),
      parts: (c) => keepParts(c.node, c.state.shown > 0 ? [part('piece', piece, { n: c.state.shown })] : []),
    };
    const node = createNode(maker, { n: 1 });
    show(node);
    expect([log.splice(0), lines()[0], node.rect.cols]).toEqual([['mounted 1'], '1', 1]);
    node.update({ n: 2 });
    frame();
    expect([log.splice(0), lines()[0]]).toEqual([['changed 2'], '2']);
    expect(manual.waiting).toBe(false);
    const { version } = ui.root.layer!.buffer;
    ui.requestUpdate();
    frame();
    expect([ui.root.layer!.buffer.version, manual.waiting]).toEqual([version, false]);
    const [gone] = node.children;
    node.update({ n: 0 });
    frame();
    expect([log.splice(0), gone.view.ui, node.children]).toEqual([['left'], null, []]);
    node.update({ n: 3 });
    frame();
    show();
    expect(log).toEqual(['mounted 3', 'left']);
  });

  it('comes to rest although a part gets a new object each time', () => {
    const { show, manual, frame } = setup();
    const child: ControlDef<{ data: object }> = { name: 'child', layer: 5 };
    const parts = vi.fn((c: { node: UiNode }) => keepParts(c.node, [part('a', child, { data: {} })]));
    const node = createNode({ name: 'maker', parts }, {});
    show(node);
    expect(manual.waiting).toBe(false);
    parts.mockClear();
    node.view.setState({ x: 1 });
    frame();
    expect(parts).toHaveBeenCalledTimes(1);
    expect(manual.waiting).toBe(false);
  });

  it('keeps the old parts after an error and draws the rest', () => {
    const { show, frame, lines } = setup();
    const maker: ControlDef<{ bad?: boolean }> = {
      name: 'maker',
      parts(c) {
        if (c.props.bad) throw new Error('no parts');
        return keepParts(c.node, [part('a', text, { text: 'part' })]);
      },
    };
    const node = createNode(maker, {});
    const other = createNode(text, { text: 'one', y: 1 });
    show(node, other);
    node.update({ bad: true });
    other.update({ text: 'two', y: 1 });
    expect(() => frame()).toThrow('no parts');
    expect(lines().slice(0, 2)).toEqual(['part', 'two']);
  });

  it('leaves parts alone when the host changes the children', () => {
    const { show, frame, lines } = setup();
    const node = createNode({ name: 'maker', content: () => ({ direction: 'column' }), parts: (c) => keepParts(c.node, [part('a', text, { text: 'part' })]) }, {});
    show(node);
    node.setChildren([createNode(text, { text: 'child' })]);
    frame();
    expect(lines().slice(0, 2)).toEqual(['child', 'part']);
  });
});

describe('front to back', () => {
  const box = (char: string, specs: PartSpec[] = [], def = owner) => createNode(def, { char, specs });

  it('has a part behind or in front of its owner, at every level', () => {
    const { show, order, ui, frame } = setup();
    const specs = (sheet: string, over: string, top: string) => [
      part('over', front, { char: over, specs: [part('top', front, { char: top }), part('low', behind, { char: 'x' })] }),
      part('sheet', behind, { char: sheet }),
    ];
    const [a, b] = [box('a', specs('1', '2', '3')), box('b', specs('4', '5', '6'))];
    show(a, b);
    expect(order()).toBe('1ax234bx56');
    // From deep inside: all of it comes along.
    ui.raise(keptPart(keptPart(a, 'over')!, 'top')!);
    frame();
    expect(order()).toBe('4bx561ax23');
    expect(a.layer!.order).toBe(keptPart(a, 'sheet')!.layer!.order);
  });

  it('puts a part that comes later in its place', () => {
    const { show, order, frame } = setup();
    const [a, b] = [box('a'), box('b')];
    show(a, b);
    a.update({ char: 'a', specs: [part('s', behind, { char: '1' }), part('f', front, { char: '2' })] });
    frame();
    expect(order()).toBe('1a2b');
    a.update({ char: 'a' });
    frame();
    expect(order()).toBe('ab');
  });

  it('keeps a popup over its owner, also with a high `layer`', () => {
    const { show, order, ui, frame } = setup();
    const a = createNode(owner, { char: 'a', layer: 500, specs: [part('p', popup, { char: 'p' })] });
    show(a, box('b'));
    expect(order()).toBe('bap');
    const [c, d] = [box('c', [part('p', popup, { char: '1' })]), box('d', [part('p', popup, { char: '2' })])];
    show(c, d);
    expect(order()).toBe('cd12');
    ui.raise(c);
    frame();
    expect(order()).toBe('dc21');
  });

  it('has the parts of what does not float in front of the root, behind the rest of that order', () => {
    const { show, order } = setup();
    const inner = box('-', [part('p', popup, { char: 'p' }), part('b', behind, { char: 'z' })], inFlow);
    const holder = box('a'); // covered by the '-' of `inner`
    holder.setChildren([inner]);
    show(holder, box('-', [part('f', front, { char: 'f' })], inFlow), box('b'));
    // `behind` means nothing for a part of something that doesn't float: it has its own order.
    expect(order()).toBe('f-zbp');
  });

  it('leaves a part behind where it is when the layer of its owner is animated', () => {
    const { show, frame, layers, animator, order } = setup();
    const node = createNode(owner, { char: 'a', x: 2, y: 1, specs: [part('s', behind, { char: 's', x: 0, y: 0, width: '100%', height: '100%' })] });
    show(node);
    const sheet = keptPart(node, 's')!;
    moveLayer(node.layer!, { x: 9 }, { animator, duration: 100 });
    fadeLayer(sheet.layer!, 0.5, { animator, duration: 0 });
    openLayer(layers, node.layer!, { animator, duration: 100 });
    frame();
    frame();
    expect(node.layer!.visible).toBe(false);
    expect(sheet.layer).toMatchObject({ x: 0, y: 0, visible: true, opacity: 0.5 });
    // The growing frame is in front of the sheet, also after another layout.
    node.update({ ...node.props, char: 'c' });
    frame();
    expect(order()).toMatch(/^sc[┌─]$/);
    frame(500);
    frame(1000);
    expect([node.layer!.x, sheet.layer!.x, order()]).toEqual([9, 0, 'sc']);
  });
});

describe('popups of a control inside a window', () => {
  const list: ControlDef<OwnerProps & { anchor: UiNode }> = {
    ...popup,
    placeFloat: ({ props: { anchor } }) => ({ x: anchor.rect.x, y: anchor.rect.y + 1 }),
  };
  const field: ControlDef = {
    name: 'field',
    defaults: { width: 4, height: 1 },
    parts: (c) => keepParts(c.node, [part('list', list, { char: 'p', width: 3, height: 2, anchor: c.node })]),
  };
  const window: ControlDef<{ open?: boolean }> = {
    name: 'window', layer: LAYER_ORDER.window, inert: (c) => c.props.open === false,
    content: () => ({ direction: 'column', insets: { top: 1, left: 1 } }),
  };

  it('move with it and go at once when it starts to close', () => {
    const { show, frame, layers } = setup();
    const input = createNode(field, {});
    const node = createNode(window, { x: 2, y: 0 });
    node.setChildren([input]);
    show(node);
    const open = keptPart(input, 'list')!;
    expect(open.rect).toEqual({ x: 3, y: 2, cols: 3, rows: 2 });
    node.update({ x: 5, y: 1 });
    frame();
    expect([open.rect.x, open.rect.y, open.layer!.x]).toEqual([6, 3, 6]);
    node.update({ x: 5, y: 1, open: false });
    frame();
    expect([node.shown, open.shown, layers.layers.length]).toEqual([true, false, 2]);
    node.update({ x: 5, y: 1 });
    frame();
    expect(open.shown).toBe(true);
  });
});
