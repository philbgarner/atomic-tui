// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { createDomField } from './domField';

let host: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="host"></div>';
  host = document.getElementById('host')!;
});

function setup(options: { multiline?: boolean; password?: boolean } = {}) {
  const onChange = vi.fn();
  const cellRect = (col: number, row: number) => ({ x: col * 10, y: row * 20, width: 10, height: 20 });
  const field = createDomField({ host, cellRect }, { multiline: false, password: false, ...options, onChange });
  const element = host.firstElementChild as HTMLInputElement;
  const send = (type: string) => element.dispatchEvent(new Event(type, { bubbles: true }));
  return { field, element, onChange, send };
}

it('is a hidden element with the focus', () => {
  const { element, field } = setup();
  expect(element.matches('input[type=text][data-atomic-tui-field][autocomplete=off][spellcheck=false]')).toBe(true);
  expect(element.style.opacity).toBe('0');
  expect(document.activeElement).toBe(element);
  field.close();
  field.close();
  expect(host.children).toHaveLength(0);
  expect(setup({ password: true }).element.type).toBe('password');
  document.body.replaceChildren(host);
  host.replaceChildren();
  expect(setup({ multiline: true }).element.tagName).toBe('TEXTAREA');
});

it('reports a change once, and never its own', () => {
  const { field, element, onChange, send } = setup();
  field.setValue('abc');
  field.setSelection(1, 2, 'backward');
  send('select');
  send('selectionchange');
  expect(onChange).not.toHaveBeenCalled();
  element.value = 'abcd';
  send('input');
  send('keyup');
  expect(onChange).toHaveBeenCalledTimes(1);
  element.setSelectionRange(0, 0);
  document.dispatchEvent(new Event('selectionchange'));
  expect(onChange).toHaveBeenCalledTimes(2);
  field.close();
  element.value = 'x';
  send('input');
  document.dispatchEvent(new Event('selectionchange'));
  expect(onChange).toHaveBeenCalledTimes(2);
});

it('knows when a composition is going on', () => {
  const { field, onChange, send } = setup();
  send('compositionstart');
  expect([field.composing, onChange.mock.calls.length]).toEqual([true, 1]);
  send('compositionend');
  expect([field.composing, onChange.mock.calls.length]).toEqual([false, 2]);
  send('compositionstart');
  field.reopen();
  expect(field.composing).toBe(false);
  expect(document.activeElement).toBe(host.firstElementChild);
});

it('keeps what happens in it from the page', () => {
  const { send } = setup();
  const heard = vi.fn();
  const types = ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'paste', 'copy', 'cut', 'compositionstart'];
  for (const type of types) document.addEventListener(type, heard);
  for (const type of types) send(type);
  for (const type of types) document.removeEventListener(type, heard);
  expect(heard).not.toHaveBeenCalled();
});

it('passes the undo of the browser menu on, and prevents it', () => {
  const onHistory = vi.fn();
  createDomField({ host, cellRect: () => ({ x: 0, y: 0, width: 1, height: 1 }) }, { multiline: false, password: false, onChange() {}, onHistory });
  const send = (inputType: string) => host.firstElementChild!.dispatchEvent(new InputEvent('beforeinput', { inputType, cancelable: true }));
  expect([send('historyUndo'), send('historyRedo'), send('insertText')]).toEqual([false, false, true]);
  expect(onHistory.mock.calls.flat()).toEqual(['undo', 'redo']);
});

it('takes the focus back only when it has lost it', () => {
  const { field, element } = setup();
  const focus = vi.spyOn(element, 'focus');
  field.focus();
  expect(focus).not.toHaveBeenCalled();
  element.blur();
  field.focus();
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  field.close();
  field.focus();
  expect(focus).toHaveBeenCalledTimes(1);
});

it('stays inside its host', () => {
  const { field, element } = setup();
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ left: 5, top: 5, right: 105, bottom: 85 } as DOMRect);
  field.place(3, 2);
  expect([element.style.left, element.style.top]).toEqual(['25px', '35px']);
  field.place(99, 99);
  expect([element.style.left, element.style.top]).toEqual(['98px', '64px']);
  field.place(-3, -3);
  expect([element.style.left, element.style.top]).toEqual(['0px', '0px']);
});
