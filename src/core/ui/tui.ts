import type { Animator } from '../animation/animator';
import { createLayerStack, type LayerStack } from '../buffer/layers';
import type { FrameScheduler } from '../frame';
import { createGlyphAtlas, type GlyphAtlas } from '../glyphs/atlas';
import { createInput, type Input } from '../input/input';
import { DEFAULT_SCALE, deviceScale } from '../render/geometry';
import { createRenderer, type Renderer } from '../render/renderer';
import type { Theme } from '../theme/theme';
import type { EffectUse } from './control';
import { syncEffects, type ActiveEffect } from './effectList';
import { chooseScale } from './minGrid';
import { createUi, type Ui } from './ui';

export interface TuiOptions {
  /** Gets the canvas. It needs a size of its own. */
  container: HTMLElement;
  /** Default: a new one. */
  atlas?: GlyphAtlas;
  theme?: Theme;
  /** The preferred text scale. Default 2. */
  scale?: number;
  /** The text gets smaller, down to scale 1, when this many cells don't fit. */
  minCols?: number;
  minRows?: number;
  /** Over the whole screen. */
  effects?: readonly EffectUse[];
  animator?: Animator;
  scheduler?: FrameScheduler;
}

export interface Tui {
  readonly atlas: GlyphAtlas;
  readonly layers: LayerStack;
  readonly renderer: Renderer;
  readonly ui: Ui;
  readonly input: Input;
  /** Replaces all three. */
  setScale(scale: number, minCols?: number, minRows?: number): void;
  /** Replaces the effects over the whole screen. */
  setEffects(effects: readonly EffectUse[]): void;
  destroy(): void;
}

interface Wanted {
  scale: number;
  minCols?: number;
  minRows?: number;
}

function checkWanted(wanted: Wanted): Wanted {
  deviceScale(wanted.scale, 1); // throws for a bad scale
  for (const key of ['minCols', 'minRows'] as const) {
    const value = wanted[key];
    if (value !== undefined && !(Number.isFinite(value) && value >= 0)) {
      throw new RangeError(`${key} must be a number of cells, not ${value}.`);
    }
  }
  return wanted;
}

/** Everything needed to show controls in `container`: an atlas, layers, a renderer the control tree and its input. */
export function createTui(options: TuiOptions): Tui {
  const { container, scheduler } = options;
  let wanted = checkWanted({
    scale: options.scale ?? DEFAULT_SCALE,
    minCols: options.minCols,
    minRows: options.minRows,
  });
  const atlas = options.atlas ?? createGlyphAtlas();
  const layers = createLayerStack();
  let scale = wanted.scale;
  const renderer = createRenderer({ container, layers, atlas, scale, scheduler });

  let ui: Ui | null = null;
  let input: Input | null = null;
  let effects: readonly ActiveEffect[] = [];
  let destroyed = false;

  // The answer depends only on the window and on what is wanted, so this can't loop.
  const settleScale = (): void => {
    const { width, height } = renderer.canvas;
    const next = chooseScale({
      ...wanted,
      deviceWidth: width,
      deviceHeight: height,
      dpr: window.devicePixelRatio,
    });
    if (next === scale) return;
    scale = next;
    renderer.setScale(next);
  };
  const setEffects = (next: readonly EffectUse[]): void => {
    if (destroyed) return;
    effects = syncEffects(effects, next, (def, params) => renderer.addEffect(def, 'screen', params));
  };

  try {
    // Before the UI's own listener, so that it lays out at the settled scale.
    renderer.onGridChange(settleScale);
    settleScale();
    ui = createUi({ renderer, layers, theme: options.theme, scheduler, animator: options.animator });
    input = createInput({ renderer, layers, ui, scheduler });
    setEffects(options.effects ?? []);
  } catch (error) {
    try {
      input?.destroy();
      ui?.destroy();
    } finally {
      renderer.destroy();
    }
    throw error;
  }

  const made = { ui, input };
  return {
    atlas,
    layers,
    renderer,
    ...made,
    setScale(nextScale, minCols, minRows) {
      if (destroyed) return;
      wanted = checkWanted({ scale: nextScale, minCols, minRows });
      settleScale();
    },
    setEffects,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try {
        made.input.destroy();
        made.ui.destroy();
      } finally {
        renderer.destroy();
      }
    },
  };
}
