import { describe, expect, it } from 'vitest';
import { createRouter, type RouterPointer, type Side } from './router';

const p = (over: Side, more: Partial<RouterPointer> = {}): RouterPointer => ({ id: 1, kind: 'mouse', over, ...more });

describe('the mouse', () => {
  it('switches the canvas on over the UI only', () => {
    const r = createRouter();
    expect(r.canvas).toBe('none');
    expect([r.move(p('ui')), r.canvas, r.mouseMove()]).toEqual(['ui', 'auto', 'ui']);
    expect([r.move(p('outside')), r.canvas, r.mouseMove()]).toEqual(['outside', 'none', 'outside']);
  });

  it('leaves a drag from outside with the outside', () => {
    const r = createRouter();
    r.down(p('outside'));
    expect([r.move(p('ui')), r.mouseMove(), r.follow(), r.wheel('ui'), r.canvas]).toEqual([
      'outside', 'outside', 'outside', 'outside', 'none',
    ]);
    expect([r.release(p('ui')), r.canvas, r.follow(), r.mouseMove()]).toEqual(['outside', 'auto', 'outside', 'ui']);
  });

  it('leaves a drag from the UI with the UI', () => {
    const r = createRouter();
    r.down(p('ui'));
    expect([r.move(p('outside')), r.mouseMove(), r.follow(), r.canvas, r.pressed]).toEqual(['ui', 'ui', 'ui', 'auto', 'ui']);
    expect([r.release(p('outside')), r.canvas, r.follow(), r.pressed]).toEqual(['ui', 'none', 'ui', null]);
  });

  it('keeps the click of a press whose UI went away', () => {
    const r = createRouter();
    r.down(p('ui'));
    r.release(p('outside'));
    r.rest('outside');
    expect(r.follow()).toBe('ui');
    r.down(p('outside'));
    expect(r.follow()).toBe('outside');
  });
});

it('leaves the canvas alone for touch', () => {
  const r = createRouter();
  const touch = (over: Side) => p(over, { id: 7, kind: 'touch' });
  expect([r.down(touch('ui')), r.canvas, r.move(touch('ui')), r.release(touch('ui')), r.canvas]).toEqual([
    'ui', 'none', 'ui', 'ui', 'none',
  ]);
  r.move(p('ui'));
  r.down(touch('ui'));
  expect(r.canvas).toBe('auto');
  r.release(touch('ui'));
  expect(r.canvas).toBe('none');
});

it('keeps two pointers apart', () => {
  const r = createRouter();
  r.down(p('ui', { id: 1, kind: 'touch' }));
  r.down(p('outside', { id: 2, kind: 'touch' }));
  expect([r.move(p('outside', { id: 1 })), r.move(p('ui', { id: 2 })), r.pressed]).toEqual(['ui', 'outside', 'ui']);
  r.release(p('ui', { id: 1, kind: 'touch' }));
  expect([r.pressed, r.canvas]).toEqual(['outside', 'none']);
  // The mouse too, while another press is outside.
  r.move(p('ui', { id: 3 }));
  expect(r.canvas).toBe('none');
});

it('uses what is under it for a release without a press', () => {
  const r = createRouter();
  expect([r.release(p('ui')), r.canvas]).toEqual(['ui', 'auto']);
  expect(r.release(p('outside'))).toBe('outside');
});

it('follows what changes under a still pointer, but not during a press', () => {
  const r = createRouter();
  r.rest('ui');
  expect([r.canvas, r.mouseMove()]).toEqual(['auto', 'ui']);
  r.down(p('ui'));
  r.rest('outside');
  expect(r.canvas).toBe('auto');
});

it('sends the context menu to the press, the last press or the keyboard', () => {
  const r = createRouter();
  r.down(p('ui'));
  expect(r.contextMenu(2, false, 'outside')).toBe('ui');
  r.release(p('ui'));
  expect(r.contextMenu(2, false, 'outside')).toBe('ui');
  expect(r.contextMenu(0, true, 'outside')).toBe('ui');
  expect(r.contextMenu(0, false, 'outside')).toBe('outside');
});

it('forgets everything on reset', () => {
  const r = createRouter();
  r.down(p('ui'));
  r.reset();
  expect([r.pressed, r.canvas, r.move(p('outside'))]).toEqual([null, 'none', 'outside']);
});
