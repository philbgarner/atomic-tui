import { describe, expect, it, vi } from 'vitest';
import { mixColor } from '../animation/values';
import { createLog, type MessageLog } from '../text/log';
import { createTheme } from '../theme/theme';
import { testControl } from '../ui/testControl';
import { logTop, messageLog, type MessageLogState } from './messageLog';

const still = createTheme({ animations: false });

/** 10 columns of text and the bar, 4 rows. */
function setup(log: MessageLog, theme = still) {
  const t = testControl(messageLog, { log, width: 11, height: 4 }, { theme });
  return {
    ...t,
    rows: () => t.text().split('\n').slice(0, 4).map((line) => line.slice(0, 10).trimEnd()),
    bar: () => t.text().split('\n').slice(0, 4).map((line) => line[10]).join(''),
    state: () => t.node.view.state as MessageLogState,
  };
}
const filled = (count: number, capacity?: number) => {
  const log = createLog({ capacity });
  for (let i = 1; i <= count; i++) log.add(`m${i}`);
  return log;
};

it('logTop', () => {
  const rows = [[1, 0], [2, 0], [2, 1], [3, 0], [4, 0]].map(([id, line]) => ({ id, line }));
  expect(logTop(rows, null, 2)).toBe(3);
  expect(logTop(rows, null, 9)).toBe(0);
  expect(logTop(rows, { id: 2, line: 1 }, 2)).toBe(2);
  expect(logTop(rows, { id: 2, line: 7 }, 2)).toBe(2);
  expect(logTop(rows, { id: 4, line: 0 }, 2)).toBe(3);
  expect(logTop(rows, { id: 0, line: 0 }, 2)).toBe(0);
  expect(logTop([], { id: 1, line: 0 }, 2)).toBe(0);
});

it('fills from the top, then follows the newest', () => {
  const log = filled(2);
  const s = setup(log);
  expect(s.rows()).toEqual(['m1', 'm2', '', '']);
  expect(s.bar()).toBe('    ');
  log.add('a message of three lines');
  s.frame();
  expect(s.rows()).toEqual(['m2', 'a message', 'of three', 'lines']);
  expect(s.bar()).toBe('▲░█▼');
});

it('holds the view while scrolled up, also when old messages are dropped', () => {
  const log = filled(10, 10);
  const s = setup(log);
  s.wheel(0, 0, -3);
  s.frame();
  expect(s.rows()).toEqual(['m4', 'm5', 'm6', 'm7']);
  log.add('new');
  log.add('new');
  s.frame();
  expect(s.rows()).toEqual(['m4', 'm5', 'm6', 'm7']);
  for (let i = 0; i < 4; i++) log.add('more');
  s.frame();
  expect(s.rows()).toEqual(['m7', 'm8', 'm9', 'm10']);
  s.wheel(0, 0, 99);
  log.add('last');
  s.frame();
  expect(s.rows().at(-1)).toBe('last');
  expect(s.state().anchor).toBeNull();
});

it('follows again after a clear', () => {
  const log = filled(10);
  const s = setup(log);
  s.wheel(0, 0, -3);
  log.clear();
  for (let i = 1; i <= 6; i++) log.add(`n${i}`);
  s.frame();
  expect(s.rows()).toEqual(['n3', 'n4', 'n5', 'n6']);
});

it('keeps the message at the top when it wraps differently', () => {
  const log = createLog();
  for (let i = 1; i <= 6; i++) log.add(`message ${i}`);
  const s = setup(log);
  s.wheel(0, 0, -1);
  s.node.update({ log, width: 6, height: 4 });
  s.frame();
  expect(s.text().split('\n').slice(0, 2).map((line) => line.slice(0, 5))).toEqual(['messa', 'ge 2 ']);
});

it('follows again when a bigger window shows the newest', () => {
  const log = filled(8);
  const s = setup(log);
  s.wheel(0, 0, -1);
  s.node.update({ log, width: 11, height: 5 });
  s.frame();
  expect(s.state().anchor).toBeNull();
  log.add('m9');
  s.node.update({ log, width: 11, height: 4 });
  s.frame();
  expect(s.rows().at(-1)).toBe('m9');
});

it('scrolls with the bar and keys, and hands the wheel on at the ends', () => {
  const s = setup(filled(20));
  expect(s.input.focus(s.node)).toBe(true);
  s.key('Home');
  s.frame();
  expect(s.rows()[0]).toBe('m1');
  s.key('PageDown');
  s.key('ArrowDown');
  s.frame();
  expect(s.rows()[0]).toBe('m5');
  s.click(10, 0);
  s.frame();
  expect(s.rows()[0]).toBe('m4');
  s.pointer('down', 10, 1);
  s.pointer('move', 10, 9);
  s.pointer('up', 10, 9);
  s.frame();
  expect(s.rows()[3]).toBe('m20');
  const wheel = (rows: number) => s.node.def.onWheel!(s.node.view, { rows } as never);
  expect([wheel(1), wheel(-1), wheel(0)]).toEqual([false, true, false]);
});

describe('new messages', () => {
  const normal = 0xc0c0c0ff;
  const lively = createTheme();
  it('start bright and reach their colour in half a second', () => {
    const log = filled(1);
    const s = setup(log, lively);
    expect(s.cell(0, 0)?.fg).toBe(normal);
    log.add(['a', { text: 'b', fg: '#ff0000' }]);
    s.frame();
    const at = (x: number) => s.cell(x, 1)!.fg;
    expect([at(0), at(1)]).toEqual([0xffffffff, mixColor('#ff0000', '#ffffff', 0.6)]);
    for (let i = 0; i < 16; i++) s.frame();
    expect(at(0)).toBeLessThan(0xffffffff);
    expect(at(0)).toBeGreaterThan(normal);
    for (let i = 0; i < 17; i++) s.frame();
    expect([at(0), at(1), s.cell(0, 0)?.fg]).toEqual([normal, 0xff0000ff, normal]);
    expect(s.state().live.fades.size + s.state().live.running.size).toBe(0);
  });

  it('appear at once without animations', () => {
    const log = createLog();
    const s = setup(log);
    log.add('a');
    s.frame();
    expect(s.cell(0, 0)?.fg).toBe(normal);
    const reduced = setup(createLog(), lively);
    reduced.ui.animator.setReducedMotion(true);
    (reduced.node.props as unknown as { log: MessageLog }).log.add('a');
    reduced.frame();
    expect(reduced.cell(0, 0)?.fg).toBe(normal);
    expect(reduced.state().live.running.size).toBe(0);
  });
});

it('lets go of its log when it is removed or gets another', () => {
  const log = filled(8);
  const stop = vi.fn();
  const watched: MessageLog = {
    capacity: log.capacity,
    get entries() {
      return log.entries;
    },
    add: log.add,
    clear: log.clear,
    subscribe(listener) {
      const end = log.subscribe(listener);
      return () => {
        stop();
        end();
      };
    },
  };
  const s = setup(watched, createTheme());
  s.wheel(0, 0, -2);
  log.add('fading');
  const other = filled(12);
  s.node.update({ log: other, width: 11, height: 4 });
  s.frame();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(s.rows().at(-1)).toBe('m12');
  expect(s.state().live.fades.size + s.state().live.running.size).toBe(0);
  expect(s.cell(0, 3)?.fg).toBe(0xc0c0c0ff);
  other.add('x');
  s.ui.root.setChildren([]);
  s.frame();
  expect(s.state().live.running.size).toBe(0);
  other.add('y');
  expect(s.state().live.running.size).toBe(0);
  // Back again: what came meanwhile isn't new.
  s.ui.root.setChildren([s.node]);
  s.frame();
  expect(s.rows().at(-1)).toBe('y');
  expect(s.state().live.fades.size).toBe(0);
});
