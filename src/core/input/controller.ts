import type { LayerStack } from '../buffer/layers';
import type { CellRect } from '../effects/attachments';
import { setInteraction, type Interaction, type UiNode } from '../ui/node';
import type { Ui } from '../ui/ui';
import type { ModalOptions, Modifiers, PointerKind, UiKeyEvent, UiPointerEvent } from './events';
import type { DomField, FieldOptions } from './field';
import { nearest, readingOrder, type Direction } from './focusOrder';
import { hitUi, isInFlow, isWithin, nodeArea, nodeOrigin } from './hit';
import type { Side } from './router';
import { matchesShortcut, parseShortcut, type Shortcut } from './shortcuts';

/** What controls and hosts can use. */
export interface UiInput {
  /** The deepest control under the mouse. */
  readonly hovered: UiNode | null;
  readonly focused: UiNode | null;
  /** The control that has taken over the screen, such as an open dialog. */
  readonly modal: UiNode | null;
  /** Something is focused or a modal is open. */
  readonly hasKeyboard: boolean;
  /** Give a control the keyboard, or with null give it back to the game. False, changing nothing, when that can't be. */
  focus(node: UiNode | null): boolean;
  /** Whether the focus moved. Also works while the game has the keyboard. */
  moveFocus(to: Direction | 'next' | 'previous'): boolean;
  /** Have what is around the focused control scroll to a part of it, given in its own cells. For one with a cursor. */
  reveal(node: UiNode, area: CellRect): void;
  /**
   * Have the browser type into a hidden field for the focused control, called from its `onFocus`. It is closed when the
   * control loses the focus. Null when the control isn't focused or there is no page.
   */
  openField(node: UiNode, options: FieldOptions): DomField | null;
  /**
   * Run something on a key that no control uses. `run` returns false to leave the key to others. Returns a function that
   * takes the shortcut away.
   */
  shortcut(
    keys: string,
    run: (event: UiKeyEvent) => boolean | void,
    options?: { whileModal?: boolean },
  ): () => void;
  /** Called when one of the four values above changed. */
  subscribe(listener: () => void): () => void;
}

export interface PointerInput extends Modifiers {
  type: 'move' | 'down' | 'up' | 'cancel';
  id: number;
  kind: PointerKind;
  button: number;
  col: number;
  row: number;
  /** In ms. */
  time: number;
}

/** Everything after the DOM: it takes plain events and calls the controls' handlers. */
export interface Controller extends UiInput {
  over(col: number, row: number): Side;
  pointer(event: PointerInput): void;
  outsidePress(): void;
  /** It left the UI: end hover. */
  pointerGone(): void;
  /** Hit test the last position again, or this one, without a 'move'. */
  rehit(at?: { col: number; row: number; kind: PointerKind }): void;
  wheel(event: Modifiers & { col: number; row: number; cols: number; rows: number }): void;
  key(event: UiKeyEvent): 'used' | 'blocked' | 'pass';
  /** After each UI pass. */
  sync(): void;
  destroy(): void;
}

export interface ControllerOptions {
  ui: Ui;
  layers: LayerStack;
  /** The UI got the keyboard, or a modal has now blocked the keys that its focused control left to others. */
  onKeyboardTaken?: () => void;
  /** Make a hidden field that has the browser's focus. */
  createField?: (options: FieldOptions) => DomField | null;
}

type Position = Modifiers & { col: number; row: number; kind: PointerKind };

interface Press {
  readonly holder: UiNode;
  readonly id: number;
  readonly button: number;
  readonly clicks: number;
  col: number;
  row: number;
}

const NO_MODIFIERS: Modifiers = { shift: false, ctrl: false, alt: false, meta: false };
/** The longest time between two presses of a double click, in ms. */
const DOUBLE_CLICK = 400;
const ARROWS: ReadonlyMap<string, Direction> = new Map<string, Direction>([
  ['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right'],
]);

export function createController({ ui, layers, onKeyboardTaken, createField }: ControllerOptions): Controller {
  /** Deepest first. */
  let hoverChain: readonly UiNode[] = [];
  /** Where the pointer last was, and whether it still is there. */
  let position: Position = { ...NO_MODIFIERS, col: -1, row: -1, kind: 'mouse' };
  let present = false;
  let press: Press | null = null;
  let lastClick: (Omit<Press, 'id'> & { time: number }) | null = null;
  let focused: UiNode | null = null;
  /** Back to front. `restore` is what gets the focus when it closes. */
  let modals: { node: UiNode; restore: UiNode | null }[] = [];
  let shortcuts: readonly { shortcut: Shortcut; run: (event: UiKeyEvent) => boolean | void; whileModal: boolean }[] = [];
  const listeners = new Set<() => void>();
  /** A focused node that containers around `inner` still have to scroll to. */
  let toReveal: { node: UiNode; inner: UiNode; part: CellRect | null } | null = null;
  /** The last control that asked for a part of itself. */
  let asked: UiNode | null = null;
  /** The hidden field of the focused control. */
  let open: { readonly node: UiNode; readonly field: DomField } | null = null;
  let destroyed = false;

  const topModal = (): UiNode | null => modals.at(-1)?.node ?? null;
  const hasKeyboard = (): boolean => focused !== null || modals.length > 0;

  // --- Calling code that isn't ours ---

  let depth = 0;
  let failure: { error: unknown } | null = null;
  const read = () => ({ hovered: hoverChain[0] ?? null, focused, modal: topModal(), keyboard: hasKeyboard() });
  let reported = read();

  /** An error is kept until the end of the public call, so that it never leaves things half done. */
  const guard = <T>(fallback: T, run: () => T): T => {
    try {
      return run();
    } catch (error) {
      failure ??= { error };
      return fallback;
    }
  };
  const report = (): void => {
    const before = reported;
    const now = read();
    reported = now;
    if ((now.keyboard && !before.keyboard) || (now.modal && !before.modal)) guard(undefined, () => onKeyboardTaken?.());
    const same =
      now.hovered === before.hovered && now.focused === before.focused &&
      now.modal === before.modal && now.keyboard === before.keyboard;
    if (!same) for (const listener of [...listeners]) guard(undefined, listener);
  };
  /** Every public call that can change something runs in this. */
  const change = <T>(fallback: T, run: () => T): T => {
    if (destroyed) return fallback;
    depth++;
    const result = guard(fallback, run);
    depth--;
    if (depth > 0) return result;
    if (!destroyed) report();
    const found = failure;
    failure = null;
    if (found) throw found.error;
    return result;
  };

  // --- Nodes ---

  const isOurs = (node: UiNode): boolean => node.view.ui === ui;
  /** A node that left the tree has forgotten its interaction by itself. */
  const mark = (node: UiNode, interaction: Partial<Interaction>): void => {
    if (isOurs(node)) setInteraction(node, interaction);
  };
  const isReachable = (node: UiNode): boolean => {
    const modal = topModal();
    return !modal || isWithin(node, modal);
  };
  /** Whether it can still take part in what the pointer does. */
  const isLive = (node: UiNode): boolean => isOurs(node) && node.shown && !node.disabled && isReachable(node);
  /** The node and those around it, up to the open modal; nothing when it is outside that. */
  const chainOf = (node: UiNode | null): UiNode[] => {
    if (!node || !isReachable(node)) return [];
    const chain: UiNode[] = [];
    const modal = topModal();
    for (let current: UiNode | null = node; current; current = current.parent) {
      chain.push(current);
      if (current === modal) break;
    }
    return chain;
  };
  const enabledChain = (node: UiNode | null): UiNode[] => chainOf(node).filter((member) => !member.disabled);
  const hitAt = (col: number, row: number): UiNode | null => {
    const node = hitUi(layers, ui, col, row)?.node ?? null;
    return node && isReachable(node) ? node : null;
  };
  /** What can be focused now. */
  const scope = (): UiNode => topModal() ?? ui.root;
  const canFocus = (node: UiNode): boolean => guard<readonly UiNode[]>([], () => ui.focusables(scope())).includes(node);
  const inOrder = (): UiNode[] => guard<UiNode[]>([], () => readingOrder(ui, scope()));

  const localTo = (node: UiNode, { col, row }: { col: number; row: number }): { x: number; y: number } => {
    const origin = nodeOrigin(node);
    return { x: col - origin.x, y: row - origin.y };
  };
  const send = (
    node: UiNode,
    type: UiPointerEvent['type'],
    at: Position,
    target: UiNode,
    button = -1,
    clicks = 0,
  ): boolean => {
    const { col, row, kind, shift, ctrl, alt, meta } = at;
    const event = { type, ...localTo(node, at), col, row, button, clicks, kind, target, shift, ctrl, alt, meta };
    return guard<boolean | void>(false, () => node.def.onPointer?.(node.view, event)) === true;
  };

  // --- Hover ---

  const setHover = (next: readonly UiNode[]): void => {
    const old = hoverChain;
    if (next.length === old.length && next.every((node, i) => node === old[i])) return;
    hoverChain = next;
    const left = old.filter((node) => !next.includes(node));
    const entered = next.filter((node) => !old.includes(node)).reverse();
    for (const node of left) mark(node, { hovered: false });
    for (const node of entered) mark(node, { hovered: true });
    const at = position;
    for (const node of left) send(node, 'leave', at, old[0]);
    for (const node of entered) send(node, 'enter', at, next[0]);
  };
  /** During a press nothing outside the pressed control, so that it can show whether letting go would count. */
  const hoverOver = (hit: UiNode | null): void => {
    if (position.kind === 'touch') return;
    setHover(press && !isWithin(hit, press.holder) ? [] : enabledChain(hit));
  };

  // --- Focus ---

  /**
   * Let the next container that can scroll bring the focused node into view. The one around it waits for the next pass: until
   * then the node is not where it is going to be.
   */
  const revealNext = (): void => {
    if (!toReveal) return;
    const { node, part } = toReveal;
    let { inner } = toReveal;
    toReveal = null;
    if (focused !== node || destroyed) return;
    let done = false;
    // Not beyond a floating control: scrolling what is around that doesn't move it.
    for (; inner.parent && inner.def.layer === undefined; inner = inner.parent) {
      const around = inner.parent;
      const { def, view } = around;
      if (!def.onReveal) continue;
      if (done) {
        toReveal = { node, inner, part };
        ui.requestUpdate();
        return;
      }
      done = true;
      const whole = nodeArea(node);
      const [col, row] = [whole.x + (part?.x ?? 0), whole.y + (part?.y ?? 0)];
      const { cols, rows } = part ?? whole;
      const area = { ...localTo(around, { col, row }), cols, rows };
      guard(undefined, () => def.onReveal!(view, area));
      if (focused !== node) return;
    }
  };

  const reveal = (node: UiNode, part: CellRect): void => {
    asked = node;
    toReveal = { node, inner: node, part };
    revealNext();
  };

  const closeField = (): void => {
    const found = open;
    open = null;
    if (found) guard(undefined, () => found.field.close());
  };

  const setFocus = (node: UiNode | null, byPress = false): void => {
    if (node === focused) return;
    const old = focused;
    focused = null;
    if (old) {
      const before = open;
      mark(old, { focused: false });
      guard(undefined, () => old.def.onBlur?.(old.view));
      // Not one that a focus moved by `onBlur` has just opened.
      if (open === before) closeField();
    }
    // `onBlur` may have moved the focus itself.
    if (!node || focused !== null || destroyed) return;
    focused = node;
    mark(node, { focused: true });
    asked = null;
    guard(undefined, () => node.def.onFocus?.(node.view, byPress));
    // Not under a press, or its click would land on something else. And `onFocus` may have asked for a part itself.
    if (byPress || focused !== node || asked === node) return;
    toReveal = { node, inner: node, part: null };
    revealNext();
  };
  const focus = (node: UiNode | null): boolean => {
    if (node === null) {
      if (topModal()) return false;
      setFocus(null);
      return focused === null;
    }
    if (!canFocus(node)) return false;
    setFocus(node);
    return focused === node;
  };
  /** The first control of the open modal, or nothing. */
  const focusFirst = (): void => setFocus(topModal() ? (inOrder()[0] ?? null) : null);

  const moveFocus = (to: Direction | 'next' | 'previous'): boolean => {
    const order = inOrder();
    if (order.length === 0) return false;
    const from = focused;
    const index = from ? order.indexOf(from) : -1;
    let next: UiNode | undefined;
    if (!from || index < 0) next = to === 'previous' ? order.at(-1) : order[0];
    else if (to === 'next') next = order[(index + 1) % order.length];
    else if (to === 'previous') next = order.at(index - 1);
    else {
      const others = order.filter((node) => node !== from);
      next = others[nearest(nodeArea(from), others.map(nodeArea), to)];
    }
    if (!next || next === from) return false;
    setFocus(next);
    return focused === next;
  };

  // --- Modals ---

  const modalOptions = (node: UiNode): ModalOptions | null =>
    guard<ModalOptions | null>(null, () => node.def.modal?.(node.view) ?? null);
  const dismiss = (options: ModalOptions | null, reason: 'outside' | 'escape'): void =>
    guard(undefined, () => options?.onDismiss?.(reason));

  /** Back to front. */
  const openModals = (): UiNode[] => {
    const found: UiNode[] = [];
    const visit = (node: UiNode): void => {
      // What is inside a closing control can't hold on to the keyboard.
      if (!node.shown || guard<boolean | void>(false, () => node.def.inert?.(node.view))) return;
      if (node.layer && node.def.modal && modalOptions(node)) found.push(node);
      node.children.forEach(visit);
    };
    visit(ui.root);
    if (found.length < 2) return found;
    const place = new Map(layers.layers.map((layer, i) => [layer, i]));
    return found.sort((a, b) => place.get(a.layer!)! - place.get(b.layer!)!);
  };

  const syncModals = (): void => {
    const open = openModals();
    for (const entry of [...modals]) {
      if (open.includes(entry.node)) continue;
      const above = modals[modals.indexOf(entry) + 1];
      modals = modals.filter((other) => other !== entry);
      if (above) above.restore = entry.restore;
      else if (!entry.restore || !focus(entry.restore)) focusFirst();
    }
    for (const node of open) {
      if (modals.some((entry) => entry.node === node)) continue;
      const below = open.slice(0, open.indexOf(node));
      const above = modals.find((entry) => !below.includes(entry.node));
      if (above) {
        // It opened behind another one, so it is the next to get the focus.
        const index = modals.indexOf(above);
        modals = [...modals.slice(0, index), { node, restore: above.restore }, ...modals.slice(index)];
        above.restore = null;
        continue;
      }
      modals = [...modals, { node, restore: focused }];
      const initial = modalOptions(node)?.initialFocus;
      if (!initial || !focus(initial)) focusFirst();
    }
    // One may have been raised over another.
    modals = open.flatMap((node) => modals.find((entry) => entry.node === node) ?? []);
  };

  // --- Pointer ---

  const cancelPress = (at: Position): void => {
    if (!press) return;
    const { holder, button } = press;
    press = null;
    lastClick = null;
    mark(holder, { pressed: false });
    send(holder, 'cancel', at, holder, button);
  };

  const pointerDown = (event: PointerInput): void => {
    const target = hitAt(event.col, event.row);
    const modal = topModal();
    if (modal && !target) {
      const { x, y } = localTo(modal, event);
      const inside = x >= 0 && x < modal.rect.cols && y >= 0 && y < modal.rect.rows;
      if (inside) return;
      const options = modalOptions(modal);
      if (options?.dismissOnOutside) dismiss(options, 'outside');
      return;
    }
    if (!target) return;
    // Also for a disabled control: the press is on the window around it.
    ui.raise(target);
    if (target.disabled) return;
    const focusable = guard<readonly UiNode[]>([], () => ui.focusables(scope()));
    // Not what is around a window: a press on its frame leaves the focus alone.
    const taker = chainOf(target).find((node) => isInFlow(target, node) && focusable.includes(node));
    if (taker && (hasKeyboard() || taker.def.focusOnPress)) setFocus(taker, true);

    const { id, button, col, row, time } = event;
    for (const node of enabledChain(target)) {
      const again =
        lastClick?.holder === node && lastClick.button === button && lastClick.col === col && lastClick.row === row &&
        time - lastClick.time <= DOUBLE_CLICK;
      const clicks = again ? lastClick!.clicks + 1 : 1;
      if (!send(node, 'down', event, target, button, clicks)) continue;
      if (destroyed || !isLive(node)) return;
      press = { holder: node, id, button, clicks, col, row };
      lastClick = { holder: node, button, clicks, col, row, time };
      mark(node, { pressed: true });
      hoverOver(hitAt(col, row));
      return;
    }
  };

  const pointerMove = (event: PointerInput, moved: boolean): void => {
    const hit = hitAt(event.col, event.row);
    hoverOver(hit);
    if (press) {
      if (press.col === event.col && press.row === event.row) return;
      press.col = event.col;
      press.row = event.row;
      send(press.holder, 'move', event, hit ?? press.holder, press.button);
      return;
    }
    if (!moved || !hit || event.kind === 'touch') return;
    for (const node of enabledChain(hit)) if (send(node, 'move', event, hit)) return;
  };

  const pointerUp = (event: PointerInput): void => {
    const hit = hitAt(event.col, event.row);
    if (press) {
      const { holder, button, clicks } = press;
      press = null;
      mark(holder, { pressed: false });
      send(holder, 'up', event, hit ?? holder, button, clicks);
      if (hit && isWithin(hit, holder)) send(holder, 'click', event, hit, button, clicks);
      if (destroyed) return;
    }
    hoverOver(hitAt(event.col, event.row));
  };

  const pointer = (event: PointerInput): void => {
    if (press && press.id !== event.id) return;
    const moved = !present || position.col !== event.col || position.row !== event.row;
    position = event;
    present = event.kind !== 'touch';
    if (event.type === 'move') pointerMove(event, moved);
    else if (event.type === 'up') pointerUp(event);
    else {
      // Also before a new press, in case the last one never ended.
      cancelPress(event);
      if (event.type === 'down') pointerDown(event);
      else hoverOver(hitAt(event.col, event.row));
    }
  };

  // --- Keys ---

  /** `'native'`: the UI's, but the browser does with it what it always does. */
  const useKey = (event: UiKeyEvent): boolean | 'native' => {
    for (const node of enabledChain(focused ?? topModal())) {
      const used = guard<boolean | 'native' | void>(false, () => node.def.onKey?.(node.view, event));
      if (used === 'native') {
        // Something on the page may have taken the browser's focus; the key would be lost there.
        guard(undefined, () => open?.field.focus());
        return used;
      }
      if (used === true) return true;
    }
    if (hasKeyboard() && !event.ctrl && !event.alt && !event.meta) {
      if (event.key === 'Tab') {
        moveFocus(event.shift ? 'previous' : 'next');
        return true;
      }
      const direction = ARROWS.get(event.key);
      if (direction && !event.shift) {
        // Used at the edge too, or the player would start walking there.
        moveFocus(direction);
        return true;
      }
      if (event.key === 'Escape' && !event.repeat) {
        const modal = topModal();
        if (!modal) setFocus(null);
        else {
          const options = modalOptions(modal);
          if (options?.dismissOnEscape !== false) dismiss(options, 'escape');
        }
        return true;
      }
    }
    if (event.repeat) return false;
    for (const { shortcut, run, whileModal } of shortcuts) {
      if ((topModal() && !whileModal) || !matchesShortcut(shortcut, event)) continue;
      if (guard<boolean | void>(undefined, () => run(event)) !== false) return true;
    }
    return false;
  };

  const controller: Controller = {
    get hovered() {
      return hoverChain[0] ?? null;
    },
    get focused() {
      return focused;
    },
    get modal() {
      return topModal();
    },
    get hasKeyboard() {
      return hasKeyboard();
    },
    focus: (node) => change(false, () => focus(node)),
    moveFocus: (to) => change(false, () => moveFocus(to)),
    reveal: (node, area) =>
      change(undefined, () => {
        if (focused === node) reveal(node, area);
      }),
    openField(node, options) {
      if (destroyed || focused !== node || !createField) return null;
      closeField();
      const field = createField(options);
      if (field) open = { node, field };
      return field;
    },
    shortcut(keys, run, { whileModal = false } = {}) {
      const entry = { shortcut: parseShortcut(keys), run, whileModal };
      if (!destroyed) shortcuts = [entry, ...shortcuts];
      return () => {
        shortcuts = shortcuts.filter((other) => other !== entry);
      };
    },
    subscribe(listener) {
      // A wrapper, so that subscribing the same function twice gives two independent subscriptions.
      const entry = (): void => listener();
      if (!destroyed) listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    over: (col, row) => (!destroyed && (topModal() || hitUi(layers, ui, col, row)) ? 'ui' : 'outside'),
    pointer: (event) => change(undefined, () => pointer(event)),
    outsidePress: () => change(undefined, () => void focus(null)),
    pointerGone() {
      present = false;
      if (hoverChain.length > 0) change(undefined, () => setHover([]));
    },
    rehit(at) {
      if (at) {
        position = { ...NO_MODIFIERS, ...at };
        present = at.kind !== 'touch';
      }
      if (present) change(undefined, () => hoverOver(hitAt(position.col, position.row)));
    },
    wheel: (event) =>
      change(undefined, () => {
        const target = hitAt(event.col, event.row);
        for (const node of enabledChain(target)) {
          const local = { ...event, ...localTo(node, event), target: target! };
          if (guard<boolean | void>(false, () => node.def.onWheel?.(node.view, local)) === true) return;
        }
      }),
    key: (event) =>
      change<'used' | 'blocked' | 'pass'>('pass', () => {
        const used = useKey(event);
        if (used === true) return 'used';
        // While text is being typed the page gets no key at all, also not those the field has no use for.
        return used === 'native' || topModal() || open ? 'blocked' : 'pass';
      }),
    sync: () =>
      change(undefined, () => {
        syncModals();
        if (press && !isLive(press.holder)) cancelPress(position);
        setHover(hoverChain.filter(isLive));
        if (focused && !canFocus(focused)) focusFirst();
        revealNext();
      }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      const field = open?.field;
      open = null;
      for (const node of hoverChain) mark(node, { hovered: false });
      if (press) mark(press.holder, { pressed: false });
      if (focused) mark(focused, { focused: false });
      hoverChain = [];
      press = null;
      focused = null;
      modals = [];
      shortcuts = [];
      listeners.clear();
      if (ui.input === controller) ui.input = null;
      field?.close();
    },
  };
  ui.input = controller;
  return controller;
}
