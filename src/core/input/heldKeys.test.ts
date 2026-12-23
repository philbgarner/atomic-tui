import { expect, it } from 'vitest';
import { createHeldKeys } from './heldKeys';

it('takes a game key away once, then keeps it quiet until it is released', () => {
  const held = createHeldKeys<string>();
  expect(held.down('KeyW', false, false)).toBe('dispatch');
  held.decided('KeyW', 'outside', 'w', false);
  expect(held.down('KeyW', true, false)).toBe('pass');
  expect(held.take()).toEqual(['w']);
  expect(held.take()).toEqual([]);
  expect(held.down('KeyW', true, true)).toBe('swallow');
  expect(held.down('KeyW', true, false)).toBe('swallow');
  expect(held.up('KeyW')).toBe('swallow');
  expect(held.up('KeyW')).toBe('pass');
});

it('keeps a UI key from the game after the keyboard went back', () => {
  const held = createHeldKeys<string>();
  held.down('ArrowUp', false, true);
  held.decided('ArrowUp', 'ui', 'up', false);
  expect(held.down('ArrowUp', true, true)).toBe('dispatch');
  expect(held.down('ArrowUp', true, false)).toBe('swallow');
  expect(held.up('ArrowUp')).toBe('swallow');
  expect(held.down('ArrowUp', false, false)).toBe('dispatch');
});

it('starts again after a lost release, and passes on what it does not know', () => {
  const held = createHeldKeys<string>();
  held.decided('KeyW', 'ui', 'w', true);
  expect(held.take()).toEqual([]);
  expect(held.down('KeyW', false, false)).toBe('dispatch');
  expect(held.down('KeyA', true, false)).toBe('dispatch');
  expect(held.up('KeyB')).toBe('pass');
  held.decided('KeyC', 'ui', 'c', false);
  held.clear();
  expect(held.up('KeyC')).toBe('pass');
});
