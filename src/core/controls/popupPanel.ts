import type { BorderStyle } from '../buffer/box';
import { visibleColor, type Color } from '../buffer/color';
import { LAYER_ORDER, defineControl, type ControlDef, type ControlView, type NodeProps } from '../ui/control';
import type { UiNode } from '../ui/node';
import { keepParts, part, type PartSpec } from '../ui/parts';
import { anchorRect, placePopup } from '../ui/popup';

export interface PopupPanelProps {
  anchor: UiNode;
  specs: readonly PartSpec[];
  minCols?: number;
  /** It covers the anchor rather than being lower than this. */
  minRows?: number;
  /** Empty rows between the parts. */
  gap?: number;
  /** Also when it is gone for another reason, such as a window around it that closes. */
  onDismiss(): void;
}
export interface PopupPanelStyle {
  frame: BorderStyle;
  border: Color;
  background: Color;
}

/** A box that opens from a control and takes the keyboard. It is there as long as its owner has it as a part. */
export const popupPanel: ControlDef<PopupPanelProps, undefined, PopupPanelStyle> = defineControl<
  PopupPanelProps,
  undefined,
  PopupPanelStyle
>({
  name: 'popupPanel',
  layer: LAYER_ORDER.popup,
  style: ({ frames, colors }) => ({ frame: frames.window, border: colors.border, background: colors.surface }),
  parts: (c) => keepParts(c.node, c.props.specs),
  measure: (c) => ({ cols: c.props.minCols ?? 0, rows: 0 }),
  content: (c) => ({
    direction: 'column', gap: c.props.gap, align: 'stretch', insets: { top: 1, right: 1, bottom: 1, left: 1 },
  }),
  paint(c, painter) {
    const { frame, border, background } = c.style;
    painter.box(0, 0, c.cols, c.rows, { border: frame, fg: border, bg: visibleColor(background), fill: ' ' });
  },
  placeFloat(c, size, screen) {
    const anchor = anchorRect(c.props.anchor);
    if (!anchor) return null;
    const placed = placePopup(anchor, size, screen);
    const rows = Math.max(placed.rows, Math.min(size.rows, screen.rows, c.props.minRows ?? 0));
    const y = placed.side === 'above' ? placed.y + placed.rows - rows : placed.y;
    return { ...placed, y: Math.max(0, Math.min(y, screen.rows - rows)), rows };
  },
  mounted: (c) => () => c.props.onDismiss(),
  modal: (c) => ({ dismissOnOutside: true, onDismiss: () => c.props.onDismiss() }),
});

const isClosing = (node: UiNode | null): boolean =>
  node !== null && (node.def.inert?.(node.view) === true || isClosing(node.parent));

/** The parts of a control with a popup, which goes away for good once the control can't be used any more. */
export function popupParts(
  c: ControlView<object, { readonly open: boolean }>,
  props: () => NodeProps<PopupPanelProps, PopupPanelStyle>,
): readonly UiNode[] {
  const open = c.state.open && c.node.shown && !c.disabled && !isClosing(c.node);
  return keepParts(c.node, open ? [part('panel', popupPanel, props())] : []);
}
