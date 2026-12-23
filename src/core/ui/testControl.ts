// A test helper for controls; not part of the library.
import { createAnimator } from '../animation/animator';
import type { Cell } from '../buffer/buffer';
import { createLayerStack, type LayerStack } from '../buffer/layers';
import type { EffectHandle, EffectTarget } from '../effects/attachments';
import type { EffectDef, EffectParams } from '../effects/effect';
import { createFrameScheduler, type FrameScheduler } from '../frame';
import { createController, type Controller, type PointerInput } from '../input/controller';
import type { UiKeyEvent } from '../input/events';
import type { DomField, FieldOptions } from '../input/field';
import { nodeOrigin } from '../input/hit';
import type { GridMetrics } from '../render/geometry';
import type { Theme } from '../theme/theme';
import type { ControlDef, NodeProps } from './control';
import { createNode, type UiNode } from './node';
import { createUi, type Ui, type UiRenderer } from './ui';

export interface FakeEffect {
  readonly def: EffectDef;
  readonly target: EffectTarget | undefined;
  readonly handle: EffectHandle;
  removed: boolean;
}

/** A renderer without a screen. `effects` records every `addEffect`. */
export function fakeRenderer(cols: number, rows: number) {
  let grid: GridMetrics = { cols, rows, scale: 2, left: 0, top: 0 };
  const listeners = new Set<(grid: GridMetrics) => void>();
  const effects: FakeEffect[] = [];
  const renderer: UiRenderer & { effects: FakeEffect[]; resize(cols: number, rows: number): void } = {
    get grid() {
      return grid;
    },
    onGridChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    addEffect(def, target, params) {
      let current: EffectParams = { ...def.params, ...params };
      const effect: FakeEffect = {
        def,
        target,
        removed: false,
        handle: {
          get params() {
            return current;
          },
          enabled: true,
          set(changes) {
            current = { ...current, ...changes };
          },
          remove() {
            effect.removed = true;
          },
        },
      };
      effects.push(effect);
      return effect.handle;
    },
    effects,
    resize(nextCols, nextRows) {
      grid = { ...grid, cols: nextCols, rows: nextRows };
      for (const listener of [...listeners]) listener(grid);
    },
  };
  return renderer;
}

/** Frames that run only when told to, 16 ms apart. */
export function manualFrames() {
  let time = 0;
  let waiting = false;
  const scheduler: FrameScheduler = createFrameScheduler({
    request() {
      waiting = true;
      return 1;
    },
    cancel() {
      waiting = false;
    },
  });
  return {
    scheduler,
    /** Whether anything asked for a frame. */
    get waiting() {
      return waiting;
    },
    frame(at = time + 16) {
      time = at;
      waiting = false;
      scheduler.flush(at);
    },
  };
}

/** A hidden field without a page. What the user does in it goes through `type`, `move` and `compose`. */
export class FakeField implements DomField {
  readonly options: FieldOptions;
  value = '';
  selectionStart = 0;
  selectionEnd = 0;
  selectionDirection: DomField['selectionDirection'] = 'none';
  composing = false;
  closed = false;
  reopened = 0;
  focused = 0;
  placed: { col: number; row: number } | null = null;
  /** How often its value was set by the control. */
  written = 0;

  constructor(options: FieldOptions) {
    this.options = options;
  }
  setValue(value: string): void {
    if (value === this.value) return;
    this.written++;
    this.value = value;
    this.setSelection(value.length, value.length);
  }
  setSelection(start: number, end: number, direction: DomField['selectionDirection'] = 'none'): void {
    this.selectionStart = Math.min(start, this.value.length);
    this.selectionEnd = Math.min(end, this.value.length);
    this.selectionDirection = direction;
  }
  place(col: number, row: number): void {
    this.placed = { col, row };
  }
  focus(): void {
    this.focused++;
  }
  reopen(): void {
    this.reopened++;
    this.endComposition();
  }
  close(): void {
    this.closed = true;
  }
  private put(text: string): number {
    const { value, selectionStart: start, selectionEnd: end } = this;
    this.value = value.slice(0, start) + text + value.slice(end);
    this.setSelection(start + text.length, start + text.length);
    return start;
  }
  private report(): void {
    if (!this.closed) this.options.onChange();
  }
  /** Replace the selection, as typing and pasting do. */
  type(text: string): void {
    this.put(text);
    this.report();
  }
  /** Move the selection, as arrow keys do. */
  move(start: number, end = start, direction: DomField['selectionDirection'] = 'none'): void {
    this.setSelection(start, end, direction);
    this.report();
  }
  private composed: { start: number; end: number } | null = null;
  /** Type with an input method: the next `compose` replaces this text. */
  compose(text: string): void {
    this.composing = true;
    if (this.composed) this.setSelection(this.composed.start, this.composed.end);
    const start = this.put(text);
    this.composed = { start, end: start + text.length };
    this.report();
  }
  endComposition(): void {
    this.composed = null;
    if (!this.composing) return;
    this.composing = false;
    this.report();
  }
}

export interface TestControl {
  readonly ui: Ui;
  readonly node: UiNode;
  readonly layers: LayerStack;
  readonly input: Controller;
  /** The newest hidden field, unless it has been closed. */
  readonly field: FakeField | null;
  /** The node's layer buffer as text. */
  text(): string;
  /** All visible layers over each other as text, so that popups can be read. */
  screen(): string;
  /** A cell of the node's layer. */
  cell(x: number, y: number): Cell | null;
  /** Runs one scheduler frame, by default 16 ms after the last. */
  frame(time?: number): void;
  resize(cols: number, rows: number): void;
  /** The mouse, at a cell inside the node. */
  pointer(type: PointerInput['type'], x: number, y: number, more?: Partial<PointerInput>): void;
  /** Move there, press and let go. */
  click(x: number, y: number, button?: number): void;
  wheel(x: number, y: number, rows: number, cols?: number): void;
  key(key: string, more?: Partial<UiKeyEvent>): 'used' | 'blocked' | 'pass';
}

const NO_MODIFIERS = { shift: false, ctrl: false, alt: false, meta: false };

/** One control on a small screen (20 x 5) without a browser, drawn once. */
export function testControl<P extends object, S, St extends object>(
  def: ControlDef<P, S, St>,
  props: NodeProps<P, St>,
  options: { cols?: number; rows?: number; theme?: Theme; children?: readonly UiNode[] } = {},
): TestControl {
  const { cols = 20, rows = 5, theme, children = [] } = options;
  const renderer = fakeRenderer(cols, rows);
  const { scheduler, frame } = manualFrames();
  const layers = createLayerStack();
  const animator = createAnimator({ scheduler, motionQuery: null });
  const ui = createUi({ renderer, layers, theme, scheduler, animator });
  let field: FakeField | null = null;
  const input = createController({ ui, layers, createField: (fieldOptions) => (field = new FakeField(fieldOptions)) });
  ui.afterUpdate(input.sync);
  const node = createNode(def, props);
  node.setChildren(children);
  ui.root.setChildren([node]);
  frame();
  let time = 0;
  const cellOf = (x: number, y: number) => {
    const origin = nodeOrigin(node);
    return { col: origin.x + x, row: origin.y + y };
  };
  const pointer: TestControl['pointer'] = (type, x, y, more) =>
    input.pointer({ ...NO_MODIFIERS, type, id: 1, kind: 'mouse', button: 0, ...cellOf(x, y), time, ...more });
  return {
    ui,
    node,
    layers,
    input,
    get field() {
      return field?.closed === false ? field : null;
    },
    text: () => node.layer?.buffer.toText() ?? '',
    screen() {
      const grid = Array.from({ length: renderer.grid.rows }, () => Array<string>(renderer.grid.cols).fill(' '));
      for (const layer of layers.layers) {
        if (!layer.visible) continue;
        for (let y = 0; y < layer.buffer.rows; y++) {
          for (let x = 0; x < layer.buffer.cols; x++) {
            const glyph = layer.buffer.get(x, y)?.glyph ?? 0;
            const row = grid[layer.y + y];
            if (glyph !== 0 && row?.[layer.x + x] !== undefined) row[layer.x + x] = String.fromCodePoint(glyph);
          }
        }
      }
      return grid.map((row) => row.join('').trimEnd()).join('\n');
    },
    cell: (x, y) => node.layer?.buffer.get(x, y) ?? null,
    frame,
    resize: renderer.resize,
    pointer,
    click(x, y, button = 0) {
      time += 1000; // so that two never make a double click
      for (const type of ['move', 'down', 'up'] as const) pointer(type, x, y, { button });
    },
    wheel: (x, y, rows, cols = 0) => input.wheel({ ...NO_MODIFIERS, ...cellOf(x, y), rows, cols }),
    key: (key, more) => input.key({ ...NO_MODIFIERS, key, code: key, repeat: false, ...more }),
  };
}
