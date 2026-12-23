import { describe, expect, it, vi } from 'vitest';
import type { NodeProps } from '../ui/control';
import { testControl } from '../ui/testControl';
import { slider, snap, type SliderProps, type SliderStyle } from './slider';

function setup(props: NodeProps<SliderProps, SliderStyle> = {}) {
  const log: string[] = [];
  const handlers = {
    onChange: (value: number) => void log.push(`change ${value}`),
    onCommit: (value: number) => void log.push(`commit ${value}`),
  };
  const t = testControl(slider, { width: 14, ...handlers, ...props });
  t.input.focus(t.node);
  return { t, take: () => log.splice(0), line: () => t.text().split('\n')[0].slice(0, 14) };
}

it('snap goes to the nearest step', () => {
  expect(snap(0.33, 0, 1, 0.05)).toBe(0.35);
  expect(snap(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3);
  expect([snap(94, 0, 100, 30), snap(99.9, 0, 100, 30), snap(100, 0, 100, 30)]).toEqual([90, 90, 100]);
  expect([snap(-5, 0, 10, 1), snap(5, 3, 3, 1), snap(5, 9, 3, 1)]).toEqual([0, 3, 9]);
  expect(snap(3e-7, 0, 1e-6, 1e-7)).toBe(3e-7);
  expect(snap(2.4, 0, 9, 0)).toBe(2);
});

describe('look', () => {
  it('has the knob at the value', () => {
    expect(setup().line()).toBe('├■───────┤   0');
    expect(setup({ defaultValue: 100 }).line()).toBe('├───────■┤ 100');
    expect(setup({ defaultValue: 50, showValue: false }).line()).toBe('├──────■─────┤');
  });
  it('has room for every value', () => {
    expect(setup({ min: 0, max: 1, step: 0.05, defaultValue: 0.35 }).line()).toBe('├──■────┤ 0.35');
    expect(setup({ max: 2, format: (n) => ['Off', 'Medium', 'On'][n] }).line()).toBe('├■────┤    Off');
  });
  it('shows only the value when there is no room for more', () => {
    expect(setup({ width: 5, defaultValue: 70 }).line().trimEnd()).toBe('   70');
  });
  it('says what is wrong with a number', () => {
    expect(() => setup({ value: NaN })).toThrow('The value of "slider" must be a finite number, not NaN.');
  });
});

describe('a drag', () => {
  it('reports each change, and commits once', () => {
    const s = setup({ defaultValue: 0 });
    s.t.pointer('down', 1, 0);
    s.t.pointer('move', 4, 0);
    s.t.pointer('move', 40, 0);
    s.t.pointer('up', 40, 0);
    expect(s.take()).toEqual(['change 43', 'change 100', 'commit 100']);
    s.t.click(8, 0);
    expect(s.take()).toEqual([]);
    s.t.click(12, 0);
    expect(s.take()).toEqual([]);
  });
  it('that is cancelled tells what it changed', () => {
    const s = setup();
    s.t.pointer('down', 4, 0);
    s.t.pointer('cancel', 4, 0);
    expect(s.take()).toEqual(['change 43', 'commit 43']);
    s.t.pointer('move', 6, 0);
    expect(s.take()).toEqual([]);
  });
});

it('has keys, and leaves the wheel', () => {
  const s = setup({ step: 30, defaultValue: 100 });
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowLeft', 'PageUp', 'Home', 'ArrowRight', 'End']) expect(s.t.key(key)).toBe('used');
  expect(s.take()).toEqual([90, 60, 90, 0, 30, 100].flatMap((n) => [`change ${n}`, `commit ${n}`]));
  expect(s.t.node.def.onWheel).toBeUndefined();
  const fine = setup({ max: 1, step: 0.1 });
  for (let i = 0; i < 7; i++) fine.t.key('ArrowRight');
  expect(fine.take().at(-1)).toBe('commit 0.7');
});

it('keeps to a host that holds the value', () => {
  const onChange = vi.fn();
  const s = setup({ value: 20, onChange });
  s.t.key('ArrowRight');
  s.t.key('ArrowRight');
  s.t.frame();
  expect(onChange.mock.calls.flat()).toEqual([21, 21]);
  expect(s.line()).toMatch(/ 20$/);
});

it('a press on the knob keeps the exact value, and so does a drag back to it', () => {
  const s = setup({ defaultValue: 73, width: 20 });
  const x = s.t.text().indexOf('■');
  s.t.click(x, 0);
  expect(s.take()).toEqual([]);
  s.t.pointer('down', x, 0);
  s.t.pointer('move', x + 1, 0);
  s.t.pointer('move', x, 0);
  s.t.pointer('up', x, 0);
  expect(s.take().slice(1)).toEqual(['change 73']);
});

it('commits where it was let go, also when the host takes only that', () => {
  const s = setup({ value: 50 });
  const x = s.t.text().indexOf('■');
  s.t.pointer('down', x, 0);
  s.t.pointer('move', x + 1, 0);
  s.t.pointer('move', x, 0);
  s.t.pointer('up', x, 0);
  expect(s.take().filter((line) => line.startsWith('commit'))).toEqual([]);
});

it('a drag back never reports a value outside the range', () => {
  const s = setup({ value: 150 });
  s.t.pointer('down', 8, 0);
  expect(s.take()).toEqual([]);
  s.t.pointer('move', 4, 0);
  s.t.node.update({ ...s.t.node.props, value: 43 });
  s.t.pointer('move', 8, 0);
  expect(s.take()).toEqual(['change 43', 'change 100']);
});
