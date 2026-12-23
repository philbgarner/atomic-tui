import { expect, it, vi } from 'vitest';
import { LOG_CAPACITY, createLog } from './log';

it('keeps messages in order and drops the oldest', () => {
  const log = createLog({ capacity: 2 });
  expect(log.add('a')).toEqual({ id: 1, text: 'a' });
  const before = log.entries;
  log.add('b');
  log.add('c');
  expect(before).toHaveLength(1);
  expect(log.entries).toEqual([{ id: 2, text: 'b' }, { id: 3, text: 'c' }]);
  log.clear();
  expect(log.entries).toEqual([]);
  expect(log.add('d').id).toBe(4);
});

it('colours spans that have no colour', () => {
  const log = createLog();
  expect(log.add('a', { color: '#ff0000' }).text).toEqual([{ text: 'a', fg: '#ff0000' }]);
  expect(log.add(['a', { text: 'b', fg: 1, bg: 2 }], { color: 3 }).text).toEqual([{ text: 'a', fg: 3 }, { text: 'b', fg: 1, bg: 2 }]);
});

it('copies a list', () => {
  const log = createLog();
  const text = ['a'];
  log.add(text);
  text.push('b');
  expect(log.entries[0].text).toEqual(['a']);
});

it('refuses a bad capacity or colour', () => {
  expect(createLog().capacity).toBe(LOG_CAPACITY);
  for (const capacity of [0, -1, 1.5, NaN, Infinity]) expect(() => createLog({ capacity })).toThrow(RangeError);
  const log = createLog();
  expect(() => log.add('a', { color: 'red' })).toThrow('red');
  expect(() => log.add([{ text: 'a', bg: 'blue' }])).toThrow('blue');
  expect(log.entries).toEqual([]);
});

it('tells its listeners, also when one throws', () => {
  const log = createLog();
  const listener = vi.fn();
  const stopBroken = log.subscribe(() => {
    throw new Error('broken');
  });
  const stop = log.subscribe(listener);
  log.subscribe(listener);
  expect(() => log.add('a')).toThrow('broken');
  expect(listener).toHaveBeenCalledTimes(2);
  stopBroken();
  stop();
  stop();
  log.clear();
  log.clear();
  expect(listener).toHaveBeenCalledTimes(3);
});
