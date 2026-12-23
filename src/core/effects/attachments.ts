import type { Layer } from '../buffer/layers';
import { mergeParams, type EffectDef, type EffectParams } from './effect';

/** Screen cells. */
export interface CellRect {
  readonly x: number;
  readonly y: number;
  readonly cols: number;
  readonly rows: number;
}
export type EffectTarget = 'screen' | { readonly layer: Layer } | CellRect;

export interface EffectHandle {
  readonly params: EffectParams;
  /** Default true. */
  enabled: boolean;
  /** Changes only the given settings. */
  set(params: EffectParams): void;
  /** Safe to call twice. */
  remove(): void;
}

export interface Attachment {
  readonly def: EffectDef;
  readonly target: EffectTarget;
  readonly handle: EffectHandle;
  /** The time of its first draw, in ms. */
  startedAt: number | null;
}

/** Which effects are on what. The lists hold only the enabled ones, in the order added. */
export interface Attachments {
  add(def: EffectDef, target: EffectTarget, params?: EffectParams): EffectHandle;
  forLayer(layer: Layer): readonly Attachment[];
  regions(): readonly Attachment[];
  screen(): readonly Attachment[];
  /** Drop the effects of layers that are not in `layers`, without reporting a change. */
  dropMissing(layers: readonly Layer[]): void;
  /** Drop everything, without reporting a change. */
  clear(): void;
}

const layerOf = (target: EffectTarget): Layer | null =>
  typeof target === 'object' && 'layer' in target ? target.layer : null;

function checkTarget(target: EffectTarget): EffectTarget {
  if (target === 'screen') return target;
  if (typeof target !== 'object' || target === null) {
    throw new Error(`An effect goes on "screen", a layer or a rectangle of cells, not ${String(target)}.`);
  }
  if ('layer' in target) return { layer: target.layer };
  const { x, y, cols, rows } = target;
  if (![x, y, cols, rows].every((n) => Number.isFinite(n))) {
    throw new RangeError(`An effect's rectangle needs finite x, y, cols and rows, not ${x}, ${y}, ${cols}, ${rows}.`);
  }
  return { x: Math.floor(x), y: Math.floor(y), cols: Math.floor(cols), rows: Math.floor(rows) };
}

/** `changed` is called after each change that needs a new picture. */
export function createAttachments(changed: () => void): Attachments {
  let attached: readonly Attachment[] = [];
  const enabled = (test: (target: EffectTarget) => boolean): readonly Attachment[] =>
    attached.filter(({ handle, target }) => handle.enabled && test(target));

  return {
    add(def, target, changes = {}) {
      let params = mergeParams(def, def.params ?? {}, changes);
      let on = true;
      const isAttached = (): boolean => attached.includes(attachment);
      const attachment: Attachment = {
        def,
        target: checkTarget(target),
        startedAt: null,
        handle: {
          get params() {
            return params;
          },
          get enabled() {
            return on;
          },
          set enabled(next) {
            if (next === on || !isAttached()) return;
            on = next;
            changed();
          },
          set(next) {
            if (!isAttached()) return;
            const merged = mergeParams(def, params, next);
            if (merged === params) return;
            params = merged;
            changed();
          },
          remove() {
            if (!isAttached()) return;
            attached = attached.filter((other) => other !== attachment);
            changed();
          },
        },
      };
      attached = [...attached, attachment];
      changed();
      return attachment.handle;
    },
    forLayer: (layer) => enabled((target) => layerOf(target) === layer),
    regions: () => enabled((target) => target !== 'screen' && !layerOf(target)),
    screen: () => enabled((target) => target === 'screen'),
    dropMissing(layers) {
      const keep = ({ target }: Attachment): boolean => {
        const layer = layerOf(target);
        return !layer || layers.includes(layer);
      };
      if (!attached.every(keep)) attached = attached.filter(keep);
    },
    clear() {
      attached = [];
    },
  };
}
