import type { BorderStyle } from '../buffer/box';
import type { Color } from '../buffer/color';
import type { CellRect } from '../effects/attachments';
import { isInFlow } from '../input/hit';
import { plainText, type RichText, type TextLine } from '../text/rich';
import { lineCols, paintLine, wrapText } from '../text/wrap';
import type { Theme } from '../theme/theme';
import { LAYER_ORDER, defineControl, type ControlDef, type ControlView } from '../ui/control';
import { intersect } from '../ui/layout';
import { createNode, type UiNode } from '../ui/node';
import { placePopup } from '../ui/popup';

export interface TooltipStyle {
  text: Color;
  background: Color;
  border: Color;
  frame: BorderStyle;
}
export function tooltipStyle({ colors }: Theme): TooltipStyle {
  return { text: colors.text, background: colors.surfaceRaised, border: colors.border, frame: 'single' };
}

/** How long the pointer or the focus has to stay, in ms. */
export const TOOLTIP_DELAY = 400;
/** The longest line, unless `wrapAt` says otherwise. */
export const TOOLTIP_WIDTH = 30;

// --- The popup ---

/** The cells it describes. A function is asked on every layout; while it gives null, nothing is shown. */
export type TooltipAnchor = CellRect | (() => CellRect | null);
export interface TooltipPopupProps {
  text: RichText;
  anchor: TooltipAnchor;
  wrapAt?: number;
}

const NOTHING = { x: 0, y: 0, cols: 0, rows: 0 };

const linesOf = ({ text, wrapAt = TOOLTIP_WIDTH }: Readonly<TooltipPopupProps>, maxCols: number, maxRows?: number): TextLine[] =>
  wrapText(text, Math.max(1, Math.min(wrapAt, maxCols - 4)), { maxRows });

/** The tooltip itself. A part of the control that it describes something of. */
export const tooltipPopup: ControlDef<TooltipPopupProps, undefined, TooltipStyle> = defineControl<TooltipPopupProps, undefined, TooltipStyle>({
  name: 'tooltipPopup',
  layer: LAYER_ORDER.tooltip,
  defaults: { passThrough: true },
  style: tooltipStyle,
  measure(c, maxCols) {
    const lines = linesOf(c.props, maxCols);
    return { cols: lines.reduce((widest, line) => Math.max(widest, lineCols(line)), 0) + 4, rows: lines.length + 2 };
  },
  placeFloat(c, size, screen) {
    const { anchor } = c.props;
    const rect = typeof anchor === 'function' ? anchor() : anchor;
    return rect ? placePopup(rect, size, screen, { side: 'above' }) : NOTHING;
  },
  paint(c, painter) {
    const { cols, rows, style } = c;
    const { text: fg, background: bg, border, frame } = style;
    painter.box(0, 0, cols, rows, { border: frame, fg: border, bg, fill: ' ' });
    // It can have got less room than it needs: then the text ends in an ellipsis.
    for (const [i, line] of linesOf(c.props, cols, rows - 2).entries()) paintLine(painter, 2, 1 + i, line, { fg });
  },
});

export function createTooltipPopup(props: TooltipPopupProps, style: TooltipStyle): UiNode {
  return createNode(tooltipPopup, { ...props, passThrough: true, style });
}

/** Give a popup new values for some of its props. */
export function updateTooltipPopup(popup: UiNode, change: Partial<TooltipPopupProps> & { style: TooltipStyle }): void {
  popup.update({ ...popup.props, ...change });
}

/** The cells of a control, or of an `area` in it on the grid, that can be seen. Null for none. */
export function visibleArea(node: UiNode, area: CellRect = node.rect): CellRect | null {
  const seen = intersect(area, node.clip);
  return node.shown && seen.cols > 0 && seen.rows > 0 ? seen : null;
}

// --- When it shows ---

export interface Delay {
  /** Forgets what was waiting. */
  start(ms: number, run: () => void): void;
  cancel(): void;
}
export function createDelay(): Delay {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => clearTimeout(timer);
  return {
    start(ms, run) {
      cancel();
      // A timer takes such a long time for none at all.
      if (ms < 2 ** 31) timer = setTimeout(run, ms);
    },
    cancel,
  };
}

export interface TooltipProps {
  text: RichText;
  /** In ms. Default 400. */
  delay?: number;
  /** The longest line, in cells. Default 30. */
  wrapAt?: number;
}
type TooltipView = ControlView<TooltipProps, { popup: UiNode | null }, TooltipStyle>;

/** Why each tooltip shows, or is about to. */
const reasons = new WeakMap<UiNode, { hover: boolean; focus: boolean; readonly delay: Delay }>();

function show(c: TooltipView): void {
  const { text, wrapAt } = c.props;
  if (!c.ui || plainText(text) === '') return;
  c.setState({ popup: createTooltipPopup({ text, wrapAt, anchor: () => visibleArea(c.node) }, c.style) });
}

function setReason(c: TooltipView, change: { hover?: boolean; focus?: boolean }): void {
  const reason = reasons.get(c.node);
  if (!reason) return;
  const before = reason.hover || reason.focus;
  Object.assign(reason, change);
  const now = reason.hover || reason.focus;
  if (now === before) return;
  if (now) reason.delay.start(c.props.delay ?? TOOLTIP_DELAY, () => show(c));
  else {
    reason.delay.cancel();
    c.setState({ popup: null });
  }
}

/** Explains what is inside it when the pointer or the focus rests there. */
export const tooltip: ControlDef<TooltipProps, { popup: UiNode | null }, TooltipStyle> = defineControl<
  TooltipProps,
  { popup: UiNode | null },
  TooltipStyle
>({
  name: 'tooltip',
  covers: false,
  init: () => ({ popup: null }),
  style: tooltipStyle,
  content: () => ({ direction: 'stack' }),
  parts(c) {
    const { popup } = c.state;
    const { text, wrapAt } = c.props;
    if (!popup || plainText(text) === '') return [];
    updateTooltipPopup(popup, { text, wrapAt, style: c.style });
    return [popup];
  },
  mounted(c) {
    const delay = createDelay();
    reasons.set(c.node, { hover: false, focus: false, delay });
    const input = c.ui?.input;
    const watch = (): void => setReason(c, { focus: isInFlow(input?.focused ?? null, c.node) });
    const stop = input?.subscribe(watch);
    watch();
    return () => {
      stop?.();
      delay.cancel();
      reasons.delete(c.node);
      c.setState({ popup: null });
    };
  },
  onPointer(c, { type, target }) {
    // Not what is in a floating control inside it. The pointer can go there and back without leaving this one.
    if (type === 'enter' || type === 'move') setReason(c, { hover: isInFlow(target, c.node) });
    else if (type === 'leave') setReason(c, { hover: false });
    return false;
  },
});
