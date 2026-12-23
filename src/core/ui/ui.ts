import { animations, type Animator } from '../animation/animator';
import { createBuffer, ownedPainter, ownerAt, type TextBuffer } from '../buffer/buffer';
import type { Layer, LayerStack } from '../buffer/layers';
import type { CellRect } from '../effects/attachments';
import { frames, type FrameScheduler } from '../frame';
import type { UiInput } from '../input/controller';
import type { GridMetrics } from '../render/geometry';
import type { Renderer } from '../render/renderer';
import { defaultTheme, type Theme } from '../theme/theme';
import type { ControlDef, EffectUse } from './control';
import { syncEffects, type ActiveEffect } from './effectList';
import { layoutTree, type ContentBox } from './layout';
import { NodeImpl, type NodeHost, type UiNode } from './node';

export type UiRenderer = Pick<Renderer, 'grid' | 'onGridChange' | 'addEffect'>;
export interface UiOptions {
  renderer: UiRenderer;
  layers: LayerStack;
  /** Default `defaultTheme`. */
  theme?: Theme;
  /** Default: the shared `frames`. */
  scheduler?: FrameScheduler;
  /** Default: the shared `animations`. */
  animator?: Animator;
}

export interface Ui {
  /** A full-screen stack that covers nothing. */
  readonly root: UiNode;
  readonly grid: GridMetrics;
  readonly layers: LayerStack;
  readonly animator: Animator;
  readonly theme: Theme;
  /** The mouse and keyboard; null without them. Set by the library. */
  input: UiInput | null;
  setTheme(theme: Theme): void;
  /** The control at a cell inside that layer's buffer. */
  nodeAt(layer: Layer, x: number, y: number): UiNode | null;
  /** The shown, enabled controls that take the keyboard, in tree order. */
  focusables(within?: UiNode): readonly UiNode[];
  /** Put the floating control around `node` in front of the others of its order. */
  raise(node: UiNode): void;
  /** Called at the start of each pass, before layout. Returns an unsubscribe function. */
  beforeUpdate(listener: () => void): () => void;
  /** Called after everything is drawn. What it changes is drawn in the next frame. */
  afterUpdate(listener: () => void): () => void;
  requestUpdate(): void;
  /** Lay out and paint now. */
  flush(): void;
  destroy(): void;
}

/** One control as it is drawn in a layer. */
interface Entry {
  readonly node: NodeImpl;
  readonly rect: CellRect;
  readonly clip: CellRect;
  readonly content: ContentBox | null;
  readonly disabled: boolean;
  readonly passThrough: boolean;
}

/** A layer that this layout needs. */
interface Plan {
  readonly owner: NodeImpl;
  readonly order: number;
  /** The root or floating node it moves with. */
  readonly top: NodeImpl;
  /** For a floating node: the `top` of the layer around it. */
  readonly outer: NodeImpl | null;
  readonly entries: Entry[];
}

/** What the layers inside a floating control take over from its own layer when that changes. */
interface Follow {
  readonly visible: boolean;
  readonly opacity: number;
  readonly offsetX: number;
  readonly offsetY: number;
  /** How far the layer is from where layout put it. */
  readonly dx: number;
  readonly dy: number;
}

/** A layer that exists. */
interface Surface {
  readonly owner: NodeImpl;
  readonly layer: Layer;
  readonly buffer: TextBuffer;
  /** The owner's rectangle at the last layout. */
  rect: CellRect;
  /** The position last written. Never compared with the layer's own, which an animation may have moved. */
  x: number;
  y: number;
  order: number;
  /** As in `Plan`. */
  top: NodeImpl;
  /** What was last passed on to the layers inside. */
  followed: Follow;
  entries: readonly Entry[];
  effects: readonly ActiveEffect[];
  /** The `effects` prop that `effects` was made from. */
  uses: readonly EffectUse[];
  repaint: boolean;
}

/** How often hooks may change the tree again within one pass before the rest waits for the next frame. */
const MAX_ROUNDS = 10;
const NO_EFFECTS: readonly EffectUse[] = [];

const ROOT: ControlDef = { name: 'root', covers: false, content: () => ({ direction: 'stack' }) };

const sameRect = (a: CellRect, b: CellRect): boolean =>
  a.x === b.x && a.y === b.y && a.cols === b.cols && a.rows === b.rows;

const sameContent = (a: ContentBox | null, b: ContentBox | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    sameRect(a.rect, b.rect) &&
    a.size.cols === b.size.cols &&
    a.size.rows === b.size.rows &&
    a.scroll.x === b.scroll.x &&
    a.scroll.y === b.scroll.y);

const sameEntry = (a: Entry, b: Entry): boolean =>
  a.node === b.node &&
  a.disabled === b.disabled &&
  a.passThrough === b.passThrough &&
  sameRect(a.rect, b.rect) &&
  sameRect(a.clip, b.clip) &&
  sameContent(a.content, b.content);

const sameEntries = (a: readonly Entry[], b: readonly Entry[]): boolean =>
  a.length === b.length && a.every((entry, i) => sameEntry(entry, b[i]));

const contains = (rect: CellRect, x: number, y: number): boolean =>
  x >= rect.x && x < rect.x + rect.cols && y >= rect.y && y < rect.y + rect.rows;

/** Lay out a tree of controls and keep it painted in layers of its own. */
export function createUi(options: UiOptions): Ui {
  const { renderer, layers, scheduler = frames, animator = animations } = options;
  let theme = options.theme ?? defaultTheme;
  const root = new NodeImpl(ROOT, {});

  let layoutDirty = true;
  let paintDirty = false;
  /** Everything is to be painted again. */
  let themeChanged = false;
  let running = false;
  /** A `parts` function is running. What it updates is part of the pass, so it asks for no other. */
  let makingParts = false;
  let destroyed = false;
  let failure: { error: unknown } | null = null;

  /** Every node in the tree at the last pass, with what its `mounted` returned. */
  const members = new Map<NodeImpl, (() => void) | null>();
  const surfaces = new Map<NodeImpl, Surface>();
  /** The root, then the floating nodes that are shown and aren't parts of others, back to front. */
  let tops: NodeImpl[] = [root];
  const before = new Set<() => void>();
  const after = new Set<() => void>();

  const failed = (error: unknown): void => {
    failure ??= { error };
  };
  /** Run code that isn't ours. Its error is kept until the end, so one broken control never blanks the screen. */
  const guard = (run: () => void): boolean => {
    try {
      run();
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };
  const throwFailure = (): void => {
    const found = failure;
    failure = null;
    if (found) throw found.error;
  };
  /** A running pass asks for the next one itself, at its end. */
  const request = (): void => {
    if (!running && !destroyed) scheduler.request(pass, 'paint');
  };

  // --- The tree ---

  const join = (node: NodeImpl): void => {
    members.set(node, null);
    node.host = host;
    guard(() => {
      const cleanup = node.def.mounted?.(node.view);
      if (typeof cleanup !== 'function') return;
      // `mounted` itself may have destroyed the UI.
      if (members.has(node)) members.set(node, cleanup);
      else cleanup();
    });
  };
  const leave = (node: NodeImpl): void => {
    const cleanup = members.get(node);
    members.delete(node);
    if (cleanup) guard(cleanup);
    // It may already belong to another UI.
    if (node.host === host) node.release();
  };

  /** Let a control make its parts. After an error it keeps the old ones. Returns whether they are others than before. */
  const syncParts = (node: NodeImpl): boolean => {
    if (!node.def.parts) return false;
    let changed = false;
    guard(() => {
      let parts: readonly UiNode[];
      makingParts = true;
      try {
        parts = node.def.parts!(node.view);
      } finally {
        makingParts = false;
      }
      changed = node.setParts(parts);
    });
    return changed;
  };

  const leaveRemoved = (): Set<NodeImpl> => {
    const nodes = new Set<NodeImpl>();
    const collect = (node: NodeImpl): void => {
      nodes.add(node);
      node.children.forEach(collect);
    };
    collect(root);
    for (const node of [...members.keys()]) if (!nodes.has(node)) leave(node);
    return nodes;
  };

  /** Tell nodes that they joined, left or changed, and let them make their parts. */
  const syncTree = (): void => {
    for (const node of leaveRemoved()) {
      if (destroyed) return;
      if (!members.has(node)) join(node);
    }
    let partsChanged = false;
    // Parents first: `changed` of a control comes before its `parts`, and what those update is told in the same walk.
    const walk = (node: NodeImpl): void => {
      if (destroyed) return;
      if (!members.has(node)) join(node);
      const previous = node.pendingPrevious;
      if (previous && !destroyed) {
        node.pendingPrevious = null;
        guard(() => node.def.changed?.(node.view, previous));
      }
      if (destroyed) return;
      if (syncParts(node)) partsChanged = true;
      node.children.forEach(walk);
    };
    walk(root);
    if (partsChanged && !destroyed) leaveRemoved();
  };

  // --- Layers ---

  const planLayers = (): Map<NodeImpl, Plan> => {
    const plans = new Map<NodeImpl, Plan>();
    const visit = (node: NodeImpl, around: Plan | null, inDisabled: boolean, inPassThrough: boolean): void => {
      let plan = around;
      if (!plan || node.ownLayer) {
        const top = !plan || node.floating ? node : plan.top;
        const outer = node.floating ? (plan?.top ?? null) : null;
        plan = { owner: node, order: node.orderIn(plan?.order ?? 0), top, outer, entries: [] };
        plans.set(node, plan);
      }
      const { rect, clip, content } = node;
      const disabled = inDisabled || node.props.disabled === true;
      const passThrough = inPassThrough || node.props.passThrough === true;
      plan.entries.push({ node, rect, clip, content, disabled, passThrough });
      for (const child of node.boxes) if (child.shown) visit(child, plan, disabled, passThrough);
    };
    visit(root, null, false, false);
    return plans;
  };

  const dropSurface = (surface: Surface): void => {
    surfaces.delete(surface.owner);
    // Its effects go with it.
    guard(() => layers.remove(surface.layer));
  };

  const followOf = ({ layer, x, y }: Pick<Surface, 'layer' | 'x' | 'y'>): Follow => ({
    visible: layer.visible,
    opacity: layer.opacity,
    offsetX: layer.offsetX,
    offsetY: layer.offsetY,
    dx: layer.x - x,
    dy: layer.y - y,
  });

  /** Animations know only a floating control's own layer, so pass their changes on to the layers inside it. */
  const followTops = (): void => {
    for (const surface of [...surfaces.values()]) {
      if (surface.owner !== surface.top) continue;
      const old = surface.followed;
      const next = followOf(surface);
      const { visible, opacity, offsetX, offsetY } = next;
      const change = {
        ...(visible !== old.visible && { visible }),
        ...(opacity !== old.opacity && { opacity }),
        ...(offsetX !== old.offsetX && { offsetX }),
        ...(offsetY !== old.offsetY && { offsetY }),
      };
      const [dx, dy] = [next.dx - old.dx, next.dy - old.dy];
      if (Object.keys(change).length === 0 && dx === 0 && dy === 0) continue;
      // First, because each `set` below calls this again.
      surface.followed = next;
      for (const { top, owner, layer } of [...surfaces.values()]) {
        if (top === surface.owner && owner !== top) layer.set({ ...change, x: layer.x + dx, y: layer.y + dy });
      }
    }
  };

  const addSurface = ({ owner, order, top, entries }: Plan): Surface | null => {
    const { rect } = owner;
    let surface: Surface | null = null;
    guard(() => {
      const buffer = createBuffer(rect.cols, rect.rows);
      const around = owner === top ? undefined : surfaces.get(top)?.followed;
      const { dx = 0, dy = 0, visible, opacity, offsetX, offsetY } = around ?? {};
      const layer = layers.add(buffer, { x: rect.x + dx, y: rect.y + dy, order, visible, opacity, offsetX, offsetY });
      const followed = followOf({ layer, x: rect.x, y: rect.y });
      surface = {
        owner, layer, buffer, rect, x: rect.x, y: rect.y, order, top, followed, entries, effects: [], uses: NO_EFFECTS,
        repaint: true,
      };
      surfaces.set(owner, surface);
    });
    return surface;
  };

  const updateSurface = (surface: Surface, { owner, order, top, entries }: Plan): void => {
    const { layer, buffer } = surface;
    const { rect } = owner;
    if (buffer.cols !== rect.cols || buffer.rows !== rect.rows) {
      surface.repaint = true;
      if (!guard(() => buffer.resize(rect.cols, rect.rows))) return dropSurface(surface);
    }
    if (surface.x !== rect.x || surface.y !== rect.y) {
      surface.x = rect.x;
      surface.y = rect.y;
      const { dx, dy } = (owner !== top && surfaces.get(top)?.followed) || { dx: 0, dy: 0 };
      guard(() => layer.set({ x: rect.x + dx, y: rect.y + dy }));
      // `set` reports nothing when an animation had already moved the layer there.
      guard(followTops);
    }
    if (surface.order !== order) {
      surface.order = order;
      guard(() => layer.set({ order }));
    }
    if (!sameEntries(surface.entries, entries)) surface.repaint = true;
    surface.top = top;
    surface.entries = entries;
    surface.rect = rect;
  };

  const updateEffects = (surface: Surface): void => {
    const uses = surface.owner.props.effects ?? NO_EFFECTS;
    if (uses === surface.uses) return;
    surface.uses = uses;
    guard(() => {
      surface.effects = syncEffects(surface.effects, uses, (def, params) =>
        renderer.addEffect(def, { layer: surface.layer }, params),
      );
    });
  };

  const sortFrontToBack = (plans: ReadonlyMap<NodeImpl, Plan>): void => {
    const floating = [...plans.keys()].filter((node) => node.floating && !node.floatingPart);
    const kept = tops.filter((top) => top === root || floating.includes(top));
    tops = [...kept, ...floating.filter((node) => !kept.includes(node))];

    const byTop = new Map<NodeImpl, Plan[]>();
    const parts = new Map<NodeImpl, NodeImpl[]>();
    for (const { owner } of plans.values()) {
      byTop.set(owner, []);
      parts.set(owner, []);
    }
    for (const plan of plans.values()) {
      byTop.get(plan.top)!.push(plan);
      if (plan.outer && plan.owner.floatingPart) parts.get(plan.outer)!.push(plan.owner);
    }
    /** The layers that move to the front with a node: parts behind it, its own, then its other floating parts. */
    const sequence = (top: NodeImpl): Plan[] => {
      const inside = parts.get(top)!;
      return [
        ...inside.filter((part) => part.isBehind).flatMap(sequence),
        ...byTop.get(top)!.sort((a, b) => a.order - b.order),
        ...inside.filter((part) => !part.isBehind).flatMap(sequence),
      ];
    };
    // Both sorts are stable. The second one only follows what the stack does by itself.
    const wanted = tops
      .flatMap(sequence)
      .sort((a, b) => a.order - b.order)
      .flatMap(({ owner }) => surfaces.get(owner)?.layer ?? []);
    const ours = new Set(wanted);
    const current = layers.layers.filter((layer) => ours.has(layer));
    // Raise as few as possible: each one also passes the host's own layers of that order.
    for (const order of new Set(wanted.map((layer) => layer.order))) {
      const sorted = wanted.filter((layer) => layer.order === order);
      const now = current.filter((layer) => layer.order === order);
      const first = sorted.findIndex((layer, i) => layer !== now[i]);
      if (first >= 0) for (const layer of sorted.slice(first)) guard(() => layers.raise(layer));
    }
  };

  /** Returns the layers it added. */
  const syncLayers = (): Surface[] => {
    const plans = planLayers();
    const added: Surface[] = [];
    for (const surface of [...surfaces.values()]) if (!plans.has(surface.owner)) dropSurface(surface);
    for (const plan of plans.values()) {
      const surface = surfaces.get(plan.owner);
      if (surface) updateSurface(surface, plan);
      else {
        const made = addSurface(plan);
        if (made) added.push(made);
      }
    }
    for (const surface of surfaces.values()) updateEffects(surface);
    sortFrontToBack(plans);

    for (const node of members.keys()) node.layer = null;
    for (const { layer, entries } of surfaces.values()) for (const { node } of entries) node.layer = layer;
    return added;
  };

  // --- Painting ---

  const paintSurface = (surface: Surface): void => {
    const { buffer, rect: own, entries } = surface;
    surface.repaint = false;
    // Before any `paint`, so that a change made during one is kept for the next pass.
    for (const { node } of entries) node.dirty = false;
    guard(() => buffer.clear());
    for (const [i, { node, rect, clip, passThrough }] of entries.entries()) {
      if (destroyed) return;
      if (!node.def.paint || clip.cols === 0 || clip.rows === 0) continue;
      const area = ownedPainter(buffer, i + 1, passThrough)
        .region(clip.x - own.x, clip.y - own.y, clip.cols, clip.rows)
        .region(rect.x - clip.x, rect.y - clip.y, rect.cols, rect.rows);
      guard(() => node.def.paint!(node.view, area));
    }
  };

  // --- The pass ---

  const update = (): void => {
    for (const listener of [...before]) guard(listener);
    if (destroyed || (!layoutDirty && !paintDirty)) return;

    let added: Surface[] = [];
    if (layoutDirty) {
      // Again when a hook changed something, so that it is all part of this pass.
      for (let round = 0; layoutDirty && round < MAX_ROUNDS; round++) {
        layoutDirty = false;
        syncTree();
        if (destroyed) return;
      }
      for (const node of members.keys()) node.beginLayout();
      const { cols, rows } = renderer.grid;
      guard(() => layoutTree(root, cols, rows));
      if (destroyed) return;
      added = syncLayers();
      if (destroyed) return;
    }

    paintDirty = false;
    const repaintAll = themeChanged;
    themeChanged = false;
    for (const surface of [...surfaces.values()]) {
      if (repaintAll || surface.repaint || surface.entries.some(({ node }) => node.dirty)) paintSurface(surface);
      if (destroyed) return;
    }
    for (const { owner, layer } of added) {
      guard(() => owner.def.layerAdded?.(owner.view, layer));
      if (destroyed) return;
    }
    for (const listener of [...after]) {
      guard(listener);
      if (destroyed) return;
    }
  };

  function pass(): void {
    if (destroyed || running) return;
    running = true;
    try {
      update();
    } finally {
      running = false;
    }
    if (layoutDirty || paintDirty) request();
    throwFailure();
  }

  const flush = (): void => {
    if (destroyed || running) return;
    scheduler.cancel(pass);
    pass();
  };

  const ui: Ui = {
    root,
    get grid() {
      return renderer.grid;
    },
    layers,
    animator,
    get theme() {
      return theme;
    },
    input: null,
    setTheme(next) {
      if (destroyed || next === theme) return;
      // Each node sees by itself that its style was made for another theme.
      theme = next;
      themeChanged = true;
      host.layoutChanged();
    },
    nodeAt(layer, x, y) {
      const surface = [...surfaces.values()].find((candidate) => candidate.layer === layer);
      if (!surface) return null;
      const col = Math.floor(x) + surface.rect.x;
      const row = Math.floor(y) + surface.rect.y;
      for (let i = surface.entries.length - 1; i >= 0; i--) {
        const { node, clip, passThrough } = surface.entries[i];
        if (passThrough || !contains(clip, col, row)) continue;
        if (node.def.covers !== false) return node;
        // Only what it drew itself: its children have been asked, and the rest is other controls'.
        if (surface.buffer.isSolid(x, y) && ownerAt(surface.buffer, x, y) === i + 1) return node;
      }
      return null;
    },
    focusables(within = root) {
      const found: UiNode[] = [];
      const visit = (node: NodeImpl): void => {
        if (!node.shown || node.host !== host || node.def.inert?.(node.view)) return;
        if (!node.disabled && node.def.focusable?.(node.view)) found.push(node);
        node.children.forEach(visit);
      };
      visit(within as NodeImpl);
      return found;
    },
    raise(node) {
      let top: NodeImpl | null = node as NodeImpl;
      // A part comes along with the control that made it.
      while (top && (!top.floating || top.floatingPart)) top = top.parent;
      if (!top || !tops.includes(top)) return;
      const raised = top;
      const inside = (other: NodeImpl | null): boolean => other !== null && (other === raised || inside(other.parent));
      // Floating controls inside it come along, or it would cover them.
      const next = [...tops.filter((other) => !inside(other)), ...tops.filter(inside)];
      if (next.every((other, i) => other === tops[i])) return;
      tops = next;
      host.layoutChanged();
    },
    beforeUpdate: (listener) => subscribe(before, listener),
    afterUpdate: (listener) => subscribe(after, listener),
    requestUpdate: () => host.layoutChanged(),
    flush,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scheduler.cancel(pass);
      stopWatching();
      stopFollowing();
      before.clear();
      after.clear();
      for (const node of [...members.keys()]) leave(node);
      for (const surface of [...surfaces.values()]) dropSurface(surface);
      tops = [root];
      // Within a pass, its end throws.
      if (!running) throwFailure();
    },
  };

  const host: NodeHost = {
    ui,
    layoutChanged() {
      if (makingParts) return;
      layoutDirty = true;
      request();
    },
    paintChanged() {
      paintDirty = true;
      request();
    },
    failed,
  };

  const stopWatching = renderer.onGridChange(() => {
    // The listener's argument can be out of date when the scale changes during a resize; the pass reads the renderer's.
    layoutDirty = true;
    try {
      flush();
    } catch (error) {
      // Thrown by the next frame instead: here it would break the resize for the renderer's other listeners.
      failed(error);
      request();
    }
  });
  const stopFollowing = layers.subscribe((change) => {
    if (change === 'layers') followTops();
  });
  request();
  return ui;
}

function subscribe(listeners: Set<() => void>, listener: () => void): () => void {
  // A wrapper, so that subscribing the same function twice gives two independent subscriptions.
  const entry = (): void => listener();
  listeners.add(entry);
  return () => {
    listeners.delete(entry);
  };
}
