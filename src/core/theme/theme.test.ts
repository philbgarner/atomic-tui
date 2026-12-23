import { describe, expect, it } from 'vitest';
import { createTheme, defaultTheme, mergeDefined } from './theme';

describe('createTheme', () => {
  it('changes only the given keys and skips undefined', () => {
    const theme = createTheme({ colors: { accent: '#ff0000', text: undefined }, glyphs: { tick: 'v' }, frames: { window: 'double' } });
    expect(theme.colors).toEqual({ ...defaultTheme.colors, accent: 0xff0000ff });
    expect(theme.glyphs).toEqual({ ...defaultTheme.glyphs, tick: 'v' });
    expect(theme.frames).toEqual({ window: 'double', dialog: 'single', group: 'single' });
    expect(theme.animations).toBe(true);
    expect(createTheme()).toEqual(defaultTheme);
  });

  it('throws for an invalid colour or frame', () => {
    expect(() => createTheme({ colors: { accent: 'orange' } })).toThrow('Invalid colour');
    expect(() => createTheme({ frames: { window: 'dotted' as 'single' } })).toThrow('Unknown border style');
  });

  it('merges controls per name, over another theme', () => {
    const base = createTheme({ animations: false, colors: { text: '#111111' }, controls: { toggle: { a: 1, b: 2 }, text: { text: 3 } } });
    const theme = createTheme({ controls: { toggle: { b: 5 }, text: undefined, constructor: { d: 1 } } }, base);
    expect(theme.controls).toEqual({ toggle: { a: 1, b: 5 }, text: { text: 3 }, constructor: { d: 1 } });
    expect(theme.colors.text).toBe(0x111111ff);
    expect(theme.animations).toBe(false);
    expect(base.controls).toEqual({ toggle: { a: 1, b: 2 }, text: { text: 3 } });
    expect(Object.isFrozen(theme) && Object.isFrozen(theme.colors) && Object.isFrozen(theme.controls)).toBe(true);
  });
});

it('mergeDefined gives a new object, later ones winning', () => {
  const base = { a: 1, b: 2 };
  expect(mergeDefined(base, { a: 3 }, undefined, { a: 4, b: undefined })).toEqual({ a: 4, b: 2 });
  expect(base).toEqual({ a: 1, b: 2 });
});
