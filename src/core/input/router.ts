import type { PointerKind } from './events';

export type Side = 'ui' | 'outside';

export interface RouterPointer {
  id: number;
  kind: PointerKind;
  /** Who is under it right now. */
  over: Side;
}

/**
 * Decides who owns each pointer and mouse event: a press belongs to the side it started on until it ends. It only sees
 * sides, never coordinates.
 */
export interface Router {
  /** What the canvas's `pointer-events` must be now. */
  readonly canvas: 'auto' | 'none';
  /** The side of the oldest press still held. */
  readonly pressed: Side | null;
  /** Whether this pointer has a press that hasn't ended. */
  holds(id: number): boolean;
  move(p: RouterPointer): Side;
  down(p: RouterPointer): Side;
  /** For pointerup and pointercancel. */
  release(p: RouterPointer): Side;
  mouseMove(): Side;
  /** For the events that follow a press: mousedown, mouseup, click, auxclick, dblclick. */
  follow(): Side;
  /** For the touchstart right after a pointerdown: the side of that press, also with another finger held elsewhere. */
  touchStart(): Side;
  contextMenu(button: number, ctrl: boolean, keyboard: Side): Side;
  wheel(over: Side): Side;
  /** The pointer is still, but what is under it may have changed. */
  rest(over: Side): void;
  /** Forget all presses. */
  reset(): void;
}

export function createRouter(): Router {
  /** In the order they were pressed. */
  const presses = new Map<number, Side>();
  let canvas: 'auto' | 'none' = 'none';
  let last: Side = 'outside';
  let hover: Side = 'outside';

  const pressed = (): Side | null => presses.values().next().value ?? null;
  const show = (over: Side): void => {
    const outsidePress = [...presses.values()].includes('outside');
    canvas = over === 'ui' && !outsidePress ? 'auto' : 'none';
  };

  return {
    get canvas() {
      return canvas;
    },
    get pressed() {
      return pressed();
    },
    holds: (id) => presses.has(id),
    move({ id, kind, over }) {
      const held = presses.get(id);
      if (held) return held;
      hover = over;
      if (kind !== 'touch') show(over);
      return over;
    },
    down({ id, kind, over }) {
      presses.set(id, over);
      last = hover = over;
      if (over === 'outside') canvas = 'none';
      else if (kind !== 'touch') canvas = 'auto';
      return over;
    },
    release({ id, kind, over }) {
      const side = presses.get(id) ?? over;
      presses.delete(id);
      last = side;
      hover = over;
      if (kind === 'touch') canvas = 'none';
      else show(over);
      return side;
    },
    mouseMove: () => pressed() ?? hover,
    follow: () => pressed() ?? last,
    touchStart: () => last,
    contextMenu: (button, ctrl, keyboard) => pressed() ?? (button === 2 || ctrl ? last : keyboard),
    wheel: (over) => pressed() ?? over,
    rest(over) {
      if (presses.size > 0) return;
      hover = over;
      show(over);
    },
    reset() {
      presses.clear();
      canvas = 'none';
    },
  };
}
