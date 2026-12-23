import { toColor, type Color } from '../buffer/color';
import { toSpans, type RichText } from './rich';

export const LOG_CAPACITY = 500;

export interface LogEntry {
  /** Rises by 1 from 1 and is never used again. */
  readonly id: number;
  readonly text: RichText;
}

/** Messages for a `messageLog` control. */
export interface MessageLog {
  /** Oldest first; a new array after every change. */
  readonly entries: readonly LogEntry[];
  readonly capacity: number;
  /** `color` is for spans without an `fg` of their own. */
  add(text: RichText, options?: { color?: Color }): LogEntry;
  clear(): void;
  /** Called after each `add` and `clear`. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/** A list of messages that drops the oldest beyond `capacity`. */
export function createLog(options: { capacity?: number } = {}): MessageLog {
  const { capacity = LOG_CAPACITY } = options;
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError(`The capacity of a log must be a whole number of at least 1, not ${capacity}.`);
  }
  let entries: readonly LogEntry[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();

  const notify = (): void => {
    let failure: { error: unknown } | null = null;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  };

  return {
    get entries() {
      return entries;
    },
    capacity,
    add(text, { color } = {}) {
      const spans = toSpans(text);
      // A bad colour is reported here, not each time it is drawn.
      for (const used of [color, ...spans.flatMap(({ fg, bg }) => [fg, bg])]) if (used !== undefined) toColor(used);
      let stored: RichText = typeof text === 'string' ? text : [...text];
      if (color !== undefined) stored = spans.map((span) => ({ ...span, fg: span.fg ?? color }));
      const entry: LogEntry = { id: nextId++, text: stored };
      entries = [...entries, entry].slice(-capacity);
      notify();
      return entry;
    },
    clear() {
      if (entries.length === 0) return;
      entries = [];
      notify();
    },
    subscribe(listener) {
      // A wrapper, so that subscribing the same function twice gives two independent subscriptions.
      const own = (): void => listener();
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
  };
}
