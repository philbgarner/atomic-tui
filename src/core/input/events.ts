import type { UiNode } from '../ui/node';

export interface Modifiers {
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
}
export type PointerKind = 'mouse' | 'pen' | 'touch';

export interface UiPointerEvent extends Modifiers {
  readonly type: 'enter' | 'leave' | 'move' | 'down' | 'up' | 'click' | 'cancel';
  /** The cell inside the control handling it; can be outside it in a drag. */
  readonly x: number;
  readonly y: number;
  /** The cell on the grid; can be outside the grid in a drag. */
  readonly col: number;
  readonly row: number;
  /** 0 left, 1 middle, 2 right; -1 for enter, leave and a move with no press. */
  readonly button: number;
  /** 2 on the second quick click; 0 except for down, up and click. */
  readonly clicks: number;
  readonly kind: PointerKind;
  /** The deepest control under the pointer when the event started. */
  readonly target: UiNode;
}

export interface UiWheelEvent extends Modifiers {
  readonly x: number;
  readonly y: number;
  readonly col: number;
  readonly row: number;
  /** Whole cells to scroll; positive is right and down. */
  readonly cols: number;
  readonly rows: number;
  readonly target: UiNode;
}

export interface UiKeyEvent extends Modifiers {
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
}

export interface ModalOptions {
  /** Default false. */
  dismissOnOutside?: boolean;
  /** Default true. */
  dismissOnEscape?: boolean;
  /** Should close it; nothing closes by itself. */
  onDismiss?(reason: 'outside' | 'escape'): void;
  /** Default: the first focusable control in it. */
  initialFocus?: UiNode | null;
}

/** Whether a key presses the focused control: Enter or Space, not held down and with no Ctrl, Alt or Meta. */
export function isActivateKey(event: UiKeyEvent): boolean {
  return (event.key === 'Enter' || event.key === ' ') && !event.repeat && !event.ctrl && !event.alt && !event.meta;
}
