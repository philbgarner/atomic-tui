import type { UiKeyEvent } from './events';

export interface Shortcut {
  /** In lower case. Null when it goes by `code`. */
  key: string | null;
  code: string | null;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}

const MODIFIERS = ['shift', 'ctrl', 'alt', 'meta'] as const;
const CODE = 'code:';

/** Read `'Escape'`, `'i'`, `'Ctrl+S'`, `'Ctrl++'` or `'code:KeyW'`. Throws for anything else. */
export function parseShortcut(text: string): Shortcut {
  const invalid = (): Error => new Error(`Invalid shortcut: "${text}"`);
  if (typeof text !== 'string') throw invalid();
  const source = text.trim();
  const plus = source === '+' || source.endsWith('++');
  const parts = (plus ? source.slice(0, -1) : source).split('+').map((part) => part.trim());
  let key = parts.pop()!;
  if (plus) key = '+';

  const shortcut: Shortcut = { key: null, code: null, shift: false, ctrl: false, alt: false, meta: false };
  for (const part of parts) {
    const modifier = MODIFIERS.find((name) => name === part.toLowerCase());
    if (!modifier) throw invalid();
    shortcut[modifier] = true;
  }
  if (key.startsWith(CODE)) {
    shortcut.code = key.slice(CODE.length).trim();
    if (shortcut.code === '') throw invalid();
  } else {
    if (key === '') throw invalid();
    shortcut.key = key.toLowerCase() === 'space' ? ' ' : key.toLowerCase();
  }
  return shortcut;
}

const isLetter = (key: string): boolean => key.toLowerCase() !== key.toUpperCase();

export function matchesShortcut(shortcut: Shortcut, event: UiKeyEvent): boolean {
  const { key, code, shift } = shortcut;
  if (shortcut.ctrl !== event.ctrl || shortcut.alt !== event.alt || shortcut.meta !== event.meta) return false;
  if (code !== null ? code !== event.code : key !== event.key.toLowerCase()) return false;
  // `?` needs Shift on many keyboards.
  const shiftMakesKey = key !== null && [...key].length === 1 && !isLetter(key) && !shift;
  return shiftMakesKey || shift === event.shift;
}
