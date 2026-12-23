import { describe, expect, it, vi } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { column, stack } from '../controls/containers';
import type { ControlDef } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import type { PointerInput } from './controller';
import { isActivateKey, type ModalOptions, type UiKeyEvent, type UiPointerEvent, type UiWheelEvent } from './events';

interface BoxProps {
  id: string;
  /** Pointer events it returns true for. */
  takes?: readonly UiPointerEvent['type'][];
  keys?: readonly string[];
  focusable?: boolean;
  options?: ModalOptions | null;
  wheel?: boolean;
  onEvent?: (event: UiPointerEvent) => void;
  /** What it throws in: a pointer event's type, 'focus', 'blur' or 'key'. */
  throwsIn?: readonly string[];
}

/** A 20 x 8 screen, and boxes that write down what they are told. */
function setup() {
  const log: string[] = [];
  const events: UiPointerEvent[] = [];
  const take = () => log.splice(0).join(' ');
  const mayThrow = ({ throwsIn }: BoxProps, where: string) => {
    if (throwsIn?.includes(where)) throw new Error(`broken in ${where}`);
  };
  const boxDef: ControlDef<BoxProps> = {
    name: 'box',
    content: () => ({ direction: 'stack' }),
    focusable: (c) => c.props.focusable === true,
    onPointer(c, event) {
      const { type, x, y, clicks } = event;
      const detail = clicks > 0 ? `*${clicks}` : type === 'move' ? `@${x},${y}` : '';
      log.push(`${c.props.id}:${type}${detail}`);
      events.push(event);
      c.props.onEvent?.(event);
      mayThrow(c.props, type);
      return c.props.takes?.includes(type);
    },
    onWheel(c, event: UiWheelEvent) {
      log.push(`${c.props.id}:wheel@${event.x},${event.y}:${event.rows}`);
      return c.props.wheel;
    },
    onKey(c, { key }) {
      log.push(`${c.props.id}:${key}`);
      mayThrow(c.props, 'key');
      return c.props.keys?.includes(key);
    },
    onFocus(c) {
      log.push(`${c.props.id}:focus`);
      mayThrow(c.props, 'focus');
    },
    onBlur(c) {
      log.push(`${c.props.id}:blur`);
      mayThrow(c.props, 'blur');
    },
    onReveal: (c, { x, y, cols, rows }) => void log.push(`${c.props.id}:reveal@${x},${y},${cols}x${rows}`),
  };
  const make = (def: ControlDef<BoxProps>) => (id: string, props: object = {}, children: UiNode[] = []) => {
    const node = createNode(def, { id, width: 3, height: 1, ...props });
    node.setChildren(children);
    return node;
  };
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 20, rows: 8 });
  const pointer = (type: PointerInput['type']) => (x: number, y: number, more?: Partial<PointerInput>) =>
    t.pointer(type, x, y, more);
  return {
    ...t,
    take,
    events,
    show(...nodes: UiNode[]) {
      t.node.setChildren(nodes);
      t.frame();
    },
    move: pointer('move'),
    down: pointer('down'),
    up: pointer('up'),
    box: make(boxDef),
    field: make({ ...boxDef, name: 'field', focusOnPress: true }),
    floating: make({ ...boxDef, name: 'floating', layer: 100 }),
    window: make({ ...boxDef, name: 'window', layer: 100, modal: (c) => c.props.options ?? null }),
    dialog: make({ ...boxDef, name: 'dialog', layer: 200, modal: (c) => c.props.options ?? null }),
  };
}
const button = { takes: ['down'], focusable: true } as const;
const modal = (options: ModalOptions = {}) => ({ options, width: 6, height: 3 });
const idle = (node: UiNode) => {
  const { hovered, pressed, focused } = node.view;
  expect({ hovered, pressed, focused }).toEqual({ hovered: false, pressed: false, focused: false });
};

describe('hover', () => {
  it('tells the whole chain, inside out when leaving and outside in when entering', () => {
    const s = setup();
    const inner = s.box('inner', { x: 1, y: 1 });
    const outer = s.box('outer', { width: 6, height: 3 }, [inner]);
    s.show(outer);
    s.move(1, 1);
    expect(s.take()).toBe('outer:enter inner:enter inner:move@0,0 outer:move@1,1');
    expect([s.input.hovered, outer.view.hovered, inner.view.hovered]).toEqual([inner, true, true]);
    expect(s.events[0]).toMatchObject({ target: inner, button: -1, clicks: 0, x: 1, y: 1 });
    s.move(1, 1);
    expect(s.take()).toBe('');
    s.move(0, 0);
    expect(s.take()).toBe('inner:leave outer:move@0,0');
    s.move(1, 1);
    s.take();
    s.move(9, 7);
    expect(s.take()).toBe('inner:leave outer:leave');
    expect([s.input.hovered, outer.view.hovered]).toEqual([null, false]);
  });

  it('skips a disabled control but not those around it', () => {
    const s = setup();
    s.show(s.box('outer', { width: 6, height: 3 }, [s.box('inner', { disabled: true })]));
    s.move(0, 0);
    expect(s.take()).toBe('outer:enter outer:move@0,0');
  });

  it('is limited to the pressed control during a press', () => {
    const s = setup();
    const a = s.box('a', button);
    s.show(s.box('panel', { width: 12, height: 3 }, [a, s.box('b', { x: 5, y: 0 })]));
    s.move(0, 0);
    s.down(0, 0);
    s.take();
    s.move(5, 0);
    expect(s.take()).toBe('a:leave panel:leave a:move@5,0');
    expect([a.view.hovered, a.view.pressed]).toEqual([false, true]);
    s.move(1, 0);
    expect(s.take()).toBe('panel:enter a:enter a:move@1,0');
    s.move(5, 0);
    s.take();
    s.up(5, 0);
    expect(s.take()).toBe('a:up*1 panel:enter b:enter');
  });

  it('never comes from touch', () => {
    const s = setup();
    s.show(s.box('a', button));
    const touch = { kind: 'touch' } as const;
    s.down(0, 0, touch);
    s.move(1, 0, touch);
    s.up(1, 0, touch);
    expect(s.take()).toBe('a:down*1 a:move@1,0 a:up*1 a:click*1');
    expect(s.input.hovered).toBeNull();
  });

  it('follows what changes under a still pointer, without a move', () => {
    const s = setup();
    const a = s.box('a');
    s.show(a);
    s.move(0, 0);
    s.take();
    s.show(a, s.box('b'));
    s.input.rehit();
    expect(s.take()).toBe('a:leave b:enter');
    s.show();
    expect(s.take()).toBe('b:leave');
    s.input.pointerGone();
    s.show(a);
    s.input.rehit();
    expect(s.take()).toBe('');
    s.input.rehit({ col: 0, row: 0, kind: 'mouse' });
    expect(s.take()).toBe('a:enter');
    s.input.pointerGone();
    expect(s.take()).toBe('a:leave');
  });
});

describe('who is hit', () => {
  it('reaches a control through a see-through container over it', () => {
    const s = setup();
    const over = createNode(column, { width: 'fill', height: 'fill' });
    over.setChildren([s.box('top', { x: 0, y: 4 })]);
    s.show(s.box('a', button), over);
    s.click(0, 0);
    expect(s.take()).toContain('a:click*1');
    expect(s.input.over(0, 2)).toBe('outside');
  });

  it("stops at a host's own layer between two of ours", () => {
    const s = setup();
    s.show(s.box('a', button), s.floating('front', { x: 0, y: 0, width: 1 }));
    const cover = createBuffer(2, 1);
    cover.fill(0, 0, 2, 1, '#');
    s.layers.add(cover, { order: 50 });
    s.click(0, 0);
    s.click(1, 0);
    s.click(2, 0);
    expect(s.events.filter(({ type }) => type === 'down').map(({ target }) => (target.props as BoxProps).id)).toEqual(['front', 'a']);
    expect(s.input.over(1, 0)).toBe('ui');
  });

  it('follows a moved panel with a floating control and a layer inside', () => {
    const s = setup();
    const [inLayer, nested] = [s.box('inLayer', { ...button, y: 1, layer: true }), s.floating('nested', { ...button, x: 10, y: 0 })];
    const panel = s.floating('panel', { x: 0, y: 0, width: 6, height: 3 }, [inLayer, nested]);
    s.show(panel);
    panel.layer!.set({ x: 2, y: 2 });
    s.frame();
    s.move(3, 3);
    expect(s.input.hovered).toBe(inLayer);
    expect(s.events.find(({ type }) => type === 'enter')).toMatchObject({ x: 1, y: 1 });
    s.move(10, 0);
    expect(s.input.hovered).toBe(nested);
  });
});

describe('a press', () => {
  it('goes down, up and click, with the button it began with', () => {
    const s = setup();
    const a = s.box('a', button);
    s.show(a);
    s.down(0, 0, { button: 2, ctrl: true });
    expect(a.view.pressed).toBe(true);
    s.up(1, 0, { button: 0 });
    expect(a.view.pressed).toBe(false);
    expect(s.take()).toBe('a:down*1 a:enter a:up*1 a:click*1');
    expect(s.events.filter((event) => event.button === 2).map(({ type }) => type)).toEqual(['down', 'up', 'click']);
    expect(s.events[0].ctrl).toBe(true);
  });

  it('is no click when released outside, and nothing when nobody takes it', () => {
    const s = setup();
    s.show(s.box('a', button), s.box('b', { x: 5, y: 0 }));
    s.down(0, 0);
    s.up(0, 1);
    expect(s.take()).not.toContain('click');
    s.down(5, 0);
    s.up(5, 0);
    expect(s.take()).toBe('b:down*1 b:enter');
  });

  it('goes to the control around one that refuses it', () => {
    const s = setup();
    s.show(s.box('outer', { width: 6, height: 3, takes: ['down'] }, [s.box('inner', { x: 1, y: 1 })]));
    s.down(1, 1);
    s.up(1, 1);
    expect(s.take()).toBe('inner:down*1 outer:down*1 outer:enter inner:enter outer:up*1 outer:click*1');
  });

  it('does nothing on a disabled control', () => {
    const s = setup();
    s.show(s.box('outer', { width: 6, height: 3, takes: ['down'] }, [s.box('inner', { disabled: true })]));
    s.down(0, 0);
    expect(s.take()).toBe('');
  });

  it('brings the window under it forward, also from a disabled control in it, but never from under a modal', () => {
    const s = setup();
    const child = s.box('child', { ...button, x: 1, y: 1 });
    const back = s.floating('back', { x: 0, y: 0, width: 6, height: 3 }, [child]);
    const front = s.floating('front', { x: 4, y: 1, width: 6, height: 3 });
    s.show(back, front);
    const inFront = () => [back, front].find((node) => node.layer === s.layers.layers.at(-1));
    expect(inFront()).toBe(front);
    s.click(1, 1);
    s.frame();
    expect(inFront()).toBe(back);
    s.click(9, 3);
    s.frame();
    expect(inFront()).toBe(front);
    child.update({ ...child.props, disabled: true });
    s.frame();
    s.click(1, 1);
    s.frame();
    expect(inFront()).toBe(back);

    s.show(back, front, s.dialog('dialog', { ...modal(), x: 14, y: 0 }));
    s.click(9, 3);
    s.frame();
    expect(s.layers.layers.indexOf(back.layer!)).toBeGreaterThan(s.layers.layers.indexOf(front.layer!));
  });

  it('is cancelled when its control is removed, hidden or disabled, or a modal opens over it', () => {
    const s = setup();
    const other = s.box('other', { ...button, x: 5, y: 0 });
    const ends: Record<string, (a: UiNode) => void> = {
      removed: () => s.show(other),
      hidden(a) {
        a.update({ ...a.props, hidden: true });
        s.frame();
      },
      disabled(a) {
        a.update({ ...a.props, disabled: true });
        s.frame();
      },
      covered: (a) => s.show(a, other, s.window('menu', { x: 8, y: 0, ...modal() })),
    };
    for (const [how, end] of Object.entries(ends)) {
      const a = s.box(how, button);
      s.show(a, other);
      s.down(0, 0);
      s.input.focus(a);
      expect(a.view.pressed).toBe(true);
      s.take();
      end(a);
      expect(s.take().split(' ').sort()).toEqual([`${how}:blur`, `${how}:cancel`, `${how}:leave`]);
      idle(a);
      expect(s.input.focused).toBeNull();
      s.up(0, 0);
      expect(s.take()).toBe('');
      // The next press works as ever.
      s.show(other);
      s.take();
      s.click(5, 0);
      expect(s.take()).toContain('other:click*1');
      s.move(9, 7);
    }
  });

  it('counts quick clicks on one cell', () => {
    const s = setup();
    s.show(s.box('a', button));
    const click = (time: number, x = 0) => {
      s.down(x, 0, { time });
      s.up(x, 0, { time: time + 1 });
      return s.events.at(-1)!.clicks;
    };
    expect([click(0), click(300), click(700), click(1101), click(1102, 1), click(1103, 1)]).toEqual([1, 2, 3, 1, 1, 2]);
  });

  it('ignores a second pointer, and cancels on request', () => {
    const s = setup();
    s.show(s.box('a', button), s.box('b', { x: 5, y: 0, ...button }));
    s.down(0, 0);
    s.take();
    s.down(5, 0, { id: 2 });
    s.move(6, 0, { id: 2 });
    s.up(6, 0, { id: 2 });
    expect(s.take()).toBe('');
    s.pointer('cancel', 0, 0);
    expect(s.take()).toBe('a:cancel');
  });

  it('sends the wheel outwards, past disabled controls', () => {
    const s = setup();
    s.show(s.box('list', { width: 6, height: 3, wheel: true }, [s.box('row', { x: 1, y: 1, disabled: true })]));
    s.wheel(1, 1, 3);
    expect(s.take()).toBe('list:wheel@1,1:3');
    s.wheel(9, 7, 3);
    expect(s.take()).toBe('');
  });
});

describe('focus', () => {
  it('leaves the keyboard with the game when a button is pressed', () => {
    const s = setup();
    const b = s.box('b', { x: 5, y: 0, ...button });
    const field = s.field('field', { x: 10, y: 0, focusable: true });
    s.show(s.box('a', button), b, field);
    s.click(0, 0);
    expect(s.input.hasKeyboard).toBe(false);
    s.click(10, 0);
    expect(s.input.focused).toBe(field);
    s.click(5, 0);
    expect([s.input.focused, b.view.focused, field.view.focused]).toEqual([b, true, false]);
    s.input.outsidePress();
    expect([s.input.focused, s.input.hasKeyboard]).toEqual([null, false]);
  });

  it('refuses what cannot have it', () => {
    const s = setup();
    const [a, off, plain] = [s.box('a', button), s.box('off', { ...button, disabled: true }), s.box('plain')];
    s.show(a, off, plain);
    expect([s.input.focus(off), s.input.focus(plain), s.input.focus(s.box('new', button))]).toEqual([false, false, false]);
    expect([s.input.focus(a), s.input.focus(a), s.input.focused]).toEqual([true, true, a]);
    expect(s.take()).toBe('a:focus');
    expect(s.input.focus(off)).toBe(false);
    expect(s.input.focused).toBe(a);
    expect(s.input.focus(null)).toBe(true);
    expect(s.take()).toBe('a:blur');
  });

  it('reveals the control in everything around it', () => {
    const s = setup();
    const a = s.box('a', { x: 1, y: 1, ...button });
    const inner = s.box('inner', { x: 1, y: 0, width: 6, height: 3 }, [a]);
    s.show(s.box('outer', { x: 2, y: 2, width: 9, height: 4 }, [inner]));
    s.input.focus(a);
    expect(s.take()).toBe('a:focus inner:reveal@1,1,3x1');
    // The outer one hears where it is after the inner one has scrolled.
    a.update({ ...a.props, x: 0 });
    s.frame();
    expect(s.take()).toBe('outer:reveal@1,1,3x1');
    s.frame();
    expect(s.take()).toBe('');
  });

  it('reveals nothing around a floating control', () => {
    const s = setup();
    const a = s.box('a', button);
    s.show(s.box('outer', { width: 9, height: 4 }, [s.floating('window', { width: 6, height: 3 }, [a])]));
    s.input.focus(a);
    for (let i = 0; i < 3; i++) s.frame();
    expect(s.take()).toBe('a:focus window:reveal@0,0,3x1');
  });

  it('moves with Tab, which wraps, and arrows, which do not', () => {
    const s = setup();
    const [a, b, c] = [0, 5, 10].map((x) => s.box(`b${x}`, { x, y: 0, focusable: true }));
    s.show(a, b, c);
    const press = (key: string, more?: Partial<UiKeyEvent>) => [s.key(key, more), s.input.focused];
    expect(press('Tab')).toEqual(['pass', null]);
    expect(s.input.moveFocus('previous')).toBe(true);
    expect(s.input.focused).toBe(c);
    expect(press('Tab')).toEqual(['used', a]);
    expect(press('Tab', { shift: true })).toEqual(['used', c]);
    expect(press('ArrowRight')).toEqual(['used', c]);
    expect(press('ArrowLeft')).toEqual(['used', b]);
    expect(press('ArrowLeft', { ctrl: true })).toEqual(['pass', b]);
    expect(s.input.moveFocus('up')).toBe(false);
    expect(press('Escape')).toEqual(['used', null]);
  });

  it('goes back to the game when the focused control goes, and to the first in a modal', () => {
    const s = setup();
    const a = s.box('a', button);
    s.show(a, s.box('b', { ...button, y: 2 }));
    s.input.focus(a);
    s.show();
    expect([s.input.focused, s.input.hasKeyboard]).toEqual([null, false]);
    const [x, y] = [s.box('x', button), s.box('y', { ...button, y: 1 })];
    const menu = s.window('menu', modal(), [x, y]);
    s.show(menu);
    s.input.focus(y);
    menu.setChildren([x]);
    s.frame();
    expect(s.input.focused).toBe(x);
  });
});

describe('modals', () => {
  const scene = (options?: ModalOptions) => {
    const s = setup();
    const [m1, m2, d1] = [s.box('m1', button), s.box('m2', { ...button, y: 1 }), s.box('d1', button)];
    const withOptions = (next?: ModalOptions) => ({ id: 'menu', x: 8, y: 0, ...modal(next) });
    return {
      ...s,
      behind: s.box('behind', { ...button, y: 7 }),
      menu: s.window('menu', withOptions(options), [m1, m2]),
      dialog: s.dialog('dialog', { x: 14, y: 0, ...modal() }, [d1]),
      m1, m2, d1, withOptions,
    };
  };

  it('takes the focus, keeps it and gives it back', () => {
    const s = scene();
    s.show(s.behind);
    s.input.focus(s.behind);
    s.show(s.behind, s.menu);
    expect([s.input.modal, s.input.focused]).toEqual([s.menu, s.m1]);
    expect([s.input.focus(s.behind), s.input.focus(null)]).toEqual([false, false]);
    s.key('Tab');
    s.key('Tab');
    expect(s.input.focused).toBe(s.m1);
    s.show(s.behind);
    expect([s.input.modal, s.input.focused]).toEqual([null, s.behind]);
  });

  it('starts at initialFocus, and gives the keyboard back to the game when unmounted', () => {
    const s = scene();
    s.menu.update(s.withOptions({ initialFocus: s.m2 }));
    s.show(s.behind, s.menu);
    expect(s.input.focused).toBe(s.m2);
    s.show(s.behind);
    expect([s.input.focused, s.input.hasKeyboard]).toEqual([null, false]);
  });

  it.each(['the top first', 'the bottom first', 'both at once', 'both opened at once'])('gives the focus back: %s', (how) => {
    const s = scene();
    s.show(s.behind);
    s.input.focus(s.behind);
    if (how !== 'both opened at once') s.show(s.behind, s.menu);
    if (how === 'the top first') s.input.focus(s.m2);
    s.show(s.behind, s.menu, s.dialog);
    expect([s.input.modal, s.input.focused]).toEqual([s.dialog, s.d1]);
    if (how === 'the top first') {
      s.show(s.behind, s.menu);
      expect([s.input.modal, s.input.focused]).toEqual([s.menu, s.m2]);
    } else if (how === 'the bottom first') {
      s.show(s.behind, s.dialog);
      expect([s.input.modal, s.input.focused]).toEqual([s.dialog, s.d1]);
    }
    s.show(s.behind);
    expect([s.input.modal, s.input.focused]).toEqual([null, s.behind]);
  });

  it('leaves the front one in charge when one opens behind it', () => {
    const s = scene();
    s.show(s.behind);
    s.input.focus(s.behind);
    s.show(s.behind, s.dialog);
    s.show(s.behind, s.dialog, s.menu);
    expect([s.input.modal, s.input.focused]).toEqual([s.dialog, s.d1]);
    s.show(s.behind, s.menu);
    expect([s.input.modal, s.input.focused]).toEqual([s.menu, s.m1]);
    s.show(s.behind);
    expect(s.input.focused).toBe(s.behind);
  });

  it('blocks a press outside, and closes on it only when asked', () => {
    const onDismiss = vi.fn();
    const s = scene({ onDismiss });
    s.show(s.behind, s.menu);
    s.take();
    s.click(0, 7);
    s.wheel(0, 7, 1);
    expect(s.take()).toBe('');
    expect(onDismiss).not.toHaveBeenCalled();
    s.menu.update(s.withOptions({ onDismiss, dismissOnOutside: true }));
    s.down(0, 7);
    expect(onDismiss.mock.calls).toEqual([['outside']]);
    expect(s.input.over(0, 5)).toBe('ui');
  });

  it('counts the cells of a modal as inside while its layer is hidden', () => {
    const onDismiss = vi.fn();
    const s = scene({ onDismiss, dismissOnOutside: true });
    s.show(s.menu);
    // As while it opens: its layer is hidden and a temporary frame is there instead.
    s.menu.layer!.set({ visible: false });
    s.down(13, 2);
    expect(onDismiss).not.toHaveBeenCalled();
    s.down(14, 2);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape unless told not to', () => {
    const onDismiss = vi.fn();
    const s = scene({ onDismiss });
    s.show(s.menu);
    expect([s.key('Escape', { repeat: true }), s.key('Escape')]).toEqual(['blocked', 'used']);
    expect(onDismiss.mock.calls).toEqual([['escape']]);
    expect(s.input.modal).toBe(s.menu);
    s.menu.update(s.withOptions({ onDismiss, dismissOnEscape: false }));
    expect(s.key('Escape')).toBe('used');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('works with nothing to focus in it', () => {
    const s = scene();
    s.show(s.behind);
    s.input.focus(s.behind);
    s.show(s.behind, s.window('empty', modal()));
    expect([s.input.focused, s.input.hasKeyboard]).toEqual([null, true]);
    s.take();
    expect([s.key('Tab'), s.key('x')]).toEqual(['used', 'blocked']);
    expect(s.take()).toBe('empty:Tab empty:x');
    s.show(s.behind);
    expect(s.input.focused).toBe(s.behind);
  });
});

describe('keys', () => {
  it('asks the control, then moves, then runs shortcuts', () => {
    const s = setup();
    const inner = s.box('inner', { ...button, keys: ['a', 'ArrowLeft'] });
    const other = s.box('other', { ...button, x: 4, y: 0 });
    s.show(s.box('outer', { width: 9, height: 3, keys: ['b'] }, [inner, other]));
    const ran: string[] = [];
    for (const key of ['a', 'b', 'c', 'ArrowRight']) s.input.shortcut(key, () => void ran.push(key));
    s.input.focus(inner);
    s.take();
    expect([s.key('a'), s.key('b'), s.key('c'), s.key('d')]).toEqual(['used', 'used', 'used', 'pass']);
    expect(s.take()).toBe('inner:a inner:b outer:b inner:c outer:c inner:d outer:d');
    expect([s.key('ArrowLeft'), s.input.focused]).toEqual(['used', inner]);
    expect([s.key('ArrowRight'), s.input.focused]).toEqual(['used', other]);
    expect(ran).toEqual(['c']);
  });

  it('runs the newest shortcut that wants the key, once per press, and only some under a modal', () => {
    const s = setup();
    const ran: string[] = [];
    s.input.shortcut('m', () => void ran.push('old'));
    const stop = s.input.shortcut('m', () => {
      ran.push('new');
      return false;
    });
    expect([s.key('m'), s.key('m', { repeat: true })]).toEqual(['used', 'pass']);
    expect(ran.splice(0)).toEqual(['new', 'old']);
    stop();
    s.input.shortcut('k', () => void ran.push('k'), { whileModal: true });
    s.show(s.window('menu', modal()));
    expect([s.key('m'), s.key('k')]).toEqual(['blocked', 'used']);
    expect(ran).toEqual(['k']);
    expect(() => s.input.shortcut('', () => {})).toThrow('Invalid shortcut');
  });

  it('knows what presses a button', () => {
    const none = { shift: false, ctrl: false, alt: false, meta: false, repeat: false, code: '' };
    const is = (key: string, more = {}) => isActivateKey({ ...none, key, ...more });
    expect([is('Enter'), is(' ', { shift: true })]).toEqual([true, true]);
    expect([is('Enter', { repeat: true }), is(' ', { ctrl: true }), is('a')]).toEqual([false, false, false]);
  });
});

it('tells subscribers once per call that changed something', () => {
  const s = setup();
  const [a, b] = [s.box('a', button), s.box('b', { ...button, y: 2 })];
  s.show(a, b);
  const listener = vi.fn();
  const stop = s.input.subscribe(listener);
  s.input.focus(a);
  s.input.focus(a);
  s.input.focus(b);
  expect(listener).toHaveBeenCalledTimes(2);
  s.move(0, 0);
  s.move(1, 0);
  expect(listener).toHaveBeenCalledTimes(3);
  s.show(a, s.window('menu', modal(), [s.box('m', button)]));
  expect(listener).toHaveBeenCalledTimes(4);
  stop();
  s.show();
  expect(listener).toHaveBeenCalledTimes(4);
});

describe('handlers that throw', () => {
  it.each(['enter', 'down', 'move', 'up', 'click', 'leave'])('ends clean after an error in %s', (where) => {
    const s = setup();
    const a = s.box('a', { ...button, throwsIn: [where] });
    s.show(a);
    const errors: unknown[] = [];
    const attempt = (run: () => void) => {
      try {
        run();
      } catch (error) {
        errors.push((error as Error).message);
      }
    };
    attempt(() => s.move(0, 0));
    attempt(() => s.down(0, 0));
    attempt(() => s.move(1, 0));
    attempt(() => s.up(1, 0));
    attempt(() => s.move(9, 7));
    expect(new Set(errors)).toEqual(new Set([`broken in ${where}`]));
    idle(a);
    const told = s.take();
    expect(told).toContain('a:leave');
    if (where !== 'down') expect(told).toContain('a:up*1 a:click*1');
    // Nothing is left over for the next press.
    const b = s.box('b', button);
    s.show(b);
    s.click(0, 0);
    expect(s.take()).toContain('b:click*1');
  });

  it('cancels a press although the control throws in it', () => {
    const s = setup();
    const a = s.box('a', { ...button, throwsIn: ['cancel', 'leave', 'blur'] });
    s.show(a);
    s.input.focus(a);
    s.down(0, 0);
    s.take();
    expect(() => s.show()).toThrow('broken in cancel');
    expect(s.take()).toBe('a:cancel a:leave a:blur');
    s.input.rehit();
    expect([s.input.hovered, s.input.focused, s.input.hasKeyboard]).toEqual([null, null, false]);
    expect(() => s.frame()).not.toThrow();
  });

  it('moves the focus although both controls throw', () => {
    const s = setup();
    const a = s.box('a', { ...button, throwsIn: ['blur', 'key'] });
    const b = s.box('b', { ...button, y: 2, throwsIn: ['focus'] });
    s.show(a, b);
    s.input.focus(a);
    expect(() => s.key('Tab')).toThrow('broken in key');
    expect([s.input.focused, a.view.focused, b.view.focused]).toEqual([b, false, true]);
  });

  it('opens and closes a modal although its options throw later', () => {
    const s = setup();
    const boom = () => {
      throw new Error('boom');
    };
    s.show(s.window('menu', modal({ onDismiss: boom, dismissOnOutside: true }), [s.box('m', button)]));
    expect(() => s.down(9, 7)).toThrow('boom');
    expect(() => s.key('Escape')).toThrow('boom');
    s.show();
    expect(s.input.hasKeyboard).toBe(false);
  });
});

it('lets a handler move the focus itself', () => {
  const s = setup();
  const b = s.box('b', { ...button, y: 2 });
  const a = s.box('a', { ...button, onEvent: ({ type }: UiPointerEvent) => void (type === 'click' && s.input.focus(b)) });
  s.show(a, b);
  s.input.focus(a);
  s.click(0, 0);
  expect(s.input.focused).toBe(b);
});

it('does nothing any more once destroyed', () => {
  const s = setup();
  const a = s.box('a', button);
  s.show(a);
  s.input.focus(a);
  s.down(0, 0);
  s.take();
  expect(s.ui.input).toBe(s.input);
  s.input.destroy();
  s.input.destroy();
  expect(s.ui.input).toBeNull();
  idle(a);
  s.up(0, 0);
  expect([s.input.focus(a), s.key('Enter'), s.input.over(0, 0), s.take()]).toEqual([false, 'pass', 'outside', '']);
});

describe('a hidden field', () => {
  const options = { multiline: false, password: false, onChange: () => {} };
  /** Two boxes that open a field when they are focused, and leave the key 'a' to it. */
  function fields() {
    const opened: (string | null)[] = [];
    const def: ControlDef<{ id: string; floats?: boolean }> = {
      name: 'typed',
      focusable: () => true,
      onFocus: (c) => void opened.push(c.ui!.input!.openField(c.node, options) ? c.props.id : null),
      onKey: (_c, { key }) => (key === 'a' ? 'native' : false),
      modal: (c) => (c.props.floats ? {} : null),
    };
    const [a, b] = ['a', 'b'].map((id, i) => createNode(def, { id, x: 0, y: i, width: 3, height: 1 }));
    const front = createNode({ ...def, layer: 100 } as typeof def, { id: 'front', floats: true, width: 3, height: 1 });
    const t = testControl(stack, { width: 'fill', height: 'fill' }, { children: [a, b] });
    return { t, a, b, front, opened };
  }

  it('leaves a native key to the browser and runs nothing else', () => {
    const { t, a } = fields();
    const run = vi.fn();
    t.input.shortcut('a', run);
    expect(t.key('a')).toBe('used');
    t.input.focus(a);
    expect(t.key('a')).toBe('blocked');
    expect(run).toHaveBeenCalledTimes(1);
    expect(t.field!.focused).toBe(1);
    expect(t.key('F5')).toBe('blocked');
  });

  it('is only for the focused control, one at a time', () => {
    const { t, a, b, opened } = fields();
    expect(t.input.openField(a, options)).toBeNull();
    t.input.focus(a);
    const first = t.field!;
    expect(t.input.openField(b, options)).toBeNull();
    t.input.openField(a, options);
    expect(first.closed).toBe(true);
    const second = t.field!;
    t.input.focus(b);
    expect([second.closed, t.field!.closed]).toEqual([true, false]);
    t.input.focus(null);
    expect(t.field).toBeNull();
    expect(opened).toEqual(['a', 'b']);
  });

  it('is closed when its control goes, another modal opens, or all ends', () => {
    const { t, a, b, front } = fields();
    t.input.focus(a);
    const first = t.field!;
    t.node.setChildren([b]);
    t.frame();
    expect(first.closed).toBe(true);
    t.input.focus(b);
    const second = t.field!;
    t.node.setChildren([b, front]);
    t.frame();
    expect(second.closed).toBe(true);
    expect(t.field!.closed).toBe(false);
    t.node.setChildren([b]);
    t.frame();
    const back = t.field!;
    expect(t.input.focused).toBe(b);
    t.input.destroy();
    expect(back.closed).toBe(true);
    expect(t.input.openField(b, options)).toBeNull();
  });
});
