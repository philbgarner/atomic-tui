import { describe, expect, it, vi } from 'vitest';
import { toColor } from '../buffer/color';
import { defaultTheme } from '../theme/theme';
import type { NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { scrollBox } from './scroll';
import { column } from './containers';
import { textField, type TextFieldProps } from './textField';
import type { FieldStyle, TextEditState } from './textCommon';

const { colors } = defaultTheme;
type Props = NodeProps<TextFieldProps, FieldStyle>;

function setup(props: Props = {}, focus = true) {
  const onChange = vi.fn<(value: string) => void>();
  const given: Props = { width: 10, onChange, ...props };
  const t = testControl(textField, given);
  if (focus) {
    t.input.focus(t.node);
    t.frame();
  }
  const state = () => t.node.view.state as TextEditState;
  return {
    t,
    onChange,
    field: () => t.field!,
    line: () => t.text().split('\n')[0].slice(0, 10),
    selection: () => [state().start, state().end],
    /** The cell drawn as the caret. */
    caret: () => Array.from({ length: 10 }, (_, x) => x).filter((x) => t.cell(x, 0)?.bg === toColor(colors.textStrong)),
    selected: () => Array.from({ length: 10 }, (_, x) => x).filter((x) => t.cell(x, 0)?.bg === toColor(colors.accent)),
    set: (more: Props) => t.node.update({ ...given, ...more }),
  };
}

describe('typing', () => {
  it('keeps its own text', () => {
    const s = setup({ defaultValue: 'ab' });
    expect(s.field().value).toBe('ab');
    s.field().type('c');
    s.t.frame();
    expect(s.line()).toBe('abc       ');
    expect(s.caret()).toEqual([3]);
    expect(s.onChange.mock.calls).toEqual([['abc']]);
  });

  it('shows what the host makes of it, with the caret in place', () => {
    const s = setup({ value: 'AB' });
    s.onChange.mockImplementation((value) => s.set({ value: value.toUpperCase() }));
    s.field().move(1);
    s.field().type('x');
    s.t.frame();
    expect(s.field().value).toBe('AXB');
    expect(s.line()).toBe('AXB       ');
    expect(s.caret()).toEqual([2]);
    expect(s.field().selectionStart).toBe(2);
  });

  it('goes back when the host keeps the old text, also when the caret stays', () => {
    const s = setup({ value: 'abc' });
    s.field().type('d');
    s.t.frame();
    expect(s.field().value).toBe('abc');
    s.field().move(1);
    s.t.frame();
    // Delete forwards.
    s.field().value = 'ac';
    s.field().options.onChange();
    s.t.frame();
    expect(s.field().value).toBe('abc');
    expect(s.selection()).toEqual([1, 1]);
  });

  it('is put right before the next key, not only at the next frame', () => {
    const s = setup({ value: '' });
    s.field().type('x');
    expect(s.t.key('y')).toBe('blocked');
    expect(s.field().value).toBe('');
  });

  it('stays within maxLength', () => {
    const s = setup({ defaultValue: 'abcd', maxLength: 5 });
    s.field().move(2);
    s.field().type('XYZ');
    expect(s.onChange).toHaveBeenLastCalledWith('abXcd');
    expect(s.field()).toMatchObject({ value: 'abXcd', selectionStart: 3 });
  });

  it('turns pasted text into cells', () => {
    const s = setup();
    s.field().type('e\u0301😀');
    s.t.frame();
    expect(s.onChange).toHaveBeenLastCalledWith('é😀');
    expect(s.line()).toBe('é\ufffd        ');
    expect(s.caret()).toEqual([2]);
  });

  it('reports to the host after its own state is right, although the host throws', () => {
    const s = setup();
    s.onChange.mockImplementation(() => {
      throw new Error('broken');
    });
    expect(() => s.field().type('a')).toThrow('broken');
    s.t.frame();
    expect(s.line()).toBe('a         ');
    expect(s.caret()).toEqual([1]);
  });
});

describe('a composition', () => {
  it('is never written to, and is settled at its end', () => {
    const s = setup({ defaultValue: 'abc', maxLength: 5 });
    const { written } = s.field();
    s.field().compose('e\u0301');
    s.t.frame();
    expect(s.line()).toBe('abcé      ');
    s.field().compose('xyz');
    s.t.frame();
    expect(s.field()).toMatchObject({ value: 'abcxyz', written });
    // More than fits is never reported.
    expect(s.onChange.mock.calls.flat()).toEqual(['abcé', 'abcxy']);
    s.field().endComposition();
    s.t.frame();
    expect(s.field().value).toBe('abcxy');
    expect(s.line()).toBe('abcxy     ');
  });

  it('is left alone by a host that changes the text, until its end', () => {
    const s = setup({ value: '' });
    s.onChange.mockImplementation((value) => s.set({ value: value.toUpperCase() }));
    s.field().compose('a');
    s.t.frame();
    s.field().compose('ab');
    s.t.frame();
    expect(s.field().value).toBe('ab');
    s.field().endComposition();
    s.t.frame();
    expect(s.field().value).toBe('AB');
  });

  it('ends at a press', () => {
    const s = setup({ defaultValue: 'abc' });
    s.field().compose('d');
    s.t.click(1, 0);
    expect(s.field()).toMatchObject({ composing: false, reopened: 1, selectionStart: 1 });
  });

  it('that is cut off by leaving keeps what it has', () => {
    const s = setup();
    s.field().compose('ab');
    s.t.input.focus(null);
    s.t.frame();
    expect(s.t.field).toBeNull();
    expect(s.line()).toBe('ab        ');
  });
});

describe('undo', () => {
  const undo = (s: ReturnType<typeof setup>) => s.t.key('z', { ctrl: true });
  const redo = (s: ReturnType<typeof setup>) => s.t.key('Z', { ctrl: true, shift: true });

  it('goes back a word or a paste at a time, and on again', () => {
    const s = setup({ defaultValue: 'x' });
    for (const char of ' ab cd') s.field().type(char);
    s.field().type('PASTE');
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      expect(undo(s)).toBe('used');
      seen.push(s.field().value);
    }
    expect(seen).toEqual(['x ab cd', 'x ab ', 'x ', 'x', 'x']);
    redo(s);
    expect(s.t.key('y', { meta: true })).toBe('used');
    expect(s.field()).toMatchObject({ value: 'x ab ', selectionStart: 5 });
    s.field().type('!');
    redo(s);
    s.t.frame();
    expect(s.line()).toBe('x ab !    ');
    expect(s.onChange).toHaveBeenLastCalledWith('x ab !');
  });

  it('brings a replaced selection back, and works where the host changes the text', () => {
    const s = setup({ value: 'ABC' });
    s.onChange.mockImplementation((value) => s.set({ value: value.toUpperCase() }));
    s.field().move(1, 3);
    s.field().type('x');
    s.t.frame();
    undo(s);
    s.t.frame();
    expect(s.field()).toMatchObject({ value: 'ABC', selectionStart: 1, selectionEnd: 3 });
    redo(s);
    s.t.frame();
    expect(s.line()).toBe('AX        ');
  });

  it('passes over what the host refused, and takes a composition as one step', () => {
    const s = setup({ defaultValue: 'a' });
    s.field().type('b');
    s.set({ value: 'ab' });
    s.field().type('c');
    s.t.frame();
    undo(s);
    expect(s.onChange).toHaveBeenLastCalledWith('a');
    const c = setup({ defaultValue: 'a' });
    for (const text of ['n', 'に', 'にほ']) c.field().compose(text);
    expect(undo(c)).toBe('used');
    expect(c.field().value).toBe('aにほ');
    c.field().endComposition();
    c.field().options.onHistory!('undo');
    expect(c.field().value).toBe('a');
  });

  it('forgets everything when it is left', () => {
    const s = setup();
    s.field().type('a');
    s.t.input.focus(null);
    s.t.input.focus(s.t.node);
    undo(s);
    expect(s.field().value).toBe('a');
  });
});

describe('look', () => {
  it('shows dots for a password', () => {
    const s = setup({ defaultValue: 'secret', password: true });
    expect(s.line()).toBe('••••••    ');
    expect(s.field().options.password).toBe(true);
    s.field().move(1, 3);
    s.set({ password: false });
    s.t.frame();
    expect(s.line()).toBe('secret    ');
    expect(s.field().options.password).toBe(false);
    expect(s.field()).toMatchObject({ selectionStart: 1, selectionEnd: 3 });
  });

  it('shows the placeholder while empty', () => {
    const s = setup({ placeholder: 'Your full name' }, false);
    expect(s.line()).toBe('Your full…');
    s.t.input.focus(s.t.node);
    s.t.frame();
    expect(s.line()).toBe(' Your ful…');
    expect(s.caret()).toEqual([0]);
  });

  it('scrolls sideways with the caret, and back when left', () => {
    const s = setup({ defaultValue: 'abcdefghijklmno' });
    expect(s.line()).toBe('ghijklmno ');
    s.field().move(3);
    s.t.frame();
    expect(s.line()).toBe('defghijklm');
    s.t.input.focus(null);
    s.t.frame();
    expect(s.line()).toBe('abcdefghij');
  });

  it('puts the hidden field at the caret', () => {
    const s = setup({ x: 3, y: 2, defaultValue: 'ab' });
    expect(s.field().placed).toEqual({ col: 5, row: 2 });
  });

  it('refuses a value that is no text, without showing it', () => {
    expect(() => setup({ value: 12345 as unknown as string })).toThrow('The value of "textField" must be a string, not number.');
    expect(() => setup({ maxLength: NaN }).field().type('a')).toThrow('maxLength');
  });
});

describe('the mouse', () => {
  it('puts the caret where a long field was pressed, also when that focuses it', () => {
    const s = setup({ defaultValue: 'abcdefghijklmno' }, false);
    s.t.click(4, 0);
    s.t.frame();
    expect(s.line()).toBe('abcdefghij');
    expect(s.caret()).toEqual([4]);
    s.field().move(15);
    s.t.frame();
    s.t.click(1, 0);
    expect(s.selection()).toEqual([7, 7]);
  });

  it('selects by dragging, by words, all, and with Shift', () => {
    const s = setup({ defaultValue: 'one two' });
    s.t.pointer('down', 5, 0);
    s.t.pointer('move', 2, 0);
    s.t.pointer('up', 2, 0);
    s.t.frame();
    expect(s.selected()).toEqual([2, 3, 4]);
    expect(s.field()).toMatchObject({ selectionStart: 2, selectionEnd: 5, selectionDirection: 'backward' });
    // A move with no press.
    s.t.pointer('move', 6, 0, { button: -1 });
    expect(s.selection()).toEqual([2, 5]);
    s.t.pointer('down', 7, 0, { shift: true });
    expect(s.selection()).toEqual([5, 7]);
    s.t.pointer('up', 7, 0);
    for (const [clicks, expected] of [[1, [5, 5]], [2, [4, 7]], [3, [0, 7]]] as const) {
      s.t.pointer('down', 5, 0, { time: 9000 + clicks });
      expect(s.selection()).toEqual(expected);
      s.t.pointer('up', 5, 0);
    }
  });

  it('leaves the text and the view alone at a right click', () => {
    const s = setup({ defaultValue: 'abcdefghijklmno' }, false);
    s.t.click(4, 0, 2);
    s.t.frame();
    expect(s.line()).toBe('abcdefghij');
  });

  it('takes the browser focus back, and raises the keyboard of a phone', () => {
    const s = setup({ defaultValue: 'ab' });
    s.t.click(1, 0);
    expect(s.field()).toMatchObject({ focused: 1, reopened: 0 });
    s.t.pointer('down', 1, 0, { kind: 'touch' });
    expect(s.field().reopened).toBe(0);
    s.t.pointer('up', 1, 0, { kind: 'touch' });
    expect(s.field().reopened).toBe(1);
  });
});

describe('keys', () => {
  it('for the text are left to the browser', () => {
    const s = setup();
    for (const key of ['a', ' ', 'é', '😀', 'Dead', 'Process', 'Unidentified', 'Backspace', 'Delete', 'ArrowLeft', 'Home']) {
      expect(s.t.key(key)).toBe('blocked');
    }
    for (const key of ['a', 'C', 'v', 'x']) expect(s.t.key(key, { ctrl: true })).toBe('blocked');
    expect(s.field().focused).toBe(15);
    expect(s.t.key('@', { ctrl: true, alt: true })).toBe('blocked');
    expect(s.t.key('ArrowLeft', { shift: true, ctrl: true })).toBe('blocked');
    expect(s.field().focused).toBe(17);
  });

  it('it has no use for never reach the page, but work as shortcuts', () => {
    const s = setup();
    const save = vi.fn();
    const slash = vi.fn();
    s.t.input.shortcut('Ctrl+S', save);
    s.t.input.shortcut('/', slash);
    expect(s.t.key('s', { ctrl: true })).toBe('used');
    expect(s.t.key('/')).toBe('blocked');
    expect(s.t.key('F5')).toBe('blocked');
    expect(save).toHaveBeenCalledTimes(1);
    expect(slash).not.toHaveBeenCalled();
    expect(s.t.key('Escape')).toBe('used');
    expect(s.t.field).toBeNull();
    expect(s.t.key('a')).toBe('pass');
  });

  it('Enter submits only with onSubmit', () => {
    const onSubmit = vi.fn();
    const s = setup({ defaultValue: 'hi', onSubmit });
    expect(s.t.key('Enter')).toBe('used');
    expect(s.t.key('Enter', { repeat: true })).toBe('blocked');
    expect(onSubmit.mock.calls).toEqual([['hi']]);
    expect(setup().t.key('Enter')).toBe('blocked');
  });
});

describe('a field that goes while it is typed in', () => {
  it.each([
    ['removed', (s: ReturnType<typeof setup>) => s.t.ui.root.setChildren([])],
    ['hidden', (s: ReturnType<typeof setup>) => s.set({ hidden: true })],
    ['disabled', (s: ReturnType<typeof setup>) => s.set({ disabled: true })],
    ['squeezed to nothing', (s: ReturnType<typeof setup>) => s.set({ height: 0 })],
  ])('is %s: its hidden field goes too', (_how, go) => {
    const s = setup({ defaultValue: 'a' });
    const field = s.field();
    field.compose('b');
    go(s);
    s.t.frame();
    s.t.frame();
    expect(field.closed).toBe(true);
    expect(s.t.input.hasKeyboard).toBe(false);
    expect(s.t.key('c')).toBe('pass');
  });

  it('takes nothing once it is disabled', () => {
    const s = setup({ defaultValue: 'a' });
    s.set({ disabled: true });
    s.field().type('b');
    expect(s.onChange).not.toHaveBeenCalled();
    expect(s.field().value).toBe('a');
  });

  it('closes it when only the UI is destroyed', () => {
    const s = setup();
    const field = s.field();
    s.t.ui.destroy();
    expect(field.closed).toBe(true);
  });
});

it('is scrolled to when it is typed in out of sight', () => {
  const filler = createNode(column, { height: 8 });
  const node = createNode(textField, {});
  const t = testControl(scrollBox, {}, { children: [node, filler] });
  t.input.focus(node);
  t.frame();
  t.wheel(1, 1, 4);
  t.frame();
  expect(node.rect.y).toBe(-4);
  t.field!.type('a');
  t.frame();
  t.frame();
  expect(node.rect.y).toBe(0);
});

it('undoes a composition on its own, also right after typing', () => {
  const s = setup();
  s.field().type('a');
  for (const text of ['k', 'か', 'かn', 'かな']) s.field().compose(text);
  s.field().endComposition();
  s.field().type('b');
  s.t.frame();
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push(s.field().value);
    s.t.key('z', { ctrl: true });
    s.t.frame();
  }
  expect(seen).toEqual(['aかなb', 'aかな', 'a', '']);
});

it('a double click in a password shows nothing of its words', () => {
  const s = setup({ defaultValue: 'ab-cd', password: true });
  for (const time of [9000, 9100]) {
    s.t.pointer('down', 0, 0, { time });
    s.t.pointer('up', 0, 0, { time });
  }
  expect(s.selection()).toEqual([0, 5]);
});
