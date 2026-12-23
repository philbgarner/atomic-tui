import type { LayerStack } from '../buffer/layers';
import { frames, type FrameScheduler } from '../frame';
import type { Renderer } from '../render/renderer';
import type { Ui } from '../ui/ui';
import { createController, type PointerInput, type UiInput } from './controller';
import { createDomField } from './domField';
import type { Modifiers, PointerKind } from './events';
import { createHeldKeys } from './heldKeys';
import { createRouter, type Side } from './router';
import { createWheelSteps } from './wheelSteps';

export interface InputOptions {
  renderer: Pick<Renderer, 'canvas' | 'grid' | 'clientToCell' | 'cellToClient'>;
  layers: LayerStack;
  ui: Ui;
  /** Default: the shared `frames`. */
  scheduler?: FrameScheduler;
}

export interface Input extends UiInput {
  /** Who gets the mouse at a point in client pixels. */
  ownerAt(clientX: number, clientY: number): Side;
  /** Whether the UI takes this event. For a listener that runs before the library's. */
  owns(event: Event): boolean;
  destroy(): void;
}

/** On a hidden DOM field of the library's own, whose keys are the UI's and not the host's. */
const FIELD = 'data-atomic-tui-field';
const FIELDS = 'input, textarea, select';

/** Listen to the mouse, touch and keyboard, for the controls in `ui`. What they don't use reaches the page as usual. */
export function createInput(options: InputOptions): Input {
  return attachInput(options, (event) => event.isTrusted);
}

const targetOf = (event: Event): EventTarget | null => event.composedPath()[0] ?? event.target;

const modifiersOf = (event: MouseEvent | KeyboardEvent): Modifiers => ({
  shift: event.shiftKey,
  ctrl: event.ctrlKey,
  alt: event.altKey,
  meta: event.metaKey,
});

const keyModifiersOf = (event: KeyboardEvent): Modifiers => {
  const modifiers = modifiersOf(event);
  // Windows reports AltGr as Ctrl and Alt, but here it only made the character.
  const typed = [...event.key].length === 1 && event.getModifierState('AltGraph');
  return typed ? { ...modifiers, ctrl: false, alt: false } : modifiers;
};

/** Typed into the hidden field of a control. */
function isOwnField(event: Event): boolean {
  const target = targetOf(event);
  return target instanceof HTMLElement && target.hasAttribute(FIELD);
}
/** An input method is working on the key (229), so it means nothing else. Safari sends such an Enter once it is done. */
const isComposed = (event: KeyboardEvent): boolean =>
  isOwnField(event) && (event.isComposing || event.keyCode === 229 || typeof event.key !== 'string');

/** Whether a key is typed into a field of the host's own, or isn't a key press to act on. */
function isHostKey(event: KeyboardEvent): boolean {
  // Filling in a form automatically sends a `keydown` without a key.
  if (event.isComposing || typeof event.key !== 'string') return true;
  const target = targetOf(event);
  if (!(target instanceof HTMLElement)) return false;
  return (target.isContentEditable || target.matches(FIELDS)) && !target.hasAttribute(FIELD);
}

function take(event: Event): void {
  event.stopImmediatePropagation();
}
function takeAndPrevent(event: Event): void {
  event.stopImmediatePropagation();
  if (event.cancelable) event.preventDefault();
}

interface HeldKey {
  key: string;
  code: string;
  location: number;
  target: EventTarget | null;
}

/** `createInput`, with a say in which events count. Tests need it: their events are never trusted. */
export function attachInput(options: InputOptions, isTrusted: (event: Event) => boolean): Input {
  const { renderer, layers, ui, scheduler = frames } = options;
  const { canvas } = renderer;
  const router = createRouter();
  const held = createHeldKeys<HeldKey>();
  const wheelSteps = createWheelSteps();
  let destroyed = false;

  /** Events sent by this module. They are for the page only. */
  const own = new WeakSet<Event>();
  /** Whether the UI got an event that was handled here. */
  const owned = new WeakMap<Event, boolean>();
  /** Where the pointer last was; null once it has left the page. */
  let pointer: { x: number; y: number; kind: PointerKind; id: number } | null = null;
  /** The presses that began on the UI. */
  const presses = new Map<number, PointerInput>();
  /** What the page thinks the pointer is over, until the browser says it has reached the canvas. */
  let left: Element | null = null;
  let keyboardTaken = false;
  /** The last key press left to the page. */
  let passedOn: KeyboardEvent | null = null;
  /** The fingers that came down on the UI, by `Touch.identifier`. */
  const fingers = new Set<number>();

  const controller = createController({
    ui,
    layers,
    onKeyboardTaken,
    createField(fieldOptions) {
      const host = canvas.parentElement;
      return host && createDomField({ host, cellRect: (col, row) => renderer.cellToClient(col, row) }, fieldOptions);
    },
  });

  // --- Who owns what ---

  const isTopAt = (x: number, y: number): boolean => {
    const { style } = canvas;
    const before = style.pointerEvents;
    style.pointerEvents = 'auto';
    try {
      return (canvas.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y) === canvas;
    } finally {
      style.pointerEvents = before;
    }
  };
  /** Who is under a point. The host's own HTML over the canvas is not the UI's. */
  const over = (x: number, y: number, target: EventTarget | null): Side => {
    // The game has locked the mouse for looking around: its position stands still and means nothing.
    const lock = document.pointerLockElement;
    if (lock && lock !== canvas && !controller.modal) return 'outside';
    const box = canvas.getBoundingClientRect();
    if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) return 'outside';
    // An open modal has the whole canvas, also the strip that is left over beside the cells.
    if (!controller.modal) {
      const cell = renderer.clientToCell(x, y);
      if (!cell || controller.over(cell.x, cell.y) === 'outside') return 'outside';
    }
    return target === canvas || isTopAt(x, y) ? 'ui' : 'outside';
  };
  /** The cell under a point, also outside the grid. Null when the canvas has no size. */
  const cellAt = (x: number, y: number): { col: number; row: number } | null => {
    const first = renderer.cellToClient(0, 0);
    if (!(first.width > 0 && first.height > 0)) return null;
    return { col: Math.floor((x - first.x) / first.width), row: Math.floor((y - first.y) / first.height) };
  };

  // --- The canvas and the leave that never comes ---

  // When the pointer stops right after it reached the UI, or a window opens under it, the browser tells the page nothing.
  const waitOneMore = (): void => scheduler.request(sendLeave);
  const sendLeave = (): void => {
    const element = left;
    if (!element?.isConnected || router.canvas !== 'auto') return;
    left = null;
    const send = (Kind: typeof MouseEvent, type: string, to: Element, bubbles: boolean): void => {
      const init: PointerEventInit = {
        bubbles,
        composed: bubbles,
        relatedTarget: canvas,
        pointerId: pointer?.id,
        pointerType: pointer?.kind,
        clientX: pointer?.x ?? 0,
        clientY: pointer?.y ?? 0,
      };
      const event = new Kind(type, init);
      own.add(event);
      to.dispatchEvent(event);
    };
    send(PointerEvent, 'pointerout', element, true);
    send(MouseEvent, 'mouseout', element, true);
    for (let at: Element | null = element; at && !at.contains(canvas); at = at.parentElement) {
      send(PointerEvent, 'pointerleave', at, false);
      send(MouseEvent, 'mouseleave', at, false);
    }
  };
  /** The browser goes by it from the next pointer event on, and shows the right cursor by itself. */
  const applyCanvas = (): void => {
    const { style } = canvas;
    if (style.pointerEvents === router.canvas) return;
    style.pointerEvents = router.canvas;
    if (router.canvas !== 'auto' || router.pressed || !left) return;
    scheduler.cancel(sendLeave);
    scheduler.request(waitOneMore);
  };

  // --- Things that change under a still pointer ---

  const rehit = (): void => {
    if (!pointer || pointer.kind === 'touch' || router.pressed) return;
    const { x, y, kind } = pointer;
    const side = over(x, y, null);
    router.rest(side);
    applyCanvas();
    const cell = side === 'ui' ? cellAt(x, y) : null;
    if (cell) controller.rehit({ ...cell, kind });
    else controller.pointerGone();
  };
  const requestRehit = (): void => {
    if (pointer && pointer.kind !== 'touch') scheduler.request(rehit);
  };

  // --- Pointer events ---

  /** Remember the pointer, and say who is under it. */
  const locate = (event: PointerEvent): { id: number; kind: PointerKind; over: Side } => {
    const kind = event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
    const target = targetOf(event);
    pointer = { x: event.clientX, y: event.clientY, kind, id: event.pointerId };
    if (kind !== 'touch' && event.type !== 'pointerup' && event.type !== 'pointercancel' && target !== canvas) {
      left = target instanceof Element ? target : null;
    }
    return { id: event.pointerId, kind, over: over(event.clientX, event.clientY, target) };
  };
  const toController = (event: PointerEvent, type: PointerInput['type'], kind: PointerKind): void => {
    const cell = cellAt(event.clientX, event.clientY);
    const { pointerId: id, button, timeStamp: time } = event;
    const last = presses.get(id);
    if (type === 'up' || type === 'cancel') presses.delete(id);
    if (!cell) {
      // Never leave a control pressed.
      if (last && !presses.has(id)) controller.pointer({ ...last, type: 'cancel' });
      return;
    }
    const input: PointerInput = { ...modifiersOf(event), type, id, kind, button, ...cell, time };
    if (type === 'down') presses.set(id, input);
    controller.pointer(input);
  };

  /** Forget the presses on the UI and let go of their pointers, also when `tell` throws for one. */
  const endPresses = (tell: (press: PointerInput) => void): void => {
    const ended = [...presses.values()];
    presses.clear();
    for (const { id } of ended) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    let failure: { error: unknown } | null = null;
    for (const press of ended) {
      try {
        tell(press);
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  };

  const onPointerMove = (event: PointerEvent): void => {
    const at = locate(event);
    // The browser kept the release to itself, for a menu of its own for example.
    if (at.kind !== 'touch' && event.buttons === 0 && router.holds(at.id)) {
      router.release(at);
      const lost = presses.get(at.id);
      presses.delete(at.id);
      if (canvas.hasPointerCapture(at.id)) canvas.releasePointerCapture(at.id);
      if (lost) controller.pointer({ ...lost, type: 'cancel' });
    }
    const side = router.move(at);
    applyCanvas();
    owned.set(event, side === 'ui');
    if (side === 'outside') return controller.pointerGone();
    take(event);
    toController(event, 'move', at.kind);
  };
  const onPointerDown = (event: PointerEvent): void => {
    const at = locate(event);
    const side = router.down(at);
    applyCanvas();
    owned.set(event, side === 'ui');
    if (side === 'outside') return controller.outsidePress();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone.
    }
    take(event);
    toController(event, 'down', at.kind);
  };
  const onPointerEnd = (event: PointerEvent): void => {
    const at = locate(event);
    const side = router.release(at);
    applyCanvas();
    owned.set(event, side === 'ui');
    if (side === 'outside') return;
    take(event);
    toController(event, event.type === 'pointerup' ? 'up' : 'cancel', at.kind);
  };
  const onPointerOver = (event: PointerEvent): void => {
    if (targetOf(event) === canvas) left = null;
  };
  const onPointerOut = (event: PointerEvent): void => {
    if (event.relatedTarget !== null || event.pointerType === 'touch' || router.pressed) return;
    pointer = null;
    router.rest('outside');
    applyCanvas();
    controller.pointerGone();
  };

  /** Take an event if it is the UI's. */
  const claim = (event: Event, side: Side, how: (event: Event) => void): void => {
    owned.set(event, side === 'ui');
    if (side === 'ui') how(event);
  };
  const onMouseMove = (event: Event): void => claim(event, router.mouseMove(), take);
  /** Enter and Space on an HTML button click it too, with no press before it. */
  const followSide = (event: MouseEvent): Side =>
    event.type === 'click' && event.detail === 0 ? 'outside' : router.follow();
  const menuSide = (event: MouseEvent): Side =>
    router.contextMenu(event.button, event.ctrlKey, controller.hasKeyboard ? 'ui' : 'outside');
  const onFollow = (event: MouseEvent): void => claim(event, followSide(event), take);
  // Keeps text from being selected and the page's focus where it is.
  const onMouseDown = (event: Event): void => claim(event, router.follow(), takeAndPrevent);
  // Preventing it keeps the page from panning, which would end the drag, and from making a click of its own.
  const onTouchStart = (event: TouchEvent): void => {
    const side = router.touchStart();
    for (const { identifier } of event.changedTouches) {
      if (side === 'ui') fingers.add(identifier);
      else fingers.delete(identifier);
    }
    claim(event, side, takeAndPrevent);
  };
  const touchSide = (event: TouchEvent): Side => {
    if (event.type === 'touchstart') return router.touchStart();
    const changed = [...event.changedTouches];
    return changed.length > 0 && changed.every(({ identifier }) => fingers.has(identifier)) ? 'ui' : 'outside';
  };
  /** One event can be about several fingers; the page gets it if any of them is the page's. */
  const onTouchFollow = (event: TouchEvent): void => {
    const side = touchSide(event);
    if (event.type !== 'touchmove') for (const { identifier } of event.changedTouches) fingers.delete(identifier);
    claim(event, side, take);
  };
  const onContextMenu = (event: MouseEvent): void => claim(event, menuSide(event), takeAndPrevent);

  const onWheel = (event: WheelEvent): void => {
    const { clientX: x, clientY: y } = event;
    const side = router.wheel(over(x, y, targetOf(event)));
    // With Ctrl the browser zooms.
    claim(event, side, event.ctrlKey ? take : takeAndPrevent);
    if (side === 'outside' || event.ctrlKey) return;
    const cell = cellAt(x, y);
    if (!cell) return;
    const { width, height } = renderer.cellToClient(0, 0);
    const { cols, rows } = renderer.grid;
    const [perCol, perRow] =
      event.deltaMode === 1 ? [1, 1] : event.deltaMode === 2 ? [cols, rows] : [1 / width, 1 / height];
    const step = wheelSteps.add(event.deltaX * perCol, event.deltaY * perRow, event.timeStamp);
    if (step.cols !== 0 || step.rows !== 0) controller.wheel({ ...modifiersOf(event), ...cell, ...step });
  };

  // --- Keys ---

  function onKeyboardTaken(): void {
    keyboardTaken = true;
    // The page is still handling the key and has focused a text field: the browser mustn't type it in there.
    if (passedOn && passedOn.eventPhase !== Event.NONE) passedOn.preventDefault();
    passedOn = null;
    // The page never hears of these keys again, so tell it now that they are up.
    for (const { target, ...key } of held.take()) {
      const event = new KeyboardEvent('keyup', { ...key, bubbles: true, cancelable: true, composed: true });
      own.add(event);
      (target instanceof Node && target.isConnected ? target : document).dispatchEvent(event);
    }
    // Or Enter would press an HTML button behind the menu.
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !active.hasAttribute(FIELD)) active.blur();
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isComposed(event)) {
      const { key, code, location } = event;
      held.decided(code, 'ui', { key, code, location, target: targetOf(event) }, false);
      return claim(event, 'ui', take);
    }
    if (isHostKey(event)) return void owned.set(event, false);
    const { key, code, repeat, location } = event;
    const next = held.down(code, repeat, controller.hasKeyboard);
    if (next !== 'dispatch') return claim(event, next === 'swallow' ? 'ui' : 'outside', takeAndPrevent);
    keyboardTaken = false;
    // What stands when a handler throws: the UI was using the key.
    let result: 'used' | 'blocked' | 'pass' = 'used';
    try {
      result = controller.key({ ...keyModifiersOf(event), key, code, repeat });
    } finally {
      // Not to the page either once a shortcut has given the UI the keyboard: the page has just been told that all keys are up.
      const side = result === 'pass' && !keyboardTaken ? 'outside' : 'ui';
      held.decided(code, side, { key, code, location, target: targetOf(event) }, keyboardTaken);
      // Blocked keys aren't prevented, so that F5 still works.
      claim(event, side, result === 'used' || keyboardTaken ? takeAndPrevent : take);
      passedOn = side === 'outside' ? event : null;
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    const own = isOwnField(event);
    if (!own && isHostKey(event)) return void owned.set(event, false);
    claim(event, held.up(event.code) === 'swallow' || own ? 'ui' : 'outside', take);
  };
  const onKeyPress = (event: KeyboardEvent): void => {
    if (isOwnField(event)) claim(event, 'ui', take);
  };

  const onBlur = (event: Event): void => {
    // Fields on the page lose the focus too; those events only pass by.
    if (event.target !== event.currentTarget) return;
    router.reset();
    held.clear();
    applyCanvas();
    endPresses((press) => controller.pointer({ ...press, type: 'cancel' }));
  };

  // --- Listening ---

  // Browsers make wheel and touch listeners on `window` passive unless told otherwise.
  const LISTEN = { capture: true, passive: false };
  const stops: (() => void)[] = [];
  const listen = <K extends keyof WindowEventMap>(types: readonly K[], handle: (event: WindowEventMap[K]) => void): void => {
    const listener = (event: WindowEventMap[K]): void => {
      // A game may send itself events, to find out what is under a point. They must never be taken.
      if (isTrusted(event) && !own.has(event)) handle(event);
    };
    for (const type of types) {
      window.addEventListener(type, listener, LISTEN);
      stops.push(() => window.removeEventListener(type, listener, LISTEN));
    }
  };

  canvas.style.pointerEvents = router.canvas;
  listen(['pointermove'], onPointerMove);
  listen(['pointerdown'], onPointerDown);
  listen(['pointerup', 'pointercancel'], onPointerEnd);
  listen(['pointerover'], onPointerOver);
  listen(['pointerout'], onPointerOut);
  listen(['mousemove'], onMouseMove);
  listen(['mousedown'], onMouseDown);
  listen(['touchstart'], onTouchStart);
  listen(['touchmove', 'touchend', 'touchcancel'], onTouchFollow);
  listen(['mouseup', 'click', 'auxclick', 'dblclick'], onFollow);
  listen(['contextmenu'], onContextMenu);
  listen(['wheel'], onWheel);
  listen(['keydown'], onKeyDown);
  listen(['keyup'], onKeyUp);
  listen(['keypress'], onKeyPress);
  listen(['blur'], onBlur);
  stops.push(
    ui.afterUpdate(() => {
      requestRehit();
      controller.sync();
    }),
    layers.subscribe(requestRehit),
  );
  // In case it is already drawn, with a menu open.
  ui.requestUpdate();

  /** Who will get an event that hasn't been handled here yet. */
  const sideOf = (event: Event): Side => {
    if ('changedTouches' in event) return touchSide(event as TouchEvent);
    if (event instanceof KeyboardEvent) return isOwnField(event) || (!isHostKey(event) && controller.hasKeyboard) ? 'ui' : 'outside';
    if (!(event instanceof MouseEvent)) return 'outside';
    if (event.type === 'mousemove') return router.mouseMove();
    if (event.type === 'contextmenu') return menuSide(event);
    if (['mousedown', 'mouseup', 'click', 'auxclick', 'dblclick'].includes(event.type)) return followSide(event);
    return router.pressed ?? ownerAt(event.clientX, event.clientY);
  };

  const ownerAt = (clientX: number, clientY: number): Side => (destroyed ? 'outside' : over(clientX, clientY, null));

  return {
    get hovered() {
      return controller.hovered;
    },
    get focused() {
      return controller.focused;
    },
    get modal() {
      return controller.modal;
    },
    get hasKeyboard() {
      return controller.hasKeyboard;
    },
    focus: controller.focus,
    moveFocus: controller.moveFocus,
    reveal: controller.reveal,
    openField: controller.openField,
    shortcut: controller.shortcut,
    subscribe: controller.subscribe,
    ownerAt,
    owns(event) {
      const known = owned.get(event);
      if (known !== undefined) return known;
      return !destroyed && isTrusted(event) && !own.has(event) && sideOf(event) === 'ui';
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const stop of stops) stop();
      for (const task of [rehit, waitOneMore, sendLeave]) scheduler.cancel(task);
      endPresses(() => {});
      controller.destroy();
      canvas.style.pointerEvents = 'none';
    },
  };
}
