import { expect, it } from 'vitest';
import type { UiKeyEvent } from './events';
import { matchesShortcut, parseShortcut } from './shortcuts';

const key = (name: string, more: Partial<UiKeyEvent> = {}): UiKeyEvent => ({
  key: name, code: '', repeat: false, shift: false, ctrl: false, alt: false, meta: false, ...more,
});
const matches = (text: string, event: UiKeyEvent) => matchesShortcut(parseShortcut(text), event);

it('reads every form', () => {
  const none = { key: null, code: null, shift: false, ctrl: false, alt: false, meta: false };
  expect(parseShortcut('Escape')).toEqual({ ...none, key: 'escape' });
  expect(parseShortcut(' ctrl + S ')).toEqual({ ...none, key: 's', ctrl: true });
  expect(parseShortcut('Meta+Alt+Shift+Tab')).toEqual({ ...none, key: 'tab', meta: true, alt: true, shift: true });
  expect(parseShortcut('Ctrl++')).toEqual({ ...none, key: '+', ctrl: true });
  expect(parseShortcut('+')).toEqual({ ...none, key: '+' });
  expect(parseShortcut('Space')).toEqual({ ...none, key: ' ' });
  expect(parseShortcut('Shift+code:KeyW')).toEqual({ ...none, code: 'KeyW', shift: true });
});

it('refuses the rest', () => {
  for (const bad of ['', ' ', 'Ctrl+', 'Hyper+A', 'A+B', '++', 'code:', undefined as unknown as string]) {
    expect(() => parseShortcut(bad)).toThrow(`Invalid shortcut: "${bad}"`);
  }
});

it('matches keys and places', () => {
  expect(matches('i', key('I'))).toBe(true);
  expect(matches('Ctrl+S', key('s', { ctrl: true }))).toBe(true);
  expect(matches('Ctrl+S', key('s', { ctrl: true, alt: true }))).toBe(false);
  expect(matches('s', key('s', { meta: true }))).toBe(false);
  expect(matches('code:KeyW', key('z', { code: 'KeyW' }))).toBe(true);
  expect(matches('code:KeyW', key('w', { code: 'KeyZ' }))).toBe(false);
});

it('ignores Shift only where it may be needed to type the key', () => {
  expect(matches('?', key('?', { shift: true }))).toBe(true);
  expect(matches('Shift+?', key('?'))).toBe(false);
  expect(matches('a', key('A', { shift: true }))).toBe(false);
  expect(matches('Shift+a', key('a'))).toBe(false);
  expect(matches('Tab', key('Tab', { shift: true }))).toBe(false);
  expect(matches('code:KeyW', key('W', { code: 'KeyW', shift: true }))).toBe(false);
});
