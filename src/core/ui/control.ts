import type { CellPainter } from '../buffer/buffer';
import type { Layer } from '../buffer/layers';
import type { CellRect } from '../effects/attachments';
import type { EffectDef, EffectParams } from '../effects/effect';
import type { ModalOptions, UiKeyEvent, UiPointerEvent, UiWheelEvent } from '../input/events';
import type { Theme } from '../theme/theme';
import type { ContentBox, ContentLayout, Extent, FloatPlacement, LayoutProps } from './layout';
import type { UiNode } from './node';
import type { Ui } from './ui';

export type EffectUse = EffectDef | { effect: EffectDef; params?: EffectParams; enabled?: boolean };

/** Props every control takes. */
export interface CommonProps extends LayoutProps {
  /** Takes no space and isn't drawn; keeps its state. */
  hidden?: boolean;
  /** Also disables everything inside it. */
  disabled?: boolean;
  /** It and everything inside it ignore the mouse. */
  passThrough?: boolean;
  /** Draw in its own layer; a number sets the order. */
  layer?: boolean | number;
  /** Gives it its own layer. */
  effects?: readonly EffectUse[];
}
export type NodeProps<P, St> = P & CommonProps & { style?: Partial<St> };

// Methods, not arrow properties, here and in ControlDef: only then is a typed definition also a plain `ControlDef`.

/** What a definition's functions get: one object for the node's whole life, reading live values. */
export interface ControlView<P extends object = object, S = unknown, St extends object = object> {
  readonly node: UiNode;
  /** Null while not in a tree. */
  readonly ui: Ui | null;
  /** The layer it is drawn in; null until first drawn. */
  readonly layer: Layer | null;
  readonly props: Readonly<P>;
  readonly state: S;
  readonly style: Readonly<St>;
  readonly theme: Theme;
  /** Its own size from the last layout. */
  readonly cols: number;
  readonly rows: number;
  readonly content: ContentBox | null;
  readonly hovered: boolean;
  readonly pressed: boolean;
  readonly focused: boolean;
  /** Its own or inherited; the three above are false when true. */
  readonly disabled: boolean;
  /** Merge into the state, then lay out and repaint. */
  setState(change: Partial<S>): void;
  repaint(): void;
}

export interface ControlDef<P extends object = object, S = unknown, St extends object = object> {
  /** Also the key in `theme.controls`. */
  readonly name: string;
  /** It floats: its own layer at this order, placed on the whole screen. */
  readonly layer?: number;
  /** Default true: its whole rectangle belongs to the UI. False: only the cells drawn in it do. */
  readonly covers?: boolean;
  /** For common props the user leaves out. */
  readonly defaults?: CommonProps;
  /** The first state. Called once per node. */
  init?(props: Readonly<P>): S;
  /** The look from the theme. `theme.controls[name]` and then the `style` prop are merged over it. */
  style?(theme: Theme): St;
  /** Default true. False acts like `hidden`. */
  visible?(c: ControlView<P, S, St>): boolean;
  /** The natural size, edges included. `maxCols` can be `Infinity`. */
  measure?(c: ControlView<P, S, St>, maxCols: number): Extent;
  /** Makes it a container. Must not read `c.cols`, `c.rows` or `c.content`. */
  content?(c: ControlView<P, S, St>): ContentLayout;
  /**
   * Nodes this control makes itself, next to the children it is given. Called on every layout, so it returns the same
   * nodes for the same things: see `keepParts`. It may create and update them, but not call `setState`.
   */
  parts?(c: ControlView<P, S, St>): readonly UiNode[];
  /** As a part: before the children of its owner, not after them. */
  readonly lead?: boolean;
  /** In a row or column that is too small, a higher one gets its room first. Default 0, and then in order. */
  readonly claim?: number;
  /** With a negative `claim`: how many cells of what it wants it gets before those with claim 0. */
  readonly keep?: number;
  /** As a floating part of a floating control: just behind its owner, at the same order. */
  readonly behind?: boolean;
  /**
   * Only for floating controls: another place than `at`, `x` and `y` give, or null. `size` is the size just worked out;
   * `c.cols` and `c.rows` are still from the last layout. A returned size is used as it is.
   */
  placeFloat?(c: ControlView<P, S, St>, size: Extent, screen: Extent): FloatPlacement | null;
  /** Draws from (0, 0), clipped to its rectangle, before its children. */
  paint?(c: ControlView<P, S, St>, painter: CellPainter): void;
  focusable?(c: ControlView<P, S, St>): boolean;
  /** True: nothing in it takes the keyboard now, as in a window that is closing. */
  inert?(c: ControlView<P, S, St>): boolean;
  /** It joined the tree. The returned function runs when it leaves. */
  mounted?(c: ControlView<P, S, St>): void | (() => void);
  /** A prop other than a handler changed. */
  changed?(c: ControlView<P, S, St>, previous: Readonly<P>): void;
  /** Its own layer has just been added, sized and drawn. The place to call `openLayer`. */
  layerAdded?(c: ControlView<P, S, St>, layer: Layer): void;
  // Input. Pointer, wheel and key events go from the innermost control outwards until a handler returns true.
  /** Return true from 'down' to hold the press: only then do the moves, 'up' and 'click' follow. */
  onPointer?(c: ControlView<P, S, St>, event: UiPointerEvent): boolean | void;
  onWheel?(c: ControlView<P, S, St>, event: UiWheelEvent): boolean | void;
  /** `'native'`: used, but the browser still does what it does with the key, such as typing it into a hidden field. */
  onKey?(c: ControlView<P, S, St>, event: UiKeyEvent): boolean | 'native' | void;
  /** `byPress`: by a press on it or in it, whose 'down' comes next. */
  onFocus?(c: ControlView<P, S, St>, byPress: boolean): void;
  onBlur?(c: ControlView<P, S, St>): void;
  /** A control inside got the focus: scroll so that `area`, in this control's own cells, can be seen. */
  onReveal?(c: ControlView<P, S, St>, area: CellRect): void;
  /** Not null: it has taken over the screen. Everything outside it is blocked. */
  modal?(c: ControlView<P, S, St>): ModalOptions | null;
  /** A press focuses it even when the game has the keyboard. For text fields. */
  readonly focusOnPress?: boolean;
}

/** Give a definition its types. */
export function defineControl<P extends object, S = undefined, St extends object = object>(
  def: ControlDef<P, S, St>,
): ControlDef<P, S, St> {
  return def;
}

/** A control whose value is held by the host (`value`) or by itself (state). */
export interface ValueView<V> {
  readonly props: { readonly value?: V; readonly onChange?: (value: V) => void };
  readonly state: { readonly value: V };
  setState(change: { value: V }): void;
}

export function currentValue<V>(c: ValueView<V>): V {
  return c.props.value !== undefined ? c.props.value : c.state.value;
}

/** Store the value unless the host holds it, and report it. The current value again does nothing. */
export function changeValue<V>(c: ValueView<V>, value: V): void {
  if (Object.is(currentValue(c), value)) return;
  if (c.props.value === undefined) c.setState({ value });
  c.props.onChange?.(value);
}

export const LAYER_ORDER = { base: 0, window: 100, dialog: 200, popup: 250, tooltip: 300 } as const;
