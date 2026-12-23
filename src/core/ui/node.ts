import type { Layer } from '../buffer/layers';
import type { CellRect } from '../effects/attachments';
import { controlOverrides, defaultTheme, mergeDefined, type Theme } from '../theme/theme';
import { LAYER_ORDER, type CommonProps, type ControlDef, type ControlView, type NodeProps } from './control';
import type { Align, Anchor, ContentBox, ContentLayout, Extent, FloatPlacement, Insets, LayoutBox } from './layout';
import type { Ui } from './ui';

/** One control in the tree. */
export interface UiNode {
  readonly def: ControlDef;
  /** One object for the node's whole life; reads live values. */
  readonly view: ControlView;
  /** With the definition's defaults filled in. */
  readonly props: Readonly<CommonProps>;
  readonly parent: UiNode | null;
  /** Those given to it and its own parts. */
  readonly children: readonly UiNode[];
  /** Where layout put it on the grid, not clipped. */
  readonly rect: CellRect;
  /** The part that can be seen. */
  readonly clip: CellRect;
  readonly layer: Layer | null;
  readonly shown: boolean;
  /** Its own or inherited. */
  readonly disabled: boolean;
  /** Its own or inherited. */
  readonly passThrough: boolean;
  /** Replaces all props. */
  update(props: object): void;
  /** Its own parts stay. */
  setChildren(children: readonly UiNode[]): void;
}

export interface Interaction {
  hovered: boolean;
  pressed: boolean;
  focused: boolean;
}

/** The UI a node belongs to, as the node sees it. */
export interface NodeHost {
  readonly ui: Ui;
  layoutChanged(): void;
  paintChanged(): void;
  /** Keep an error from the definition until the end of the pass. */
  failed(error: unknown): void;
}

const NOWHERE: CellRect = { x: 0, y: 0, cols: 0, rows: 0 };
const IDLE: Interaction = { hovered: false, pressed: false, focused: false };
const HANDLER = /^on[A-Z]/;
const PERCENT = /^\d+(\.\d+)?%$/;
const ANCHORS: ReadonlySet<Anchor> = new Set<Anchor>([
  'top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right',
]);
const ALIGNS: ReadonlySet<Align> = new Set<Align>(['start', 'center', 'end', 'stretch']);

/** Throw for a common prop that layout can't work with. */
function checkProps(name: string, props: CommonProps): void {
  const wrong = (key: string, value: unknown, need: string): Error =>
    new Error(`Control "${name}": ${key} must be ${need}, not ${typeof value === 'string' ? `"${value}"` : String(value)}.`);
  for (const key of ['width', 'height'] as const) {
    const size = props[key];
    const valid =
      size === undefined || size === 'fill' || size === 'fit' ||
      (typeof size === 'number' ? Number.isFinite(size) : typeof size === 'string' && PERCENT.test(size));
    if (!valid) throw wrong(key, size, 'a number of cells, a percentage such as "50%", "fill" or "fit"');
  }
  for (const key of ['minWidth', 'minHeight', 'x', 'y'] as const) {
    const value = props[key];
    if (value !== undefined && !Number.isFinite(value)) throw wrong(key, value, 'a finite number');
  }
  for (const key of ['maxWidth', 'maxHeight'] as const) {
    const value = props[key];
    if (value !== undefined && (typeof value !== 'number' || Number.isNaN(value))) throw wrong(key, value, 'a number');
  }
  if (props.at !== undefined && !ANCHORS.has(props.at)) throw wrong('at', props.at, `one of ${[...ANCHORS].join(', ')}`);
  if (props.alignSelf !== undefined && !ALIGNS.has(props.alignSelf)) {
    throw wrong('alignSelf', props.alignSelf, `one of ${[...ALIGNS].join(', ')}`);
  }
  if (typeof props.layer === 'number' && !Number.isFinite(props.layer)) {
    throw wrong('layer', props.layer, 'true, false or a finite number');
  }
  if (props.effects !== undefined && !Array.isArray(props.effects)) throw wrong('effects', props.effects, 'an array');
}

/** Whole cells, so that a fraction or a `NaN` from a control never reaches layout. */
function wholeContent(content: ContentLayout): ContentLayout {
  const whole = (key: string, value: number | undefined): number => {
    const n = Math.floor(value ?? 0);
    if (!Number.isFinite(n)) throw new Error(`${key} must be a finite number, not ${value}.`);
    return n;
  };
  const { insets } = content;
  const inset = (side: keyof Insets): number => Math.max(0, whole('An inset or padding', insets?.[side]));
  for (const value of [content.scroll?.x, content.scroll?.y]) {
    if (Number.isNaN(value)) throw new Error('A scroll offset must be a number, not NaN.');
  }
  return {
    ...content,
    gap: whole('The gap', content.gap),
    insets: { top: inset('top'), right: inset('right'), bottom: inset('bottom'), left: inset('left') },
  };
}

const sameList = (a: readonly UiNode[], b: readonly UiNode[]): boolean =>
  a.length === b.length && a.every((node, i) => node === b[i]);

class NodeView implements ControlView {
  readonly node: NodeImpl;

  constructor(node: NodeImpl) {
    this.node = node;
  }
  get ui(): Ui | null {
    return this.node.host?.ui ?? null;
  }
  get layer(): Layer | null {
    return this.node.layer;
  }
  get props(): object {
    return this.node.props;
  }
  get state(): unknown {
    return this.node.state;
  }
  get style(): object {
    return this.node.style;
  }
  get theme(): Theme {
    return this.node.theme;
  }
  get cols(): number {
    return this.node.rect.cols;
  }
  get rows(): number {
    return this.node.rect.rows;
  }
  get content(): ContentBox | null {
    return this.node.content;
  }
  get hovered(): boolean {
    return this.node.interaction.hovered && !this.node.disabled;
  }
  get pressed(): boolean {
    return this.node.interaction.pressed && !this.node.disabled;
  }
  get focused(): boolean {
    return this.node.interaction.focused && !this.node.disabled;
  }
  get disabled(): boolean {
    return this.node.disabled;
  }
  setState(change: object): void {
    this.node.setState(change);
  }
  repaint(): void {
    this.node.repaint();
  }
}

/** The fields below `// For ui.ts` are written by the paint pass and by nothing else. */
export class NodeImpl implements UiNode, LayoutBox {
  readonly def: ControlDef;
  readonly view: ControlView;
  props: Readonly<CommonProps>;
  parent: NodeImpl | null = null;
  /** The leading parts, the children it was given, the other parts. */
  children: readonly NodeImpl[] = [];
  /** The control that made it; null when the host did. */
  partOf: NodeImpl | null = null;
  state: unknown;
  interaction: Interaction = IDLE;
  rect: CellRect = NOWHERE;
  clip: CellRect = NOWHERE;
  content: ContentBox | null = null;
  shown = false;

  // For ui.ts
  host: NodeHost | null = null;
  layer: Layer | null = null;
  /** It must be drawn again. */
  dirty = true;
  /** The props `changed` was last told about, when they have changed since. */
  pendingPrevious: Readonly<CommonProps> | null = null;

  private hostChildren: readonly NodeImpl[] = [];
  private ownParts: readonly NodeImpl[] = [];
  private visibleChildren: readonly NodeImpl[] | null = null;
  private cachedStyle: { theme: Theme; style: object } | null = null;

  constructor(def: ControlDef, props: object) {
    this.def = def;
    this.props = this.complete(props);
    this.state = def.init?.(this.props);
    this.view = new NodeView(this);
  }

  /** The props with the defaults filled in, checked. */
  private complete(props: object): Readonly<CommonProps> {
    const complete = mergeDefined<CommonProps>(this.def.defaults ?? {}, props);
    checkProps(this.def.name, complete);
    return complete;
  }

  get disabled(): boolean {
    return this.props.disabled === true || (this.parent?.disabled ?? false);
  }
  get passThrough(): boolean {
    return this.props.passThrough === true || (this.parent?.passThrough ?? false);
  }
  get theme(): Theme {
    return this.host?.ui.theme ?? defaultTheme;
  }
  get style(): object {
    const { theme } = this;
    if (this.cachedStyle?.theme !== theme) {
      const { style: own } = this.props as { style?: object };
      const style = mergeDefined<object>(
        this.def.style?.(theme) ?? {},
        controlOverrides(theme.controls, this.def.name),
        own,
      );
      this.cachedStyle = { theme, style };
    }
    return this.cachedStyle.style;
  }

  update(props: object): void {
    const old = this.props;
    const next = this.complete(props);
    this.props = next;
    const a = new Map<string, unknown>(Object.entries(old));
    const b = new Map<string, unknown>(Object.entries(next));
    const differs = [...new Set([...a.keys(), ...b.keys()])].some(
      (key) => !HANDLER.test(key) && !Object.is(a.get(key), b.get(key)),
    );
    if (!differs) return;
    this.pendingPrevious ??= old;
    this.cachedStyle = null;
    this.dirty = true;
    this.host?.layoutChanged();
  }

  setChildren(children: readonly UiNode[]): void {
    if (sameList(children, this.hostChildren)) return;
    // Everything is checked before anything is changed.
    const next = children.map((child) => {
      if (!(child instanceof NodeImpl)) throw new Error(`Control "${this.def.name}": a child was not made by createNode.`);
      if (child.partOf) throw new Error(`Control "${child.def.name}" is a part of "${child.partOf.def.name}" and can't be moved.`);
      return child;
    });
    if (new Set(next).size !== next.length) throw new Error(`Control "${this.def.name}" was given the same child twice.`);
    const inside = next.find((child) => this.isWithin(child));
    if (inside) throw new Error(`Control "${inside.def.name}" can't be placed inside itself.`);
    const kept = new Set(next);
    for (const child of this.hostChildren) if (!kept.has(child)) child.parent = null;
    for (const child of next) {
      if (child.parent !== this) child.parent?.drop(child);
      child.parent = this;
    }
    this.hostChildren = next;
    this.childrenChanged();
    this.host?.layoutChanged();
  }

  /** Set the nodes that its definition's `parts` made. Returns whether they are others than before. */
  setParts(parts: readonly UiNode[]): boolean {
    if (sameList(parts, this.ownParts)) return false;
    const next = parts.map((part) => {
      if (!(part instanceof NodeImpl)) throw new Error(`Control "${this.def.name}": a part was not made by createNode.`);
      if (part.parent && part.partOf !== this) {
        throw new Error(`Control "${this.def.name}": the part "${part.def.name}" is already inside "${part.parent.def.name}".`);
      }
      if (this.isWithin(part)) throw new Error(`Control "${this.def.name}" can't be a part of itself.`);
      return part;
    });
    if (new Set(next).size !== next.length) throw new Error(`Control "${this.def.name}" has the same part twice.`);
    for (const part of this.ownParts) {
      if (next.includes(part)) continue;
      part.parent = null;
      part.partOf = null;
    }
    for (const part of next) {
      part.parent = this;
      part.partOf = this;
    }
    this.ownParts = next;
    this.childrenChanged();
    return true;
  }

  private childrenChanged(): void {
    this.children = [
      ...this.ownParts.filter(({ def }) => def.lead),
      ...this.hostChildren,
      ...this.ownParts.filter(({ def }) => !def.lead),
    ];
    // It may draw something about children that aren't shown themselves, as tabs do.
    this.dirty = true;
  }

  private isWithin(node: NodeImpl): boolean {
    return node === this || (this.parent?.isWithin(node) ?? false);
  }

  private drop(child: NodeImpl): void {
    this.hostChildren = this.hostChildren.filter((other) => other !== child);
    this.childrenChanged();
    this.host?.layoutChanged();
  }

  setState(change: object): void {
    const current = new Map<string, unknown>(Object.entries(this.state ?? {}));
    // A key that isn't there yet counts as different, even when its value is undefined.
    if (Object.entries(change ?? {}).every(([key, value]) => current.has(key) && Object.is(current.get(key), value))) return;
    this.state = { ...(this.state as object), ...change };
    this.dirty = true;
    this.host?.layoutChanged();
  }

  repaint(): void {
    this.dirty = true;
    this.host?.paintChanged();
  }

  setInteraction(change: Partial<Interaction>): void {
    const next = mergeDefined<Interaction>(this.interaction, change);
    const { hovered, pressed, focused } = this.interaction;
    if (next.hovered === hovered && next.pressed === pressed && next.focused === focused) return;
    this.interaction = next;
    this.repaint();
  }

  // As a LayoutBox

  get layoutProps(): Readonly<CommonProps> {
    return this.props;
  }
  get floating(): boolean {
    return this.def.layer !== undefined;
  }
  get keep(): number {
    return this.def.keep ?? 0;
  }
  get claim(): number {
    return this.def.claim ?? 0;
  }
  get ownLayer(): boolean {
    const { layer, effects } = this.props;
    return this.floating || layer === true || typeof layer === 'number' || (effects?.length ?? 0) > 0;
  }
  get late(): boolean {
    return (this.def.layer ?? -1) >= LAYER_ORDER.popup;
  }
  /** The visible children. Asked once per layout. */
  get boxes(): readonly NodeImpl[] {
    this.visibleChildren ??= this.children.filter(
      (child) =>
        child.props.hidden !== true &&
        // A popup has no closing animation, so it goes as soon as what it belongs to starts to close.
        !(child.late && this.closing) &&
        child.attempt(true, () => child.def.visible?.(child.view) !== false),
    );
    return this.visibleChildren;
  }
  private get closing(): boolean {
    return this.attempt(false, () => this.def.inert?.(this.view) === true) || (this.parent?.closing ?? false);
  }
  measureOwn(maxCols: number): Extent | null {
    if (!this.def.measure) return null;
    return this.attempt(null, () => {
      const { cols, rows } = this.def.measure!(this.view, maxCols);
      if (!Number.isFinite(cols) || !Number.isFinite(rows)) {
        throw new Error(`Control "${this.def.name}" measured ${cols} x ${rows}; both must be finite.`);
      }
      return { cols: Math.max(0, Math.ceil(cols)), rows: Math.max(0, Math.ceil(rows)) };
    });
  }
  contentLayout(): ContentLayout | null {
    if (!this.def.content) return null;
    return this.attempt(null, () => wholeContent(this.def.content!(this.view)));
  }
  placeFloat(size: Extent, screen: Extent): FloatPlacement | null {
    if (!this.def.placeFloat) return null;
    return this.attempt(null, () => {
      const placed = this.def.placeFloat!(this.view, size, screen);
      const { x, y, cols = 0, rows = 0 } = placed ?? { x: 0, y: 0 };
      if (![x, y, cols, rows].every(Number.isFinite)) {
        throw new Error(`Control "${this.def.name}" was placed at ${x}, ${y} with size ${cols} x ${rows}; all must be finite.`);
      }
      return placed;
    });
  }
  place(rect: CellRect, clip: CellRect, content: ContentBox | null, shown: boolean): void {
    this.rect = rect;
    this.clip = clip;
    this.content = content;
    this.shown = shown;
  }

  // For ui.ts

  /** Forget the last layout's answers. A node that layout then doesn't reach stays not shown. */
  beginLayout(): void {
    this.visibleChildren = null;
    this.shown = false;
  }
  /** It left the tree. */
  release(): void {
    this.host = null;
    this.layer = null;
    this.shown = false;
    this.interaction = IDLE;
  }
  /** It moves to the front with the control that made it, not by itself. */
  get floatingPart(): boolean {
    return this.floating && this.partOf !== null;
  }
  /** It belongs just behind the floating control that made it. */
  get isBehind(): boolean {
    return this.floating && this.def.behind === true && this.partOf?.floating === true;
  }
  /** Its layer's order, given that of the layer around it. */
  orderIn(around: number): number {
    if (this.isBehind) return around;
    const order = typeof this.props.layer === 'number' ? this.props.layer : (this.def.layer ?? around);
    // A popup is never behind the control that opened it, however far in front the host has put that.
    return this.floatingPart ? Math.max(order, around) : order;
  }

  private attempt<T>(fallback: T, run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (!this.host) throw error;
      this.host.failed(error);
      return fallback;
    }
  }
}

/** Make a control. It does nothing until it is put in a tree with `setChildren`. */
export function createNode<P extends object, S, St extends object>(
  def: ControlDef<P, S, St>,
  props: NodeProps<P, St>,
): UiNode {
  return new NodeImpl(def, props);
}

/** Set what the mouse and keyboard are doing to a control. */
export function setInteraction(node: UiNode, change: Partial<Interaction>): void {
  (node as NodeImpl).setInteraction(change);
}
