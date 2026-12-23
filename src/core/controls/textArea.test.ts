import { describe, expect, it, vi } from 'vitest';
import type { NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { scrollBox } from './scroll';
import { textArea, type TextAreaProps, type TextAreaState, type TextAreaStyle } from './textArea';

const TEXT = 'one two three\nabcdefghijkl\n\nend';
// In 8 columns of text: 'one two', 'three', 'abcdefgh', 'ijkl', '', 'end'.

function setup(props: NodeProps<TextAreaProps, TextAreaStyle> = {}, focus = true) {
  const t = testControl(textArea, { width: 10, height: 3, defaultValue: TEXT, ...props }, { rows: 6 });
  if (focus) {
    t.input.focus(t.node);
    t.frame();
  }
  const state = () => t.node.view.state as TextAreaState;
  return {
    t,
    state,
    lines: () => t.text().split('\n').slice(0, 3).map((line) => line.slice(0, 10)),
    caret: () => (state().backward ? state().start : state().end),
    at: (cell: number) => {
      t.field!.move(cell);
      t.frame();
    },
  };
}

it('wraps, and scrolls to the caret', () => {
  const s = setup({}, false);
  expect(s.lines()).toEqual(['one two  ▲', 'three    █', 'abcdefgh ▼']);
  s.t.input.focus(s.t.node);
  s.t.frame();
  expect(s.lines()).toEqual(['ijkl     ▲', '         █', 'end      ▼']);
});

describe('keys', () => {
  it('go up and down in a column', () => {
    const s = setup();
    s.at(6);
    expect(s.t.key('ArrowDown')).toBe('used');
    expect(s.caret()).toBe(13);
    s.t.key('ArrowDown');
    expect(s.caret()).toBe(20);
    s.t.key('ArrowUp');
    s.t.key('ArrowUp');
    expect(s.caret()).toBe(6);
  });

  it('never get stuck at a word that is cut', () => {
    const s = setup();
    s.at(7);
    s.t.key('ArrowDown');
    s.t.key('ArrowDown');
    // Column 7 of a row of 8.
    expect(s.caret()).toBe(21);
    s.t.key('End');
    s.t.key('End');
    expect(s.caret()).toBe(21);
    s.t.key('Home');
    expect(s.caret()).toBe(14);
    s.t.key('End', { shift: true });
    expect([s.state().start, s.state().end]).toEqual([14, 22]);
  });

  it('leave it at the first and the last row', () => {
    const s = setup();
    s.at(2);
    expect(s.t.key('ArrowUp', { shift: true })).toBe('used');
    expect([s.state().start, s.state().end, s.state().backward]).toEqual([0, 2, true]);
    const above = createNode(textArea, { x: 12, y: 0, width: 5, height: 1 });
    s.t.ui.root.setChildren([s.t.node, above]);
    s.t.frame();
    s.at(2);
    s.t.key('ArrowUp');
    // Nothing is above, but the key was the UI's to use.
    expect(s.t.input.focused).toBe(s.t.node);
    expect(s.caret()).toBe(2);
  });

  it('page, and go to the ends', () => {
    const s = setup();
    s.t.key('Home', { ctrl: true });
    expect(s.caret()).toBe(0);
    s.t.key('PageDown');
    expect(s.caret()).toBe(14);
    s.t.key('PageUp');
    expect(s.caret()).toBe(0);
    s.t.key('End', { ctrl: true, shift: true });
    expect([s.state().start, s.state().end]).toEqual([0, TEXT.length]);
    s.t.key('ArrowLeft', { meta: true });
    expect(s.caret()).toBe(TEXT.length - 3);
  });

  it('Enter is a line, and with Ctrl submits', () => {
    const onSubmit = vi.fn();
    const s = setup({ onSubmit });
    expect(s.t.key('Enter')).toBe('blocked');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(s.t.key('Enter', { ctrl: true })).toBe('used');
    expect(onSubmit).toHaveBeenCalledWith(TEXT);
  });

  it('start from a selection that has not been reported yet', () => {
    const s = setup();
    s.t.field!.setSelection(3, 3);
    s.t.key('ArrowDown');
    expect(s.caret()).toBe(11);
  });
});

describe('scrolling', () => {
  it('stops at the ends, and typing goes back to the caret', () => {
    const s = setup();
    s.t.wheel(1, 1, -1);
    s.t.wheel(1, 1, -9);
    s.t.frame();
    expect(s.lines()[0]).toBe('one two  ▲');
    s.t.field!.type('!');
    s.t.frame();
    expect(s.lines()[2]).toBe('end!     ▼');
  });

  it('works with the bar, without moving the caret', () => {
    const s = setup();
    s.t.click(9, 0);
    s.t.frame();
    expect(s.lines()[0]).toBe('abcdefgh ▲');
    expect(s.caret()).toBe(TEXT.length);
  });

  it('from the bar when that focuses it, starts at what was shown', () => {
    const s = setup({}, false);
    s.t.click(9, 2);
    s.t.frame();
    expect(s.lines()[0]).toBe('three    ▲');
    s.t.input.focus(null);
    s.t.frame();
    expect(s.lines()[0]).toBe('three    ▲');
  });

  it('shows the caret in the box around it', () => {
    const area = createNode(textArea, { width: 10, height: 12, defaultValue: 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj' });
    const t = testControl(scrollBox, {}, { children: [area], rows: 4 });
    t.input.focus(area);
    for (let i = 0; i < 4; i++) t.frame();
    expect(area.rect.y).toBe(-6);
    t.key('Home', { ctrl: true });
    for (let i = 0; i < 4; i++) t.frame();
    expect(area.rect.y).toBe(0);
  });
});

it('puts the caret where it is pressed and selects by dragging', () => {
  const s = setup({}, false);
  s.t.click(2, 1);
  expect(s.caret()).toBe(10);
  s.t.click(8, 2);
  expect(s.caret()).toBe(21);
  s.t.pointer('down', 0, 2);
  s.t.pointer('move', 8, 2);
  expect([s.state().start, s.state().end]).toEqual([14, 22]);
  s.t.pointer('move', 0, 4);
  s.t.frame();
  expect(s.lines()[0]).not.toBe('one two  ▲');
});

it('shows a long placeholder on several rows', () => {
  const s = setup({ defaultValue: '', placeholder: 'Write here' }, false);
  expect(s.lines()).toEqual(['Write     ', 'here      ', '          ']);
});
