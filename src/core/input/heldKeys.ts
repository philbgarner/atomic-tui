import type { Side } from './router';

/** Remembers for each held key who got it, so that its repeats and its release go to the same side. */
export interface HeldKeys<T> {
  down(code: string, repeat: boolean, uiHasKeyboard: boolean): 'dispatch' | 'swallow' | 'pass';
  /** After a 'dispatch'. A muted key does nothing more until it is released. */
  decided(code: string, side: Side, info: T, muted: boolean): void;
  up(code: string): 'swallow' | 'pass';
  /** The UI has just got the keyboard: mute every key, and return those the other side still thinks are held. */
  take(): T[];
  clear(): void;
}

export function createHeldKeys<T>(): HeldKeys<T> {
  const held = new Map<string, { side: Side; muted: boolean; info: T }>();
  return {
    down(code, repeat, uiHasKeyboard) {
      if (!repeat) held.delete(code);
      const entry = held.get(code);
      if (!entry) return 'dispatch';
      if (entry.muted) return 'swallow';
      if (entry.side === 'outside') return 'pass';
      return uiHasKeyboard ? 'dispatch' : 'swallow';
    },
    decided(code, side, info, muted) {
      held.set(code, { side, muted, info });
    },
    up(code) {
      const entry = held.get(code);
      held.delete(code);
      return entry && (entry.muted || entry.side === 'ui') ? 'swallow' : 'pass';
    },
    take() {
      const taken = [...held.values()].filter(({ side, muted }) => side === 'outside' && !muted);
      for (const entry of held.values()) entry.muted = true;
      return taken.map(({ info }) => info);
    },
    clear: () => held.clear(),
  };
}
