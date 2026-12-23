import { describe, expect, it } from 'vitest';
import { createTheme, type Theme } from '../theme/theme';
import type { NodeProps } from '../ui/control';
import { testControl } from '../ui/testControl';
import { bar, type BarProps, type BarState, type BarStyle } from './bar';

type Props = NodeProps<BarProps, BarStyle>;
function setup(props: Props, theme?: Theme) {
  const t = testControl(bar, props, { cols: 40, rows: 12, theme });
  let time = 16;
  return {
    ...t,
    state: () => t.node.view.state as BarState,
    set: (change: Partial<Props>) => t.node.update({ ...t.node.props, ...change }),
    /** Let time pass, 10 ms a frame. */
    pass(ms: number) {
      for (const end = time + ms; time < end; ) t.frame((time += 10));
    },
    lines: () => t.text().split('\n').map((line) => line.trimEnd()),
    size: () => [t.node.rect.cols, t.node.rect.rows],
  };
}
const GOOD = 0x6abf40ff;
const TRAIL = 0xffffffff;
const TRACK = 0x2c2c32ff;

describe('layout', () => {
  it('has a label and a value beside it, each only when there is one', () => {
    const t = setup({ value: 50, label: 'HP\nmore' });
    expect([t.size(), t.lines()[0]]).toEqual([[3 + 10 + 1 + 7, 1], 'HP             50/100']);
    expect([t.cell(3, 0)!.bg, t.cell(7, 0)!.bg, t.cell(8, 0)!.bg]).toEqual([GOOD, GOOD, TRACK]);
    // Nothing is drawn where the value has no digit.
    expect([t.cell(14, 0)!.solid, t.cell(15, 0)!.solid]).toEqual([false, true]);
    t.set({ label: undefined, showValue: false });
    t.frame();
    expect([t.size(), t.lines()[0]]).toEqual([[10, 1], '']);
  });

  it('stays the same size as digits drop', () => {
    const t = setup({ value: 100, max: 100 });
    const { cols } = t.node.rect;
    t.set({ value: 9.2 });
    t.frame();
    expect([t.node.rect.cols, t.lines()[0]]).toEqual([cols, '            10/100']);
    t.set({ value: 1200 });
    t.frame();
    expect(t.lines()[0].trim()).toBe('1200/100');
    t.set({ value: 3, format: (value) => `${value} left` });
    t.frame();
    expect(t.lines()[0]).toBe('▌            3 left');
  });

  it('fills a given width, and text goes on the middle row', () => {
    const t = setup({ value: 100, label: 'HP', width: 30, thickness: 3 });
    expect([t.size(), t.lines()[1].startsWith('HP')]).toEqual([[30, 3], true]);
    expect([t.cell(3, 0)!.bg, t.cell(21, 2)!.bg, t.cell(22, 1)!.solid]).toEqual([GOOD, GOOD, false]);
    t.set({ width: 5 });
    t.frame();
    expect(t.node.rect.cols).toBe(5);
  });

  it('upwards has the text above and below', () => {
    const t = setup({ value: 5, max: 10, direction: 'up', label: 'MP', thickness: 2 });
    expect(t.size()).toEqual([5, 10]);
    expect([t.lines()[0], t.lines()[9]]).toEqual([' MP', ' 5/10']);
    expect([1, 4, 5, 8].map((y) => t.cell(1, y)!.bg)).toEqual([TRACK, TRACK, GOOD, GOOD]);
    expect([t.cell(0, 5)!.solid, t.cell(2, 5)!.bg, t.cell(3, 5)!.solid]).toEqual([false, GOOD, false]);
  });

  it('changes colour at the thresholds', () => {
    const at = (value: number) => setup({ value, warnBelow: 0.5, dangerBelow: 0.2, showValue: false }).cell(0, 0)!.bg;
    expect([at(51), at(50), at(20)]).toEqual([GOOD, 0xe8a020ff, 0xe04830ff]);
  });
});

describe('moving', () => {
  it('drops at once; what was lost stays, then drains', () => {
    const t = setup({ value: 80, showValue: false });
    t.set({ value: 40 });
    t.frame();
    expect(t.state()).toEqual({ fill: 0.4, trail: 0.8, target: 0.4 });
    expect([3, 4, 7, 8].map((x) => t.cell(x, 0)!.bg)).toEqual([GOOD, TRAIL, TRAIL, TRACK]);
    t.pass(490);
    expect(t.state().trail).toBe(0.8);
    t.pass(150);
    expect(t.state().trail).toBeLessThan(0.7);
    expect(t.state().trail).toBeGreaterThan(0.4);
    t.pass(200);
    expect(t.state().trail).toBe(0.4);
  });

  it('keeps the first top over two hits and waits again', () => {
    const t = setup({ value: 80 });
    t.set({ value: 60 });
    t.pass(300);
    t.set({ value: 30 });
    t.pass(400);
    expect(t.state()).toEqual({ fill: 0.3, trail: 0.8, target: 0.3 });
    t.pass(500);
    expect(t.state().trail).toBe(0.3);
  });

  it('slides up', () => {
    const t = setup({ value: 20 });
    t.set({ value: 60 });
    t.pass(60);
    expect(t.state().fill).toBeGreaterThan(0.2);
    expect(t.state().fill).toBeLessThan(0.6);
    expect(t.state().trail).toBe(t.state().fill);
    // A loss smaller than what is still to come only shortens the way.
    const { fill } = t.state();
    t.set({ value: 58 });
    t.frame();
    expect(t.state().fill).toBeLessThan(0.58);
    expect(t.state().fill).toBeGreaterThanOrEqual(fill);
    t.pass(200);
    expect(t.state()).toEqual({ fill: 0.58, trail: 0.58, target: 0.58 });
  });

  it('a gain during a drain never raises the trail', () => {
    const t = setup({ value: 100 });
    t.set({ value: 20 });
    t.pass(600);
    let { trail } = t.state();
    t.set({ value: 50 });
    for (let i = 0; i < 40; i++) {
      t.pass(10);
      const now = t.state();
      expect(now.trail).toBeLessThanOrEqual(Math.max(trail, now.fill));
      expect(now.fill).toBeLessThanOrEqual(0.5);
      trail = now.trail;
    }
    expect(t.state()).toEqual({ fill: 0.5, trail: 0.5, target: 0.5 });
    // Past the trail: it goes at once.
    t.set({ value: 10 });
    t.pass(100);
    t.set({ value: 90 });
    t.frame();
    expect(t.state().trail).toBe(t.state().fill);
  });

  it('jumps for another maximum, without animations and with reduced motion', () => {
    const t = setup({ value: 100 });
    t.set({ max: 200 });
    t.frame();
    expect(t.state()).toEqual({ fill: 0.5, trail: 0.5, target: 0.5 });
    t.ui.animator.setReducedMotion(true);
    t.set({ value: 50 });
    t.frame();
    expect(t.state()).toEqual({ fill: 0.25, trail: 0.25, target: 0.25 });
    const still = setup({ value: 100 }, createTheme({ animations: false }));
    still.set({ value: 50 });
    still.frame();
    expect(still.state()).toEqual({ fill: 0.5, trail: 0.5, target: 0.5 });
  });

  it('stops when it leaves the tree', () => {
    const t = setup({ value: 100 });
    t.set({ value: 50 });
    t.frame();
    t.ui.root.setChildren([]);
    t.pass(700);
    expect(t.state()).toEqual({ fill: 0.5, trail: 0.5, target: 0.5 });
  });
});
