import { visibleColor, type Color } from '../buffer/color';
import type { UiKeyEvent, UiPointerEvent } from '../input/events';
import { nearest, readingOrder } from '../input/focusOrder';
import { isInFlow, nodeArea } from '../input/hit';
import { plainText, type RichText, type TextLine } from '../text/rich';
import { lineCols, paintLine, wrapText } from '../text/wrap';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';

export interface TabsProps {
  /** The id of the selected tab. The host holds it. */
  value?: string;
  /** Or the control does, starting here. Default: the first tab. */
  defaultValue?: string;
  onChange?(id: string): void;
}
export interface TabProps {
  id: string;
  /** In the header. Only its first line. */
  label: RichText;
  /** Empty rows between the children. */
  gap?: number;
  /** Empty cells around the children. */
  padding?: number;
}
export interface TabsState {
  value: string | null;
  /** The header under the pointer. */
  hover: number | null;
}
export interface TabsStyle {
  text: Color;
  selectedText: Color;
  selectedBg: Color;
  focusText: Color;
  focusBg: Color;
  hoverBg: Color;
  disabledText: Color;
  /** Below the headers. */
  line: Color;
}

type TabsView = ControlView<TabsProps, TabsState, TabsStyle>;

const propsOf = (node: UiNode): Readonly<TabProps> => node.view.props as TabProps;
/** The tabs that have a header. */
const tabsIn = (node: UiNode): readonly UiNode[] => node.children.filter((child) => child.def === tab && !child.props.hidden);

/** The id of the tab that a `tabs` control shows, or null when it has none. */
export function selectedTab(node: UiNode): string | null {
  const { props, state } = node.view as TabsView;
  const all = tabsIn(node);
  const wanted = props.value ?? state.value;
  // By its own prop: disabling all the tabs at once must not change the page.
  const usable = all.find((child) => !child.props.disabled);
  const found = all.find((child) => propsOf(child).id === wanted) ?? usable ?? all[0];
  return found ? propsOf(found).id : null;
}

interface Header {
  child: UiNode;
  line: TextLine;
  x: number;
  cols: number;
}
/** Side by side, each with an empty cell on both sides of its label. */
function headersOf(node: UiNode): Header[] {
  let next = 0;
  return tabsIn(node).map((child) => {
    const line = wrapText(propsOf(child).label, Infinity)[0];
    const [x, cols] = [next, lineCols(line) + 2];
    next += cols;
    return { child, line, x, cols };
  });
}

/** The header under the pointer, when it can be selected. */
function headerAt(c: TabsView, { target, x, y }: UiPointerEvent): number | null {
  // Not in something that floats over the headers: its events arrive here too.
  if (target !== c.node || y !== 0) return null;
  const index = headersOf(c.node).findIndex((header) => x >= header.x && x < header.x + header.cols && !header.child.disabled);
  return index < 0 ? null : index;
}

function select(c: TabsView, child: UiNode): void {
  const { id } = propsOf(child);
  if (id === selectedTab(c.node)) return;
  if (c.props.value === undefined) c.setState({ value: id });
  c.props.onChange?.(id);
}

/**
 * Down from the headers into the page, and up from its topmost control to the headers. The input can't do that by itself: it
 * looks for what is beside a control, and the page is inside this one.
 */
function moveInOrOut(c: TabsView, { key }: UiKeyEvent): boolean {
  const input = c.ui?.input;
  const page = tabsIn(c.node).find((child) => child.shown);
  if (!c.ui || !input || !page) return false;
  const { focused } = input;
  if (c.focused) {
    const [first] = key === 'ArrowDown' ? readingOrder(c.ui, page) : [];
    return first !== undefined && input.focus(first);
  }
  if (key !== 'ArrowUp' || !focused || !isInFlow(focused, c.node)) return false;
  const others = c.ui.focusables(page).filter((node) => node !== focused);
  return nearest(nodeArea(focused), others.map(nodeArea), 'up') < 0 && input.focus(c.node);
}

/** Pages with a row of headers, one page shown at a time. Its children are `tab` nodes. */
export const tabs: ControlDef<TabsProps, TabsState, TabsStyle> = defineControl<TabsProps, TabsState, TabsStyle>({
  name: 'tabs',
  init: ({ defaultValue }) => ({ value: defaultValue ?? null, hover: null }),
  style: ({ colors }) => ({
    text: colors.textDim,
    selectedText: colors.title,
    selectedBg: colors.surfaceRaised,
    focusText: colors.accentText,
    focusBg: colors.accent,
    hoverBg: colors.hover,
    disabledText: colors.disabled,
    line: colors.border,
  }),
  measure: (c) => ({ cols: headersOf(c.node).reduce((sum, { cols }) => sum + cols, 0), rows: 2 }),
  content: () => ({ direction: 'stack', align: 'stretch', insets: { top: 2 } }),
  paint(c, painter) {
    const { style, state, focused } = c;
    const current = selectedTab(c.node);
    for (const [i, { child, line, x, cols }] of headersOf(c.node).entries()) {
      const { disabled } = child;
      const isCurrent = propsOf(child).id === current;
      const active = isCurrent && focused;
      const fg = active ? style.focusText : disabled ? style.disabledText : isCurrent ? style.selectedText : style.text;
      const back = active ? style.focusBg : isCurrent ? style.selectedBg : !disabled && state.hover === i ? style.hoverBg : null;
      const bg = back === null ? undefined : visibleColor(back);
      if (bg !== undefined) painter.fill(x, 0, cols, 1, ' ', { bg });
      paintLine(painter, x + 1, 0, active || disabled ? plainText(line) : line, { fg, bg });
    }
    painter.hline(0, 1, c.cols, { fg: style.line });
  },
  focusable: (c) => tabsIn(c.node).some((child) => !child.disabled),
  onPointer(c, event) {
    switch (event.type) {
      case 'down':
        return event.button === 0 && headerAt(c, event) !== null;
      case 'enter':
      case 'move':
        c.setState({ hover: headerAt(c, event) });
        return false;
      case 'leave':
        c.setState({ hover: null });
        return false;
      case 'click': {
        const index = headerAt(c, event);
        if (index !== null) select(c, tabsIn(c.node)[index]);
        return false;
      }
      default:
        return false;
    }
  },
  onKey(c, event) {
    if (event.shift || event.ctrl || event.alt || event.meta) return false;
    if (moveInOrOut(c, event)) return true;
    // Not the arrows of a control inside.
    if (!c.focused) return false;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
    const all = tabsIn(c.node);
    const current = selectedTab(c.node);
    const index = all.findIndex((child) => propsOf(child).id === current);
    const others = event.key === 'ArrowRight' ? all.slice(index + 1) : all.slice(0, Math.max(0, index)).reverse();
    const next = others.find((child) => !child.disabled);
    if (!next) return false;
    select(c, next);
    return true;
  },
});

/** One page of a `tabs` control: a column of controls. It keeps its state while another one is shown. */
export const tab: ControlDef<TabProps> = defineControl<TabProps, unknown>({
  name: 'tab',
  covers: false,
  visible({ node: { parent }, props }) {
    return parent?.def !== tabs || selectedTab(parent) === props.id;
  },
  content({ props: { gap, padding = 0 } }) {
    return { direction: 'column', gap, align: 'stretch', insets: { top: padding, right: padding, bottom: padding, left: padding } };
  },
  // The parent draws the header, also of a tab that isn't shown.
  changed: (c) => c.node.parent?.view.repaint(),
});
