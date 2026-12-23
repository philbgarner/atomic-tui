import type { TextBuffer } from './buffer';

export interface LayerProps {
  /** Whole cells. */
  x: number;
  y: number;
  /** Font pixels, for gliding. */
  offsetX: number;
  offsetY: number;
  /** Higher is in front. */
  order: number;
  /** 0-1. */
  opacity: number;
  visible: boolean;
}
export interface Layer extends Readonly<LayerProps> {
  readonly buffer: TextBuffer;
  set(changes: Partial<LayerProps>): void;
}
export type StackChange = 'layers' | 'cells';
export interface LayerHit {
  layer: Layer;
  /** The cell inside the layer's buffer. */
  x: number;
  y: number;
}

export interface LayerStack {
  readonly version: number;
  /** Back to front. A new array whenever the list or its order changes. */
  readonly layers: readonly Layer[];
  add(buffer: TextBuffer, props?: Partial<LayerProps>): Layer;
  remove(layer: Layer): void;
  raise(layer: Layer): void;
  subscribe(listener: (change: StackChange) => void): () => void;
  hitTest(col: number, row: number): LayerHit | null;
}

const DEFAULTS: LayerProps = { x: 0, y: 0, offsetX: 0, offsetY: 0, order: 0, opacity: 1, visible: true };
const NUMBERS = ['x', 'y', 'offsetX', 'offsetY', 'order', 'opacity'] as const;

/** Check and normalise every given value, throwing before anything is changed. */
function checkProps(props: Partial<LayerProps>): Partial<LayerProps> {
  const checked: Partial<LayerProps> = {};
  for (const key of NUMBERS) {
    const value = props[key];
    if (value === undefined) continue;
    if (!Number.isFinite(value)) throw new RangeError(`Layer ${key} must be a finite number, not ${value}.`);
    if (key === 'x' || key === 'y') checked[key] = Math.floor(value);
    else if (key === 'opacity') checked[key] = Math.min(1, Math.max(0, value));
    else checked[key] = value;
  }
  if (props.visible !== undefined) checked.visible = Boolean(props.visible);
  return checked;
}

class StackLayer implements Layer {
  x = DEFAULTS.x;
  y = DEFAULTS.y;
  offsetX = DEFAULTS.offsetX;
  offsetY = DEFAULTS.offsetY;
  order = DEFAULTS.order;
  opacity = DEFAULTS.opacity;
  visible = DEFAULTS.visible;
  readonly buffer: TextBuffer;
  /** When it was added or last raised; breaks ties in `order`. */
  sequence: number;
  /** Stops listening to the buffer; null once removed from the stack. */
  unsubscribe: (() => void) | null = null;
  /** Assigned in the constructor, so it can be passed around on its own. */
  readonly set: (changes: Partial<LayerProps>) => void;

  constructor(buffer: TextBuffer, props: Partial<LayerProps>, sequence: number, changed: (reorder: boolean) => void) {
    Object.assign(this, props);
    this.buffer = buffer;
    this.sequence = sequence;
    this.set = (changes) => {
      const next = checkProps(changes);
      const keys = (Object.keys(next) as (keyof LayerProps)[]).filter((key) => next[key] !== this[key]);
      if (keys.length === 0) return;
      Object.assign(this, next);
      if (this.unsubscribe) changed(keys.includes('order'));
    };
  }
}

const behindFirst = (a: StackLayer, b: StackLayer): number => a.order - b.order || a.sequence - b.sequence;

export function createLayerStack(): LayerStack {
  let version = 1;
  let sequence = 0;
  let layers: readonly StackLayer[] = [];
  const listeners = new Set<(change: StackChange) => void>();

  const notify = (change: StackChange): void => {
    for (const listener of [...listeners]) listener(change);
  };
  const bump = (): void => {
    version += 1;
    notify('layers');
  };
  const onSet = (reorder: boolean): void => {
    if (reorder) {
      const sorted = [...layers].sort(behindFirst);
      if (sorted.some((layer, i) => layer !== layers[i])) layers = sorted;
    }
    bump();
  };
  const find = (layer: Layer): StackLayer | undefined => layers.find((member) => member === layer);

  return {
    get version() {
      return version;
    },
    get layers() {
      return layers;
    },
    add(buffer, props = {}) {
      const layer = new StackLayer(buffer, checkProps(props), ++sequence, onSet);
      layer.unsubscribe = buffer.subscribe(() => {
        // `unsubscribe` is checked in case the layer was removed by an earlier listener of this same change.
        if (layer.unsubscribe && layer.visible) notify('cells');
      });
      layers = [...layers, layer].sort(behindFirst);
      bump();
      return layer;
    },
    remove(layer) {
      const member = find(layer);
      if (!member) return;
      member.unsubscribe?.();
      member.unsubscribe = null;
      layers = layers.filter((other) => other !== member);
      bump();
    },
    raise(layer) {
      const member = find(layer);
      if (!member) return;
      if (!layers.some((other) => other.order === member.order && other.sequence > member.sequence)) return;
      member.sequence = ++sequence;
      layers = [...layers].sort(behindFirst);
      bump();
    },
    subscribe(listener) {
      const entry = (change: StackChange): void => listener(change);
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    hitTest(col, row) {
      const c = Math.floor(col);
      const r = Math.floor(row);
      for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i];
        if (!layer.visible || layer.opacity === 0) continue;
        const x = c - layer.x;
        const y = r - layer.y;
        if (layer.buffer.isSolid(x, y)) return { layer, x, y };
      }
      return null;
    },
  };
}
