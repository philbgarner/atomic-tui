import { describe, expect, it, vi } from 'vitest';
import { wave } from '../effects/builtins';
import { createTheme } from '../theme/theme';
import { LAYER_ORDER, defineControl } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { stack } from './containers';
import { scrollBox } from './scroll';
import { text } from './text';
import { RESIZE_MIN, windowControl, type WindowProps, type WindowState, type WindowStyle } from './window';

const still = createTheme({ animations: false });
const lines = (node: UiNode) => node.layer!.buffer.toText().split('\n');
const child = (value: string) => createNode(text, { text: value });

function make(props: WindowProps & { x?: number; y?: number; width?: number; height?: number; minWidth?: number; maxWidth?: number; at?: 'top-left' | 'bottom-right'; open?: boolean }, children: UiNode[] = [child('Hi')]) {
  const node = createNode(windowControl, props);
  node.setChildren(children);
  return node;
}
/** Windows on a 40 x 12 screen. The pointer takes grid cells. */
function screen(nodes: UiNode[], theme = still) {
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 40, rows: 12, theme, children: nodes });
  const drag = (from: [number, number], ...to: [number, number][]) => {
    t.pointer('move', ...from);
    t.pointer('down', ...from);
    for (const cell of to) {
      t.pointer('move', ...cell);
      t.frame();
    }
    t.pointer('up', ...(to.at(-1) ?? from));
    t.frame();
  };
  return { ...t, drag };
}
const place = ({ rect: { x, y, cols, rows } }: UiNode) => [x, y, cols, rows];
const state = (node: UiNode) => node.view.state as WindowState;

describe('look', () => {
  it('frames a title, the children and a close button', () => {
    const node = make({ title: 'Bag', onClose: () => {} }, [child('a sword')]);
    screen([node]);
    expect(lines(node)).toEqual(['┌─ Bag [×]┐', '│a sword  │', '└─────────┘']);
    node.update({});
    node.view.ui!.flush();
    expect(lines(node)).toEqual(['┌───────┐', '│a sword│', '└───────┘']);
  });

  it('belongs to the UI everywhere, and is centred', () => {
    const node = make({ width: 10, height: 6 });
    const t = screen([node]);
    expect(place(node)).toEqual([15, 3, 10, 6]);
    expect(t.input.over(20, 7)).toBe('ui');
    expect(t.input.over(5, 5)).toBe('outside');
  });
});

describe('closing', () => {
  it('asks the host on a click on its button, but not on half a click', () => {
    const onClose = vi.fn();
    const node = make({ title: 'Bag', onClose, x: 0, y: 0, width: 20, height: 4 });
    const t = screen([node]);
    t.click(17, 0, 2);
    t.pointer('down', 5, 0);
    t.pointer('up', 17, 0);
    t.pointer('down', 17, 0);
    t.pointer('up', 17, 2);
    expect(onClose).not.toHaveBeenCalled();
    expect(node.rect.x).toBe(0);
    t.click(17, 0);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(node.shown).toBe(true);
  });

  it('lights up the button and the corner', () => {
    const node = make({ onClose: () => {}, resizable: true, x: 0, y: 0, width: 20, height: 4 });
    const t = screen([node]);
    const hot = () => [state(node).closeHot, state(node).gripHot];
    t.pointer('move', 17, 0);
    expect(hot()).toEqual([true, false]);
    t.frame();
    expect(node.layer!.buffer.get(17, 0)?.bg).toBe(still.colors.hover);
    t.pointer('move', 18, 3);
    expect(hot()).toEqual([false, true]);
    t.frame();
    expect(node.layer!.buffer.get(19, 3)?.fg).toBe(still.colors.textStrong);
    t.pointer('move', 30, 3);
    expect(hot()).toEqual([false, false]);
  });
});

describe('dragging', () => {
  it('follows the pointer, stops at the edges and reports once', () => {
    const onMove = vi.fn();
    const node = make({ title: 'Bag', onMove, x: 2, y: 1, width: 10, height: 4 });
    const t = screen([node]);
    t.drag([4, 1], [10, 3], [14, 5]);
    expect(place(node)).toEqual([12, 5, 10, 4]);
    expect(onMove.mock.calls).toEqual([[12, 5]]);
    t.drag([14, 5], [90, 90]);
    expect(place(node)).toEqual([30, 8, 10, 4]);
    t.drag([31, 8], [-50, -50]);
    expect(place(node)).toEqual([0, 0, 10, 4]);
    onMove.mockClear();
    t.click(3, 0);
    t.drag([3, 0], [5, 0], [3, 0]);
    expect(onMove).not.toHaveBeenCalled();
    expect(state(node).drag).toBeNull();
  });

  it('starts only on the top line, with the left button, unless turned off', () => {
    const node = make({ x: 0, y: 0, width: 10, height: 4 });
    const t = screen([node]);
    t.drag([3, 1], [9, 5]);
    t.pointer('down', 3, 0, { button: 2 });
    t.pointer('move', 9, 5);
    t.pointer('up', 9, 5, { button: 2 });
    node.update({ ...node.props, draggable: false });
    t.frame();
    t.drag([3, 0], [9, 5]);
    expect(place(node)).toEqual([0, 0, 10, 4]);
  });

  it('is finished although onMove throws, and stops when cancelled', () => {
    const node = make({ x: 0, y: 0, width: 10, height: 4, onMove: () => { throw new Error('broken'); } });
    const t = screen([node]);
    expect(() => t.drag([3, 0], [5, 2])).toThrow('broken');
    expect(state(node).drag).toBeNull();
    t.pointer('down', 5, 2);
    t.pointer('move', 6, 2);
    expect(() => t.pointer('cancel', 6, 2)).toThrow('broken');
    t.pointer('move', 9, 2);
    t.frame();
    expect(place(node)).toEqual([3, 2, 10, 4]);
  });

  it('tells the host where a cancelled drag has left it', () => {
    const onMove = vi.fn();
    const node = make({ x: 0, y: 0, width: 10, height: 4, onMove });
    const t = screen([node]);
    t.pointer('down', 5, 0);
    t.pointer('move', 9, 2);
    t.pointer('cancel', 0, 0);
    t.frame();
    expect(onMove.mock.calls).toEqual([[4, 2]]);
    expect(place(node)).toEqual([4, 2, 10, 4]);
  });

  it('keeps its anchor when only clicked', () => {
    const node = make({ at: 'bottom-right', resizable: true, width: 10, height: 4 });
    const t = screen([node]);
    t.click(33, 8);
    t.click(39, 11);
    t.resize(30, 12);
    expect(place(node)).toEqual([20, 8, 10, 4]);
    t.drag([29, 11], [28, 11]);
    t.resize(40, 12);
    expect(place(node)).toEqual([20, 8, 16, 5].map((n, i) => (i === 1 ? 7 : n)));
  });

  it('keeps its place when the screen changes, pushed back inside', () => {
    const node = make({ at: 'bottom-right', width: 10, height: 4 });
    const t = screen([node]);
    t.drag([32, 8], [22, 6]);
    expect(place(node)).toEqual([20, 6, 10, 4]);
    t.resize(24, 12);
    expect(place(node)).toEqual([14, 6, 10, 4]);
    t.resize(40, 12);
    expect(place(node)).toEqual([20, 6, 10, 4]);
  });

  it('gives way to a new place from the host, but not to its own place told back', () => {
    const node = make({ resizable: true, x: 2, y: 1, width: 20, height: 6 });
    const t = screen([node]);
    t.drag([21, 6], [24, 8]);
    t.drag([5, 1], [8, 2]);
    expect(place(node)).toEqual([5, 2, 23, 8]);
    node.update({ ...node.props, x: 5, y: 2 });
    t.frame();
    expect(place(node)).toEqual([5, 2, 23, 8]);
    node.update({ ...node.props, x: 1 });
    t.frame();
    expect(place(node)).toEqual([1, 2, 20, 6]);
  });

  it('takes the layers inside along', () => {
    const waving = createNode(text, { text: 'wavy', effects: [wave] });
    const node = make({ x: 2, y: 1, width: 10, height: 4 }, [waving]);
    const t = screen([node]);
    t.drag([4, 1], [9, 4]);
    expect(waving.layer).toMatchObject({ x: 8, y: 5, visible: true });
  });
});

describe('resizing', () => {
  it('keeps to the minimum, the maximum and the screen', () => {
    const onResize = vi.fn();
    const inside = createNode(text, { text: 'one two three four five', height: 'fill' });
    const node = make({ resizable: true, onResize, x: 2, y: 1, width: 20, height: 6, maxWidth: 30 }, [inside]);
    const t = screen([node]);
    t.drag([21, 6], [23, 7]);
    expect(place(node)).toEqual([2, 1, 22, 7]);
    expect(place(inside)).toEqual([3, 2, 20, 5]);
    expect(lines(node)[1]).toBe('│one two three four  │');
    expect(onResize.mock.calls).toEqual([[22, 7]]);
    t.drag([23, 7], [0, 0]);
    expect(place(node)).toEqual([2, 1, RESIZE_MIN.cols, RESIZE_MIN.rows]);
    // The cell beside the corner works too.
    t.drag([16, 5], [90, 90]);
    expect(place(node)).toEqual([2, 1, 30, 11]);
    node.update({ ...node.props, minWidth: 25, maxWidth: undefined });
    t.frame();
    t.drag([31, 11], [0, 11]);
    expect(place(node)).toEqual([2, 1, 25, 11]);
    node.update({ ...node.props, width: 28 });
    t.frame();
    expect(place(node)).toEqual([2, 1, 28, 6]);
  });

  it('is off by default, and a press alone changes nothing', () => {
    const onResize = vi.fn();
    const node = make({ onResize, x: 0, y: 0, width: 10, height: 3 });
    const t = screen([node]);
    t.drag([9, 2], [15, 8]);
    expect(place(node)).toEqual([0, 0, 10, 3]);
    node.update({ ...node.props, resizable: true });
    t.frame();
    t.click(9, 2);
    t.frame();
    expect(place(node)).toEqual([0, 0, 10, 3]);
    expect(onResize).not.toHaveBeenCalled();
  });
});

describe('a window inside a window', () => {
  const scene = () => {
    const onClose = vi.fn();
    const inner = make({ title: 'In', x: 4, y: 0, width: 12, height: 5 });
    const outer = make({ title: 'Out', onClose, resizable: true, x: 0, y: 0, width: 16, height: 8 }, [child('text'), inner]);
    return { onClose, inner, outer, t: screen([outer]) };
  };

  it("does not pass its presses on to the outer one's edges", () => {
    const { onClose, inner, outer, t } = scene();
    inner.update({ ...inner.props, y: -0, draggable: false });
    t.frame();
    t.click(13, 0); // the outer close button is below
    t.drag([6, 0], [9, 4]);
    expect(onClose).not.toHaveBeenCalled();
    expect([place(outer), place(inner)]).toEqual([[0, 0, 16, 8], [4, 0, 12, 5]]);
  });

  it('moves by itself, and stays in front of the outer one', () => {
    const { inner, outer, t } = scene();
    t.drag([6, 0], [12, 3]);
    expect([place(outer), place(inner)]).toEqual([[0, 0, 16, 8], [10, 3, 12, 5]]);
    t.drag([2, 0], [8, 1]);
    expect([place(outer), place(inner)]).toEqual([[6, 1, 16, 8], [10, 3, 12, 5]]);
    expect(t.layers.layers.slice(1)).toEqual([outer.layer, inner.layer]);
  });

  it('leaves with the outer one', () => {
    const { inner, outer, t } = scene();
    outer.update({ ...outer.props, open: false });
    t.frame();
    expect([outer.shown, inner.shown, t.layers.layers.length]).toEqual([false, false, 1]);
    outer.update({ ...outer.props, open: true });
    t.frame();
    expect([outer.layer?.visible, inner.layer?.visible]).toEqual([true, true]);
  });

  it('does not scroll what is around it', () => {
    const inner = make({ x: 20, y: 0, width: 8, height: 4 });
    const box = createNode(scrollBox, {});
    box.setChildren([child('1\n2\n3\n4\n5\n6\n7\n8\n9'), inner]);
    const t = screen([make({ x: 0, y: 0, width: 16, height: 6 }, [box])]);
    t.wheel(22, 2, 1);
    t.frame();
    expect(box.view.content?.scroll.y).toBe(0);
    t.wheel(3, 2, 1);
    t.frame();
    expect(box.view.content?.scroll.y).toBe(1);
  });
});

describe('opening and closing', () => {
  const animated = () => {
    const node = make({ title: 'Bag', x: 2, y: 1, width: 20, height: 8 });
    const t = screen([node], createTheme());
    const run = (frames: number) => {
      for (let i = 0; i < frames; i++) t.frame();
    };
    const open = (value: boolean) => node.update({ ...node.props, open: value });
    return { node, t, run, open };
  };

  it('grows a frame, then shows the contents, and back', () => {
    const { node, t, run, open } = animated();
    expect(node.layer!.visible).toBe(false);
    expect(t.layers.layers).toHaveLength(3);
    run(3);
    const frame = t.layers.layers.at(-1)!;
    expect(frame.buffer.toText()).toMatch(/^┌─+┐/);
    expect(frame.buffer.cols).toBeLessThan(20);
    run(10);
    expect(t.layers.layers).toEqual([t.node.layer, node.layer]);
    expect(node.layer!.visible).toBe(true);

    open(false);
    run(2);
    expect(node.shown).toBe(true);
    expect(node.layer!.visible).toBe(false);
    expect(t.input.over(10, 4)).toBe('outside');
    run(12);
    expect(node.shown).toBe(false);
    expect(t.layers.layers).toEqual([t.node.layer]);
  });

  it('turns round half-way', () => {
    const { node, t, run, open } = animated();
    run(14);
    open(false);
    run(5);
    open(true);
    run(14);
    expect(node.layer!.visible).toBe(true);
    open(false);
    run(3);
    open(true);
    open(false);
    run(14);
    expect(node.shown).toBe(false);
    expect(t.layers.layers).toHaveLength(1);
  });

  it('forgets the pointer when it closes under it', () => {
    const { node, t, run, open } = animated();
    run(14);
    t.pointer('move', 4, 1);
    t.pointer('down', 4, 1);
    t.pointer('move', 6, 2);
    open(false);
    run(14);
    expect(state(node)).toMatchObject({ drag: null, closeHot: false });
    open(true);
    run(14);
    // Where it was left.
    expect(place(node)).toEqual([4, 2, 20, 8]);
  });

  it('leaves nothing behind when it is removed while it moves', () => {
    const { t, run, open } = animated();
    run(3);
    t.node.setChildren([]);
    run(14);
    expect(t.layers.layers).toHaveLength(1);
    const again = animated();
    again.run(14);
    again.open(false);
    again.run(2);
    again.t.node.setChildren([]);
    again.run(14);
    expect(again.t.layers.layers).toHaveLength(1);
    open(true);
  });

  it('is at once without animations, and can start closed', () => {
    const node = make({ open: false, x: 2, y: 1 });
    const t = screen([node]);
    expect(node.shown).toBe(false);
    node.update({ ...node.props, open: true });
    t.frame();
    expect(node.layer!.visible).toBe(true);
    node.update({ ...node.props, open: false });
    t.frame();
    expect([node.shown, t.layers.layers.length]).toEqual([false, 1]);
  });
});

it('can be reused for a dialog', () => {
  const dialog = defineControl<WindowProps, WindowState, WindowStyle>({ ...windowControl, name: 'dialog', layer: LAYER_ORDER.dialog, modal: () => ({}) });
  const node = createNode(dialog, { title: 'Quit?' });
  const t = screen([node]);
  expect(t.input.modal).toBe(node);
  expect(lines(node)[0]).toBe('┌─ Quit? ┐');
});

it('takes no more keys once it closes, though it is still animated', () => {
  const keys = vi.fn(() => true);
  const inside = createNode(defineControl({ name: 'field', defaults: { width: 3, height: 1 }, focusable: () => true, onKey: keys }), {});
  const node = make({ width: 10, height: 4 }, [inside]);
  const t = screen([node], createTheme());
  for (let i = 0; i < 20; i++) t.frame();
  t.input.focus(inside);
  t.key('Enter');
  node.update({ ...node.props, open: false });
  t.frame();
  expect([node.shown, t.input.focused]).toEqual([true, null]);
  expect(t.key('Enter')).toBe('pass');
  expect(keys).toHaveBeenCalledTimes(1);
});
