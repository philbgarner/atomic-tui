// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLayerStack } from '../buffer/layers';
import type { ControlDef } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { fakeRenderer, manualFrames } from '../ui/testControl';
import { createUi } from '../ui/ui';
import { attachInput, createInput, type Input } from './input';

// The canvas is 210 x 100 px at (0, 0): 20 x 10 cells of 10 x 10, and a strip of 10 px at the right.
const SIZE = { width: 210, height: 100 };

let stops: (() => void)[] = [];
beforeEach(() => {
  document.body.innerHTML = '';
});
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  vi.restoreAllMocks();
});

const MOUSE_EVENTS = ['mousemove', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'wheel'];
const HEARD = [
  'pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'keydown', 'keyup', ...MOUSE_EVENTS,
  'pointerout', 'mouseout', 'pointerleave', 'mouseleave',
];

/** A page with a game, the canvas over it, and a 4 x 2 button at cell (2, 2). */
function setup({ trustAll = true, onBox }: { trustAll?: boolean; onBox?: (type: string) => void } = {}) {
  document.body.innerHTML = '<div id="wrap"><div id="game"><p id="part"></p></div><div id="ui"></div></div>';
  const find = (id: string) => document.getElementById(id)!;
  const [game, part] = [find('game'), find('part')];
  const canvas = document.createElement('canvas');
  find('ui').append(canvas);
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    ...SIZE, x: 0, y: 0, left: 0, top: 0, right: SIZE.width, bottom: SIZE.height, toJSON: () => null,
  });
  const captured = new Set<number>();
  canvas.setPointerCapture = (id) => void captured.add(id);
  canvas.releasePointerCapture = (id) => void captured.delete(id);
  canvas.hasPointerCapture = (id) => captured.has(id);

  /** Host HTML on top of the canvas. */
  let cover: Element | null = null;
  document.elementFromPoint = vi.fn(() => cover ?? (canvas.style.pointerEvents === 'auto' ? canvas : part));

  const base = fakeRenderer(20, 10);
  const renderer = Object.assign(base, {
    canvas,
    clientToCell: (x: number, y: number) => (x < 200 && y < 100 ? { x: Math.floor(x / 10), y: Math.floor(y / 10) } : null),
    cellToClient: (x: number, y: number) => ({ x: x * 10, y: y * 10, width: 10, height: 10 }),
  });
  const manual = manualFrames();
  const layers = createLayerStack();
  const ui = createUi({ renderer, layers, scheduler: manual.scheduler });
  const options = { renderer, layers, ui, scheduler: manual.scheduler };
  const input: Input = trustAll ? attachInput(options, () => true) : createInput(options);
  stops.push(() => input.destroy(), () => ui.destroy());

  const told: string[] = [];
  const box: ControlDef<{ keys?: string[]; open?: boolean }> = {
    name: 'box',
    focusable: () => true,
    onPointer(_c, event) {
      told.push(event.type);
      onBox?.(event.type);
      return event.type === 'down';
    },
    onWheel: (_c, event) => void told.push(`wheel ${event.cols},${event.rows}`),
    onKey: (c, event) => c.props.keys?.includes(event.key),
    modal: (c) => (c.props.open ? {} : null),
  };
  const button = createNode(box, { x: 2, y: 2, width: 4, height: 2, keys: ['Enter'] });
  const menu = createNode({ ...box, layer: 100 } as typeof box, { x: 10, y: 5, width: 4, height: 2, open: true });
  const show = (...nodes: UiNode[]) => {
    ui.root.setChildren(nodes);
    manual.frame();
  };
  show(button);

  const heard: string[] = [];
  const hear = (event: Event) => void heard.push(event.type);
  for (const type of HEARD) game.addEventListener(type, hear);

  let buttons = 0;
  /** Send an event as the browser would, to what is under the point unless told otherwise. */
  const send = (type: string, x = 0, y = 0, init: PointerEventInit & WheelEventInit & { to?: EventTarget; fingers?: number[] } = {}) => {
    const { to = canvas.style.pointerEvents === 'auto' ? canvas : part, ...rest } = init;
    const Kind = type.startsWith('pointer') ? PointerEvent : type === 'wheel' ? WheelEvent : type.startsWith('touch') ? Event : MouseEvent;
    if (type === 'pointerdown') buttons = 1;
    if (type === 'pointerup' || type === 'pointercancel') buttons = 0;
    const event = new Kind(type, {
      bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', buttons,
      detail: type === 'click' ? 1 : 0, ...rest,
    } as PointerEventInit);
    // happy-dom's wheel events have no position and no modifiers.
    if (type === 'wheel') Object.assign(event, { clientX: x, clientY: y, ctrlKey: init.ctrlKey ?? false });
    if (type.startsWith('touch')) Object.assign(event, { changedTouches: (init.fingers ?? [0]).map((identifier) => ({ identifier })) });
    to.dispatchEvent(event);
    return event;
  };
  const key = (type: 'keydown' | 'keyup' | 'keypress', name: string, init: KeyboardEventInit = {}, to: EventTarget = part) => {
    const event = new KeyboardEvent(type, { key: name, code: name, bubbles: true, cancelable: true, composed: true, ...init });
    to.dispatchEvent(event);
    return event;
  };
  return {
    input, ui, layers, manual, frame: () => manual.frame(), canvas, captured, game, part, button, menu, show, send, key,
    heard: () => heard.splice(0),
    told: () => told.splice(0),
    cover(element: Element | null) {
      cover = element;
    },
  };
}
const OVER = [30, 30] as const;
const OUT = [150, 80] as const;

describe('the mouse', () => {
  it('gives the page what is outside and nothing that is on the UI', () => {
    const s = setup();
    const all = (x: number, y: number) => {
      for (const type of ['pointermove', 'mousemove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'wheel']) {
        send(type, x, y);
      }
    };
    const prevented: string[] = [];
    const send = (type: string, x: number, y: number) => {
      const event = s.send(type, x, y, { button: type === 'contextmenu' ? 2 : 0, deltaY: 10 });
      if (event.defaultPrevented) prevented.push(type);
      expect(s.input.owns(event)).toBe(x === OVER[0]);
    };
    all(...OUT);
    expect(s.heard()).toHaveLength(11);
    expect(prevented).toEqual([]);
    all(...OVER);
    // The first move was aimed at the canvas already.
    expect(s.heard()).toEqual([]);
    expect(prevented).toEqual(['mousedown', 'contextmenu', 'wheel']);
    expect(s.told()).toEqual(['enter', 'move', 'down', 'up', 'click', 'wheel 0,1']);
    s.send('pointermove', ...OUT);
    expect(s.told()).toEqual(['leave']);
    expect(s.canvas.style.pointerEvents).toBe('none');
  });

  it('keeps a drag with the side it started on', () => {
    const s = setup();
    s.send('pointerdown', ...OUT);
    s.send('pointermove', ...OVER);
    s.send('mousemove', ...OVER);
    s.send('pointerup', ...OVER);
    expect(s.heard()).toEqual(['pointerdown', 'pointermove', 'mousemove', 'pointerup']);
    expect(s.told()).toEqual([]);
    s.send('pointermove', ...OVER);
    s.send('pointerdown', ...OVER);
    expect([...s.captured]).toEqual([1]);
    s.send('pointermove', ...OUT);
    s.send('pointermove', -50, 500);
    s.send('pointerup', ...OUT);
    s.send('mouseup', ...OUT);
    s.send('click', ...OUT);
    expect(s.heard()).toEqual([]);
    expect(s.told()).toEqual(['enter', 'move', 'down', 'leave', 'move', 'move', 'up']);
  });

  it('leaves host HTML over the canvas alone, and puts the canvas back', () => {
    const s = setup();
    const button = document.createElement('button');
    s.game.append(button);
    s.cover(button);
    s.send('pointermove', ...OVER, { to: button });
    expect(s.canvas.style.pointerEvents).toBe('none');
    expect(s.input.ownerAt(...OVER)).toBe('outside');
    s.cover(null);
    expect([s.input.ownerAt(...OVER), s.input.ownerAt(...OUT), s.input.ownerAt(205, 30), s.input.ownerAt(-1, 30)]).toEqual([
      'ui', 'outside', 'outside', 'outside',
    ]);
    expect(s.canvas.style.pointerEvents).toBe('none');
    // An open modal has everything on the canvas, but still not what is on top.
    s.show(s.button, s.menu);
    expect([s.input.ownerAt(...OUT), s.input.ownerAt(205, 30), s.input.ownerAt(-1, 30)]).toEqual(['ui', 'ui', 'outside']);
    s.cover(button);
    expect(s.input.ownerAt(...OUT)).toBe('outside');
  });

  it('never takes events the page made itself', () => {
    const s = setup({ trustAll: false });
    s.send('click', ...OVER);
    s.send('contextmenu', ...OVER);
    s.key('keydown', 'a');
    expect(s.heard()).toEqual(['click', 'contextmenu', 'keydown']);
    expect(s.told()).toEqual([]);
  });

  it('scrolls whole cells, and lets the browser zoom', () => {
    const s = setup();
    const wheel = (deltaY: number, more: WheelEventInit = {}) => s.send('wheel', ...OVER, { deltaY, ...more });
    wheel(4);
    expect(wheel(4).defaultPrevented).toBe(true);
    wheel(4);
    wheel(2, { deltaMode: 1 });
    wheel(1, { deltaMode: 2 });
    expect(wheel(50, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(s.told()).toEqual(['wheel 0,1', 'wheel 0,2', 'wheel 0,10']);
    expect(s.heard()).toEqual([]);
  });

  it('keeps each finger on the side it came down on', () => {
    const s = setup();
    const down = (at: readonly [number, number], id: number) => {
      s.send('pointerdown', ...at, { pointerType: 'touch', pointerId: id + 10 });
      s.send('touchstart', ...at, { fingers: [id] });
    };
    down(OUT, 0);
    s.heard();
    down(OVER, 1);
    s.send('touchmove', ...OUT, { fingers: [1] });
    expect(s.heard()).toEqual([]);
    s.send('touchmove', ...OVER, { fingers: [0] });
    s.send('touchmove', ...OVER, { fingers: [0, 1] });
    s.send('touchend', ...OUT, { fingers: [1] });
    s.send('touchend', ...OVER, { fingers: [0] });
    expect(s.heard()).toEqual(['touchmove', 'touchmove', 'touchend']);
    // Browsers use the numbers again.
    s.send('pointerup', ...OUT, { pointerType: 'touch', pointerId: 10 });
    s.send('pointerup', ...OUT, { pointerType: 'touch', pointerId: 11 });
    down(OUT, 1);
    s.send('touchcancel', ...OUT, { fingers: [1] });
    expect(s.heard().slice(-2)).toEqual(['touchstart', 'touchcancel']);
  });

  it('takes touches on the UI and leaves the canvas switched off for them', () => {
    const s = setup();
    const touch = { pointerType: 'touch' };
    s.send('pointerdown', ...OVER, touch);
    expect(s.send('touchstart').defaultPrevented).toBe(true);
    s.send('pointerup', ...OVER, touch);
    expect(s.told()).toEqual(['down', 'up', 'click']);
    expect(s.heard()).toEqual([]);
    expect(s.canvas.style.pointerEvents).toBe('none');
    s.send('pointerdown', ...OUT, touch);
    expect(s.send('touchstart').defaultPrevented).toBe(false);
  });
});

describe('events that have no place of their own', () => {
  it('lets the page have a click made with the keyboard', () => {
    const s = setup();
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) s.send(type, ...OVER);
    expect(s.heard()).toEqual([]);
    s.send('click', 0, 0, { detail: 0, to: s.part });
    expect(s.heard()).toEqual(['click']);
  });

  it('gives a game that has locked the mouse everything, but not under a modal', () => {
    const s = setup();
    let lock: Element | null = s.game;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => lock });
    stops.push(() => Reflect.deleteProperty(document, 'pointerLockElement'));
    for (const type of ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'wheel']) s.send(type, ...OVER);
    expect(s.heard()).toEqual(['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'wheel']);
    s.show(s.button, s.menu);
    s.send('pointermove', ...OVER);
    expect(s.heard()).toEqual([]);
    s.show(s.button);
    lock = null;
    s.send('pointermove', ...OVER);
    expect(s.input.hovered).toBe(s.button);
  });

  it('says who gets an event before the library has seen it', () => {
    const s = setup();
    // Never sent, so the library doesn't know them.
    const ask = (at: readonly [number, number]) =>
      ['mouseup', 'click'].map((type) => s.input.owns(new MouseEvent(type, { clientX: at[0], clientY: at[1], detail: 1 })));
    s.send('pointerdown', ...OUT);
    s.send('pointerup', ...OVER);
    expect(ask(OVER)).toEqual([false, false]);
    s.send('pointerdown', ...OVER);
    s.send('pointerup', ...OUT);
    expect(ask(OUT)).toEqual([true, true]);
  });
});

describe('a press that ends badly', () => {
  it('is over when the pointer moves with no button down', () => {
    const s = setup();
    s.send('pointerdown', ...OUT, { button: 2 });
    s.send('pointermove', ...OVER, { buttons: 0 });
    expect(s.input.hovered).toBe(s.button);
    s.send('pointerdown', ...OVER);
    s.told();
    s.send('pointermove', ...OUT, { buttons: 0 });
    expect(s.told()).toEqual(['cancel', 'leave']);
    expect([s.button.view.pressed, s.captured.size]).toEqual([false, 0]);
  });

  it('stays off the page although a handler throws, and leaves nothing behind', () => {
    const broken = vi.fn();
    const onError = (event: ErrorEvent) => {
      broken(event.message);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    stops.push(() => window.removeEventListener('error', onError));
    const s = setup({
      onBox(type) {
        throw new Error(type);
      },
    });
    const quietly = (type: string, x: number, y: number) => {
      try {
        s.send(type, x, y);
      } catch {
        // happy-dom throws from dispatchEvent; a browser reports the error.
      }
    };
    for (const type of ['pointermove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) quietly(type, ...OVER);
    quietly('pointermove', ...OUT);
    expect(s.heard()).toEqual([]);
    expect([s.button.view.hovered, s.button.view.pressed, s.canvas.style.pointerEvents]).toEqual([false, false, 'none']);
    s.send('pointermove', ...OUT);
    expect(s.heard()).toEqual(['pointermove']);
  });

  it.each(['removed', 'hidden', 'disabled'])('keeps the rest of a press whose control is %s from the page', (how) => {
    const s = setup();
    s.send('pointermove', ...OVER);
    s.send('pointerdown', ...OVER);
    if (how === 'removed') s.show();
    else {
      s.button.update({ ...s.button.props, [how === 'hidden' ? 'hidden' : 'disabled']: true });
      s.frame();
    }
    expect(s.told()).toEqual(['enter', 'move', 'down', 'cancel', 'leave']);
    expect(s.button.view.pressed).toBe(false);
    for (const type of ['pointermove', 'pointerup', 'mouseup', 'click']) s.send(type, ...OVER);
    expect(s.heard()).toEqual([]);
    expect(s.told()).toEqual([]);
    // The next one is the page's where nothing is left.
    s.send('pointermove', ...OUT);
    s.send('pointerdown', ...OUT);
    s.send('click', ...OUT);
    expect(s.heard().slice(-2)).toEqual(['pointerdown', 'click']);
  });

  it('is cancelled when the window loses the focus', () => {
    const s = setup();
    s.send('pointerdown', ...OVER);
    s.part.dispatchEvent(new Event('blur'));
    expect(s.told()).toEqual(['down', 'enter']);
    window.dispatchEvent(new Event('blur'));
    expect(s.told()).toEqual(['cancel']);
    expect([s.captured.size, s.canvas.style.pointerEvents]).toEqual([0, 'none']);
  });

  it('lets go of the pointer when destroyed', () => {
    const s = setup();
    s.send('pointerdown', ...OVER);
    s.input.destroy();
    expect([s.captured.size, s.button.view.pressed]).toEqual([0, false]);
  });
});

describe('the leave that never comes', () => {
  const LEAVE = ['pointerout', 'mouseout', 'pointerleave', 'mouseleave'];

  it('is sent two frames later, only inside what does not hold the canvas', () => {
    const s = setup();
    const outside = vi.fn();
    for (const type of ['pointerleave', 'mouseleave']) document.getElementById('wrap')!.addEventListener(type, outside);
    s.send('pointermove', ...OUT);
    s.send('pointermove', ...OVER, { to: s.part });
    s.heard();
    s.frame();
    expect(s.heard()).toEqual([]);
    s.frame();
    expect(s.heard()).toEqual(LEAVE);
    expect(outside).not.toHaveBeenCalled();
    s.frame();
    s.frame();
    expect(s.heard()).toEqual([]);
  });

  it('is not sent when the browser did, or the pointer went back', () => {
    const s = setup();
    s.send('pointermove', ...OVER, { to: s.part });
    s.send('pointerover', ...OVER, { to: s.canvas });
    s.frame();
    s.frame();
    s.send('pointermove', ...OUT, { to: s.part });
    s.send('pointermove', ...OVER, { to: s.part });
    s.send('pointermove', ...OUT, { to: s.part });
    s.heard();
    s.frame();
    s.frame();
    expect(s.heard()).toEqual([]);
  });

  it('is sent when a control appears under a still pointer', () => {
    const s = setup();
    s.show();
    s.send('pointermove', ...OVER);
    s.heard();
    s.show(s.button);
    s.frame();
    expect([s.canvas.style.pointerEvents, s.input.hovered]).toEqual(['auto', s.button]);
    expect(s.told()).toEqual(['enter']);
    s.frame();
    s.frame();
    expect(s.heard()).toEqual(LEAVE);
    s.show();
    s.frame();
    expect([s.canvas.style.pointerEvents, s.input.hovered]).toEqual(['none', null]);
  });
});

it('ends hover when the pointer leaves the page, and then rests', () => {
  const s = setup();
  s.send('pointermove', ...OVER);
  s.send('pointerout', ...OVER, { relatedTarget: s.part });
  expect(s.input.hovered).toBe(s.button);
  s.send('pointerout', ...OVER, { relatedTarget: null });
  expect([s.input.hovered, s.canvas.style.pointerEvents]).toEqual([null, 'none']);
  s.send('pointermove', ...OVER);
  for (let i = 0; i < 6; i++) s.frame();
  expect(s.manual.waiting).toBe(false);
});

describe('keys', () => {
  it('reach the page until the UI has the keyboard', () => {
    const s = setup();
    expect(s.key('keydown', 'Enter').defaultPrevented).toBe(false);
    s.key('keyup', 'Enter');
    expect(s.heard()).toEqual(['keydown', 'keyup']);
    s.input.focus(s.button);
    const used = s.key('keydown', 'Enter');
    expect([used.defaultPrevented, s.input.owns(used)]).toEqual([true, true]);
    s.key('keyup', 'Enter');
    expect(s.heard()).toEqual([]);
    s.key('keydown', 'x');
    s.key('keyup', 'x');
    expect(s.heard()).toEqual(['keydown', 'keyup']);
  });

  it('that are held are let go of for the game once, when a modal opens', () => {
    const s = setup();
    s.key('keydown', 'w');
    s.key('keydown', 'w', { repeat: true });
    expect(s.heard()).toEqual(['keydown', 'keydown']);
    const up = vi.fn();
    document.addEventListener('keyup', up);
    stops.push(() => document.removeEventListener('keyup', up));
    s.show(s.button, s.menu);
    expect(up.mock.calls.map(([event]) => [event.key, event.code, event.target])).toEqual([['w', 'w', s.part]]);
    expect(s.heard()).toEqual(['keyup']);
    expect(s.key('keydown', 'w', { repeat: true }).defaultPrevented).toBe(true);
    s.key('keyup', 'w');
    // One held as the menu closes doesn't start the game walking.
    s.key('keydown', 'd');
    s.show(s.button);
    s.key('keydown', 'd', { repeat: true });
    s.key('keyup', 'd');
    expect(s.heard()).toEqual([]);
    s.key('keydown', 'd');
    expect(s.heard()).toEqual(['keydown']);
  });

  it('are also let go of when a modal opens over a focused control', () => {
    const s = setup();
    s.input.focus(s.button);
    s.key('keydown', 'w');
    let owned: boolean | null = null;
    const listener = (event: Event) => {
      owned = s.input.owns(event);
    };
    document.addEventListener('keyup', listener);
    stops.push(() => document.removeEventListener('keyup', listener));
    s.show(s.button, s.menu);
    expect(s.heard()).toEqual(['keydown', 'keyup']);
    expect(owned).toBe(false);
  });

  it('are not left down by a shortcut that takes the keyboard and passes the key on', () => {
    const s = setup();
    s.input.shortcut('w', () => {
      s.input.focus(s.button);
      return false;
    });
    s.key('keydown', 'w');
    s.key('keydown', 'w', { repeat: true });
    s.key('keyup', 'w');
    expect(s.heard()).toEqual([]);
  });

  it('typed with AltGr match a shortcut for the character', () => {
    const s = setup();
    const run = vi.fn();
    s.input.shortcut('[', run);
    const press = (altGraph: boolean) => {
      const event = new KeyboardEvent('keydown', { key: '[', code: 'Digit8', ctrlKey: true, altKey: true, bubbles: true });
      event.getModifierState = (name) => altGraph && name === 'AltGraph';
      s.part.dispatchEvent(event);
      s.key('keyup', '[', { code: 'Digit8' });
    };
    press(false);
    expect(run).not.toHaveBeenCalled();
    press(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it('that a modal blocks are not prevented', () => {
    const s = setup();
    s.show(s.menu);
    expect(s.key('keydown', 'F5').defaultPrevented).toBe(false);
    expect(s.key('keydown', 'Tab').defaultPrevented).toBe(true);
    expect(s.heard()).toEqual([]);
  });

  it("typed into the host's own field are the host's, also over a menu", () => {
    const s = setup();
    s.show(s.menu);
    const field = document.createElement('input');
    s.game.append(field);
    s.key('keydown', 'Tab', {}, field);
    s.key('keyup', 'Tab', {}, field);
    expect(s.heard()).toEqual(['keydown', 'keyup']);
    field.setAttribute('data-atomic-tui-field', '');
    s.key('keydown', 'Tab', {}, field);
    expect(s.heard()).toEqual([]);
    s.key('keydown', 'Tab', { isComposing: true });
    expect(s.heard()).toEqual(['keydown']);
  });

  describe('typed into a hidden field', () => {
    /** A control that opens one, and the field. */
    const typing = (keys: readonly string[] = ['a']) => {
      const s = setup();
      const def: ControlDef = {
        name: 'typed',
        focusable: () => true,
        onFocus: (c) => void c.ui!.input!.openField(c.node, { multiline: false, password: false, onChange: () => {} }),
        onKey: (_c, { key }) => (keys.includes(key) ? 'native' : false),
      };
      const node = createNode(def, { x: 0, y: 0, width: 3, height: 1 });
      s.show(s.button, node);
      return { ...s, node, field: () => s.canvas.parentElement!.querySelector('input') };
    };

    it('never reach the page, and are not prevented', () => {
      const s = typing();
      const heard = vi.fn();
      for (const type of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(type, heard, true);
      s.input.focus(s.node);
      const field = s.field()!;
      expect(document.activeElement).toBe(field);
      const events = [
        s.key('keydown', 'a', {}, field), s.key('keypress', 'a', {}, field), s.key('keyup', 'a', {}, field),
        // One it has no use for, and those of an input method.
        s.key('keydown', 'F5', {}, field), s.key('keyup', 'F5', {}, field),
        s.key('keydown', 'Enter', { isComposing: true }, field), s.key('keyup', 'Enter', { isComposing: true }, field),
      ];
      expect(events.map(({ defaultPrevented }) => defaultPrevented)).toEqual(events.map(() => false));
      expect(events.every((event) => s.input.owns(event))).toBe(true);
      // The key goes up after the field has gone.
      s.key('keydown', 'a', {}, field);
      s.input.focus(null);
      expect(s.field()).toBeNull();
      s.key('keyup', 'a', {}, document.body);
      expect(heard).not.toHaveBeenCalled();
      for (const type of ['keydown', 'keyup', 'keypress'] as const) window.removeEventListener(type, heard, true);
      s.input.focus(s.node);
      s.input.destroy();
      expect(s.field()).toBeNull();
    });

    it('do not include the key with which the page opened it', () => {
      const s = typing();
      s.game.addEventListener('keydown', () => void s.input.focus(s.node), { once: true });
      expect(s.key('keydown', 't').defaultPrevented).toBe(true);
      s.input.focus(null);
      s.input.shortcut('u', () => {
        s.input.focus(s.node);
        return false;
      });
      expect(s.key('keydown', 'u').defaultPrevented).toBe(true);
    });
  });

  it('take the focus from a button of the page', () => {
    const s = setup();
    const button = document.createElement('button');
    s.game.append(button);
    button.focus();
    s.input.focus(s.button);
    expect(document.activeElement).toBe(document.body);
  });

  it('of the context menu go with the keyboard', () => {
    const s = setup();
    expect(s.send('contextmenu').defaultPrevented).toBe(false);
    s.input.focus(s.button);
    expect(s.send('contextmenu').defaultPrevented).toBe(true);
  });
});

it('stops listening when destroyed, twice', () => {
  const s = setup();
  s.send('pointermove', ...OVER);
  s.heard();
  s.input.destroy();
  s.input.destroy();
  expect([s.canvas.style.pointerEvents, s.ui.input]).toEqual(['none', null]);
  const event = s.send('pointermove', ...OVER);
  s.frame();
  s.frame();
  expect(s.heard()).toEqual(['pointermove']);
  expect([s.input.owns(event), s.input.ownerAt(...OVER), s.input.focus(s.button)]).toEqual([false, 'outside', false]);
});
