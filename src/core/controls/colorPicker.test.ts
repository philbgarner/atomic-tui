import { describe, expect, it, vi } from 'vitest';
import { toColor } from '../buffer/color';
import type { NodeProps } from '../ui/control';
import type { UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { colorPicker, type ColorPickerProps, type ColorPickerState, type ColorPickerStyle } from './colorPicker';

function setup(props: NodeProps<ColorPickerProps, ColorPickerStyle> = {}, size = { cols: 40, rows: 20 }) {
  const onChange = vi.fn<(hex: string) => void>();
  const given = { x: 0, y: 0, onChange, ...props };
  const t = testControl(colorPicker, given, size);
  const frames = () => {
    t.frame();
    t.frame();
  };
  const find = (name: string, from: UiNode = t.node): UiNode | null =>
    from.def.name === name ? from : from.children.reduce<UiNode | null>((found, child) => found ?? find(name, child), null);
  return {
    t,
    frames,
    find,
    onChange,
    state: () => t.node.view.state as ColorPickerState,
    line: () => t.screen().split('\n')[0],
    open() {
      t.input.focus(t.node);
      t.key('Enter');
      frames();
    },
    set: (more: object) => t.node.update({ ...given, ...more }),
  };
}

it('shows its colour, and opens', () => {
  const s = setup({ defaultValue: '#FB0' });
  expect(s.line()).toBe(' ██ #ffbb00 ▼');
  expect(s.t.node.rect.cols).toBe(13);
  s.open();
  expect(s.find('popupPanel')!.rect).toEqual({ x: 0, y: 1, cols: 22, rows: 14 });
  expect(s.t.input.focused).toBe(s.find('colorSquare'));
  s.t.key('Enter');
  s.frames();
  expect(s.t.input.focused).toBe(s.t.node);
});

it('picks in the square and the strip', () => {
  const s = setup({ defaultValue: '#ff0000' });
  s.open();
  s.t.pointer('down', 1, 2);
  s.t.pointer('move', 90, -9);
  s.t.pointer('up', 90, -9);
  expect(s.onChange.mock.calls.flat()).toEqual(['#ffffff', '#ff0000']);
  s.t.frame();
  s.t.click(11, 11);
  expect(s.onChange).toHaveBeenLastCalledWith('#00ffff');
  s.frames();
  const strip = s.find('hueStrip')!;
  expect(String.fromCodePoint(strip.layer!.buffer.get(11, 10)!.glyph)).toBe('■');
});

it('keeps the hue through black, and counts every key in a frame', () => {
  const s = setup({ defaultValue: '#0000ff' });
  s.open();
  for (let i = 0; i < 7; i++) s.t.key('ArrowDown');
  expect(s.onChange).toHaveBeenLastCalledWith('#000000');
  s.frames();
  for (let i = 0; i < 7; i++) s.t.key('ArrowUp');
  expect(s.onChange).toHaveBeenLastCalledWith('#0000ff');
  // At an edge the arrow goes on to the next control.
  for (let i = 0; i < 8; i++) s.t.key('ArrowDown');
  expect(s.t.input.focused).toBe(s.find('hueStrip'));
  s.t.key('ArrowRight');
  expect(s.state().hsv.h).toBeCloseTo(258);
  for (let i = 0; i < 40; i++) s.t.key('ArrowRight');
  expect(s.state().hsv.h).toBeCloseTo(342);
});

describe('the hex field', () => {
  const edit = (s: ReturnType<typeof setup>, text: string) => {
    s.t.field!.setSelection(0, 9);
    s.t.field!.type(text);
    s.frames();
  };
  it('takes a colour once it is one', () => {
    const s = setup({ defaultValue: '#ff0000' });
    s.open();
    s.t.input.focus(s.find('textField')!);
    s.frames();
    expect(s.t.field!.value).toBe('#ff0000');
    edit(s, '00f');
    expect(s.onChange.mock.calls).toEqual([['#0000ff']]);
    expect(s.t.field!.value).toBe('00f');
    edit(s, '00f0');
    expect(s.onChange).toHaveBeenCalledTimes(1);
    expect(s.state().hsv.h).toBe(240);
    s.t.key('Enter');
    s.frames();
    expect(s.t.field!.value).toBe('#0000ff');
    s.t.key('Escape');
    s.frames();
    expect(s.t.input.focused).toBe(s.t.node);
  });

  it('loses nothing when keys come faster than frames', () => {
    const s = setup();
    s.open();
    s.t.input.focus(s.find('textField')!);
    s.frames();
    s.t.field!.setSelection(0, 9);
    for (const char of '#0f8') {
      expect(s.t.key(char)).toBe('blocked');
      s.t.field!.type(char);
    }
    expect(s.onChange.mock.calls).toEqual([['#00ff88']]);
  });

  it('follows a host that sets another colour', () => {
    const s = setup({ value: '#ff0000' });
    s.onChange.mockImplementation(() => s.set({ value: '#123456' }));
    s.open();
    s.t.input.focus(s.find('textField')!);
    edit(s, '00f');
    expect(s.t.field!.value).toBe('#123456');
  });
});

it('shows the marker where a host has left the colour', () => {
  const s = setup({ value: '#ffffff' });
  s.open();
  s.t.click(20, 2);
  s.frames();
  expect(s.onChange).toHaveBeenCalledWith('#ff0000');
  const square = s.find('colorSquare')!;
  expect(String.fromCodePoint(square.layer!.buffer.get(1, 1)!.glyph)).toBe('○');
  expect(square.layer!.buffer.get(1, 1)!.bg).toBe(toColor('#ffffff'));
});

it('can be used on a small screen', () => {
  const s = setup({ y: 6 }, { cols: 40, rows: 12 });
  s.open();
  expect(s.find('colorSquare')!.rect.rows).toBeGreaterThanOrEqual(4);
  expect(s.find('hueStrip')!.rect.rows).toBe(1);
  expect(s.find('textField')!.rect.rows).toBe(1);
});

it('a press on a marker keeps the exact colour', () => {
  const s = setup({ defaultValue: '#7a5533' });
  s.open();
  for (const [name, glyph] of [['colorSquare', '○'], ['hueStrip', '■']]) {
    const { x, y, cols, rows } = s.find(name)!.rect;
    const lines = s.t.screen().split('\n').slice(y, y + rows).map((line) => Array.from(line).slice(x, x + cols));
    const row = lines.findIndex((line) => line.includes(glyph));
    s.t.click(x + lines[row].indexOf(glyph), y + row);
  }
  expect(s.onChange).not.toHaveBeenCalled();
});

it('Right never takes the hue back at the end of the strip', () => {
  const s = setup({ defaultValue: '#ff0033' });
  s.open();
  s.t.input.focus(s.find('hueStrip'));
  s.t.key('ArrowRight');
  expect(s.onChange).not.toHaveBeenCalled();
});

it('keeps the hue while a host that holds the colour has not answered', () => {
  const s = setup({ value: '#0080ff' });
  s.open();
  s.set({ value: '#0080ff' });
  const square = s.find('colorSquare')!;
  const { x, y, cols, rows } = square.rect;
  s.t.pointer('down', x + cols - 1, y + rows - 1);
  expect(s.onChange.mock.lastCall).toEqual(['#000000']);
  s.set({ value: '#000000' });
  s.frames();
  s.t.pointer('move', x + cols - 1, y + 2);
  s.t.pointer('move', x + cols - 1, y);
  expect(s.onChange.mock.lastCall).toEqual(['#0080ff']);
});
