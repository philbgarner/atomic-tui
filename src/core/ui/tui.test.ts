import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGlyphAtlas } from '../glyphs/atlas';
import { createNode } from './node';
import { wave } from '../effects/builtins';
import { computeGrid, deviceScale, type GridMetrics } from '../render/geometry';
import type { RendererOptions } from '../render/renderer';
import type { ControlDef } from './control';
import { fakeRenderer, manualFrames } from './testControl';
import { createTui } from './tui';

const made = vi.hoisted(() => ({ renderers: [] as ReturnType<typeof makeRenderer>[] }));
vi.mock('../render/renderer', () => ({
  createRenderer(options: RendererOptions) {
    const renderer = makeRenderer(options);
    made.renderers.push(renderer);
    return renderer;
  },
}));

/** The size and scale side of a real renderer. */
function makeRenderer(options: RendererOptions) {
  const canvas = { width: 1366, height: 768, style: { pointerEvents: '' } };
  const { addEffect, effects } = fakeRenderer(1, 1);
  const listeners: ((grid: GridMetrics) => void)[] = [];
  let scale = options.scale!;
  const compute = () => computeGrid(canvas.width, canvas.height, deviceScale(scale, 1));
  let grid = compute();
  const apply = () => {
    grid = compute();
    for (const listener of [...listeners]) listener(grid);
  };
  return {
    canvas,
    get grid() {
      return grid;
    },
    setScale: vi.fn((next: number) => {
      scale = next;
      apply();
    }),
    onGridChange(listener: (grid: GridMetrics) => void) {
      listeners.push(listener);
      return () => void listeners.splice(listeners.indexOf(listener), 1);
    },
    addEffect: vi.fn(addEffect),
    effects,
    destroy: vi.fn(),
    resize(width: number, height: number) {
      Object.assign(canvas, { width, height });
      apply();
    },
  };
}

beforeEach(() => {
  made.renderers.length = 0;
  vi.stubGlobal('window', { devicePixelRatio: 1, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

const container = {} as HTMLElement;
const last = () => made.renderers.at(-1)!;

describe('createTui', () => {
  it('settles the scale before the first layout, and after every resize', () => {
    const { scheduler, frame } = manualFrames();
    const tui = createTui({ container, scheduler, minCols: 80, minRows: 25 });
    const renderer = last();
    expect(renderer.setScale.mock.calls).toEqual([[1]]);
    const sizes: number[] = [];
    const def: ControlDef = { name: 'size', defaults: { width: 'fill', height: 1 }, paint: (c) => void sizes.push(c.cols) };
    tui.ui.root.setChildren([createNode(def, {})]);
    frame();
    renderer.resize(1920, 1080);
    expect(renderer.setScale.mock.calls).toEqual([[1], [2]]);
    // Never the 213 columns of the old scale in the new window.
    expect(sizes).toEqual([151, 106]);
    tui.setScale(3);
    expect(renderer.setScale).toHaveBeenLastCalledWith(3);
    tui.setScale(3, 80, 25);
    expect(renderer.setScale).toHaveBeenLastCalledWith(2);
  });

  it('puts effects on the screen', () => {
    const tui = createTui({ container, scheduler: manualFrames().scheduler, effects: [wave] });
    expect(last().addEffect).toHaveBeenCalledWith(wave, 'screen', wave.params);
    tui.setEffects([]);
    expect(last().effects[0].removed).toBe(true);
  });

  it('destroys the UI and the renderer once, not the atlas', () => {
    const atlas = createGlyphAtlas();
    const tui = createTui({ container, atlas, scheduler: manualFrames().scheduler });
    expect(tui.atlas).toBe(atlas);
    tui.ui.flush();
    expect(tui.layers.layers).toHaveLength(1);
    expect(tui.input.hasKeyboard).toBe(false);
    expect(tui.ui.input).not.toBeNull();
    let inputAtCleanup: unknown;
    const def: ControlDef = { name: 'watcher', mounted: (c) => () => void (inputAtCleanup = c.ui!.input) };
    tui.ui.root.setChildren([createNode(def, {})]);
    tui.ui.flush();
    tui.destroy();
    tui.destroy();
    tui.setScale(1);
    tui.setEffects([wave]);
    expect(tui.layers.layers).toHaveLength(0);
    expect(inputAtCleanup).toBeNull();
    expect(vi.mocked(window.removeEventListener)).toHaveBeenCalledTimes(vi.mocked(window.addEventListener).mock.calls.length);
    expect(last().destroy).toHaveBeenCalledTimes(1);
    expect(last().effects).toHaveLength(0);
  });

  it('refuses bad numbers, and cleans up when a later step fails', () => {
    expect(() => createTui({ container, minCols: NaN })).toThrow('minCols');
    expect(() => createTui({ container, scale: 0 })).toThrow('scale');
    expect(made.renderers).toHaveLength(0);
    const bad = { effect: wave, params: null as unknown as undefined };
    expect(() => createTui({ container, scheduler: manualFrames().scheduler, effects: [bad, null as never] })).toThrow();
    expect(last().destroy).toHaveBeenCalledTimes(1);
  });
});
