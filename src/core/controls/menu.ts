import type { BorderStyle } from '../buffer/box';
import { visibleColor, type Color } from '../buffer/color';
import type { UiKeyEvent } from '../input/events';
import { LAYER_ORDER, defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { keepParts, keptPart, part, type PartSpec } from '../ui/parts';
import { anchorRect, placePopup, type PopupAlign, type PopupAnchor, type PopupSide } from '../ui/popup';
import { list, listOffset, listSelected, type ListItem } from './list';

export interface MenuProps {
  open: boolean;
  /** An item with `items` opens a submenu. Ids should be unique in the whole menu. */
  items: readonly ListItem[];
  /** What it opens next to. Without one it is placed by `at`, `x` and `y`, or centred. */
  anchor?: PopupAnchor;
  /** Default `'below'`. */
  side?: PopupSide;
  /** Default `'start'`. */
  align?: PopupAlign;
  /** An item without `items` was chosen, at any level. */
  onSelect?(id: string, item: ListItem): void;
  /** The menu doesn't close itself: set `open` to false. */
  onClose?(): void;
}
export interface MenuState {
  /** How often it was opened. Each time starts with a new list. */
  opens: number;
  /** The item whose submenu is open. */
  openId: string | null;
  /** Counts the submenus opened. */
  serial: number;
  /** The open submenu takes the focus when it appears. */
  auto: boolean;
}
export interface MenuStyle {
  frame: BorderStyle;
  border: Color;
  background: Color;
}

interface SubmenuProps {
  items: readonly ListItem[];
  /** The level that opened it, and which of its items did. */
  parent: UiNode;
  index: number;
  auto: boolean;
  onBack(): void;
  onSelect(id: string, item: ListItem): void;
}

/** The menu itself or one of its submenus. */
type LevelProps = Pick<MenuProps, 'items' | 'onSelect' | 'onClose'> & { open?: boolean; onBack?(): void };
type LevelView = ControlView<LevelProps, MenuState, MenuStyle>;

const listKey = ({ opens }: MenuState): string => `list:${opens}`;
const submenuKey = ({ serial }: MenuState): string => `sub:${serial}`;
const listOf = (level: UiNode): UiNode | null => keptPart(level, listKey(level.view.state as MenuState));
const opensSubmenu = (item: ListItem | null): boolean => item !== null && !item.disabled && (item.items?.length ?? 0) > 0;

/** Which item has its submenu open, or -1. */
function openIndex({ props, state }: LevelView): number {
  return state.openId === null ? -1 : props.items.findIndex((item) => item.id === state.openId && opensSubmenu(item));
}

function focusList(c: LevelView, level: UiNode | null): void {
  const node = level && listOf(level);
  if (node) c.ui?.input?.focus(node);
}

function openSubmenu(c: LevelView, id: string, auto: boolean): void {
  const { openId, serial } = c.state;
  if (openId !== id) c.setState({ openId: id, serial: serial + 1, auto });
  else if (auto) {
    // Until it has been drawn it can't have the focus, and takes it by itself then.
    c.setState({ auto });
    focusList(c, keptPart(c.node, submenuKey(c.state)));
  }
}

/** Returns whether one was open. */
function closeSubmenu(c: LevelView): boolean {
  const wasOpen = openIndex(c) >= 0;
  c.setState({ openId: null });
  return wasOpen;
}

/** Forget a submenu whose item is gone or can't open one any more, so that it doesn't come back by itself. */
function levelChanged(c: LevelView): void {
  if (c.state.openId !== null && openIndex(c) < 0) c.setState({ openId: null });
}

function choose(c: LevelView, id: string, item: ListItem): void {
  if (item.items) {
    if (opensSubmenu(item)) openSubmenu(c, id, true);
    return;
  }
  selectIn(c, id, item);
}

/** Pass a choice on to the menu itself, which tells the host, once: another key can come before the closed menu is gone. */
function selectIn(c: LevelView, id: string, item: ListItem): void {
  if (c.props.open === false) return;
  try {
    c.props.onSelect?.(id, item);
  } finally {
    c.props.onClose?.();
  }
}

function levelParts(c: LevelView): readonly UiNode[] {
  const { items } = c.props;
  const { auto } = c.state;
  const itemOf = (id: string): ListItem | null => c.props.items.find((item) => item.id === id) ?? null;
  const specs: PartSpec[] = [
    part(listKey(c.state), list, {
      items,
      hoverSelects: true,
      activateOnClick: true,
      onHover(id) {
        if (opensSubmenu(itemOf(id))) openSubmenu(c, id, false);
        else closeSubmenu(c);
      },
      onChange(id) {
        if (id !== c.state.openId) closeSubmenu(c);
      },
      onActivate: (id, item) => choose(c, id, item),
      onScroll: () => void closeSubmenu(c),
    }),
  ];
  const index = openIndex(c);
  if (index >= 0) {
    specs.push(
      part(submenuKey(c.state), submenu, {
        items: items[index].items!,
        parent: c.node,
        index,
        auto,
        style: c.style,
        onBack() {
          closeSubmenu(c);
          focusList(c, c.node);
        },
        onSelect: (id, item) => selectIn(c, id, item),
      }),
    );
  }
  return keepParts(c.node, specs);
}

function levelKey(c: LevelView, event: UiKeyEvent): boolean {
  if (event.ctrl || event.alt || event.meta) return false;
  switch (event.key) {
    case 'ArrowRight': {
      const node = listOf(c.node);
      const item = node && listSelected(node);
      if (item && opensSubmenu(item)) openSubmenu(c, item.id, true);
      return true;
    }
    case 'ArrowLeft':
    case 'Escape':
      // Held down, it goes back one level only.
      if (event.repeat) return true;
      if (closeSubmenu(c)) {
        focusList(c, c.node);
        return true;
      }
      if (c.props.onBack) {
        c.props.onBack();
        return true;
      }
      // The input dismisses the menu on Escape.
      return event.key === 'ArrowLeft';
    case 'ArrowUp':
    case 'ArrowDown':
    case 'Tab':
      // At the end of a list the focus must not go on to another level.
      return true;
    default:
      return false;
  }
}

/** What the menu and its submenus have in common. */
const level: ControlDef<LevelProps, MenuState, MenuStyle> = {
  name: 'menu',
  layer: LAYER_ORDER.popup,
  init: () => ({ opens: 0, openId: null, serial: 0, auto: false }),
  style: ({ frames, colors }) => ({ frame: frames.window, border: colors.border, background: colors.surface }),
  content: () => ({ direction: 'column', align: 'stretch', insets: { top: 1, right: 1, bottom: 1, left: 1 } }),
  parts: levelParts,
  changed: levelChanged,
  paint(c, painter) {
    const { frame, border, background } = c.style;
    painter.box(0, 0, c.cols, c.rows, { border: frame, fg: border, bg: visibleColor(background), fill: ' ' });
  },
  onKey: levelKey,
};

const submenu: ControlDef<SubmenuProps, MenuState, MenuStyle> = defineControl<SubmenuProps, MenuState, MenuStyle>({
  ...level,
  placeFloat(c, size, screen) {
    const { parent, index } = c.props;
    const from = listOf(parent);
    if (!from) return null;
    const { x, cols } = parent.rect;
    const anchor = { x, y: from.rect.y + index - listOffset(from), cols, rows: 1 };
    // One up, so that its first item is level with the item that opened it.
    return placePopup(anchor, size, screen, { side: 'right', shift: -1 });
  },
  layerAdded(c) {
    if (c.props.auto) focusList(c, c.node);
  },
});

/** A popup list with submenus. */
export const menu: ControlDef<MenuProps, MenuState, MenuStyle> = defineControl<MenuProps, MenuState, MenuStyle>({
  ...level,
  visible: (c) => c.props.open,
  inert: (c) => !c.props.open,
  changed(c, previous) {
    if (c.props.open && !previous.open) c.setState({ opens: c.state.opens + 1, openId: null });
    else levelChanged(c);
  },
  placeFloat(c, size, screen) {
    const { anchor, side, align } = c.props;
    const rect = anchor && anchorRect(anchor);
    return rect ? placePopup(rect, size, screen, { side, align }) : null;
  },
  modal: (c) => (c.props.open ? { dismissOnOutside: true, onDismiss: () => c.props.onClose?.() } : null),
});
