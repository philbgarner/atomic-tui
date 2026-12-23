import type { BorderStyle } from '../buffer/box';
import type { Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import type { UiPointerEvent } from '../input/events';
import type { RichText } from '../text/rich';
import { LAYER_ORDER, defineControl, type CommonProps, type ControlDef, type ControlView } from '../ui/control';
import type { Align, Extent } from '../ui/layout';
import { closeButtonAt, frameHeadingCols, paintFrame } from './frame';
import { openChanged, openInert, openLayerAdded, openState, openVisible, type FrameLook } from './openClose';
import { framedColumn } from './panel';

export interface WindowProps {
  title?: RichText;
  /** Default true. */
  open?: boolean;
  /** Shows the close button. The window doesn't close itself: set `open` to false. */
  onClose?(): void;
  /** By its top line. Default true. */
  draggable?: boolean;
  /** By its bottom-right corner. Default false. */
  resizable?: boolean;
  /** After a drag. */
  onMove?(x: number, y: number): void;
  /** After a resize. */
  onResize?(cols: number, rows: number): void;
  /** Empty rows between the children. */
  gap?: number;
  /** Empty cells inside the frame. */
  padding?: number;
  /** Of the children, across. Default `'stretch'`. */
  align?: Align;
}
interface WindowDrag {
  kind: 'move' | 'size';
  /** The grid cell it began in. */
  col: number;
  row: number;
  /** The window's rectangle then. */
  x: number;
  y: number;
  cols: number;
  rows: number;
}
export interface WindowState {
  shown: boolean;
  /** Where the user has put it. */
  pos: { x: number; y: number } | null;
  size: { cols: number; rows: number } | null;
  drag: WindowDrag | null;
  /** The current press began on the close button. */
  onCloseButton: boolean;
  /** The pointer is over the close button. */
  closeHot: boolean;
  /** The pointer is over the corner. */
  gripHot: boolean;
}
export interface WindowStyle {
  frame: BorderStyle;
  border: Color;
  title: Color;
  background: Color;
  close: Color;
  closeHover: Color;
  closeHoverBg: Color;
  closeGlyph: Glyph;
  grip: Color;
  gripHover: Color;
}

/** How small a window can be made without a `minWidth` or `minHeight`. */
export const RESIZE_MIN = { cols: 16, rows: 5 };

type WindowView = ControlView<WindowProps, WindowState, WindowStyle>;

const look = ({ style: { frame, border, background } }: WindowView): FrameLook => ({ frame, border, background });
const clamp = (n: number, low: number, high: number): number => Math.min(Math.max(low, high), Math.max(low, n));
const layoutProps = (c: WindowView): Readonly<CommonProps> => c.node.props;

function smallest(c: WindowView): Extent {
  const { minWidth = RESIZE_MIN.cols, minHeight = RESIZE_MIN.rows } = layoutProps(c);
  return { cols: Math.max(8, Math.floor(minWidth)), rows: Math.max(3, Math.floor(minHeight)) };
}

// Only on its own cells: events of a window inside this one arrive here too.
const onOwnCells = (c: WindowView, event: UiPointerEvent): boolean => event.target === c.node;
const onClose = (c: WindowView, event: UiPointerEvent): boolean =>
  c.props.onClose !== undefined && onOwnCells(c, event) && closeButtonAt(event.x, event.y, c.cols);
const onGrip = (c: WindowView, event: UiPointerEvent): boolean =>
  c.props.resizable === true && onOwnCells(c, event) && event.y === c.rows - 1 && event.x >= c.cols - 2;

function press(c: WindowView, event: UiPointerEvent): boolean {
  if (event.button !== 0) return false;
  const onCloseButton = onClose(c, event);
  c.setState({ onCloseButton });
  if (onCloseButton) return true;
  const sizing = onGrip(c, event);
  const moving = c.props.draggable !== false && event.y === 0 && onOwnCells(c, event);
  if (!sizing && !moving) return false;
  const { x, y, cols, rows } = c.node.rect;
  const { col, row } = event;
  c.setState({ drag: { kind: sizing ? 'size' : 'move', col, row, x, y, cols, rows } });
  return true;
}

/** Follow the pointer. A window that hasn't moved keeps to its anchor. */
function follow(c: WindowView, drag: WindowDrag, event: UiPointerEvent): void {
  if (!c.ui) return;
  const { cols: screenCols, rows: screenRows } = c.ui.grid;
  const [dc, dr] = [event.col - drag.col, event.row - drag.row];
  if (drag.kind === 'move') {
    const x = clamp(drag.x + dc, 0, screenCols - drag.cols);
    const y = clamp(drag.y + dr, 0, screenRows - drag.rows);
    const { pos } = c.state;
    if (x !== (pos ?? drag).x || y !== (pos ?? drag).y) c.setState({ pos: { x, y } });
    return;
  }
  // A press without a move changes nothing, also when the window is smaller than it can be made.
  if (!c.state.size && dc === 0 && dr === 0) return;
  const min = smallest(c);
  const { maxWidth = Infinity, maxHeight = Infinity } = layoutProps(c);
  const cols = clamp(drag.cols + dc, min.cols, Math.min(Math.floor(maxWidth), screenCols - drag.x));
  const rows = clamp(drag.rows + dr, min.rows, Math.min(Math.floor(maxHeight), screenRows - drag.y));
  if (cols !== c.state.size?.cols || rows !== c.state.size.rows) {
    c.setState({ pos: { x: drag.x, y: drag.y }, size: { cols, rows } });
  }
}

/** Tell the host where the drag has left the window. */
function report(c: WindowView, drag: WindowDrag): void {
  const { pos, size } = c.state;
  if (drag.kind === 'move') {
    if (pos && (pos.x !== drag.x || pos.y !== drag.y)) c.props.onMove?.(pos.x, pos.y);
  } else if (size && (size.cols !== drag.cols || size.rows !== drag.rows)) c.props.onResize?.(size.cols, size.rows);
}

/** A framed window over the screen that the user can drag. */
export const windowControl: ControlDef<WindowProps, WindowState, WindowStyle> = defineControl<WindowProps, WindowState, WindowStyle>({
  name: 'window',
  layer: LAYER_ORDER.window,
  init: (props) => ({
    ...openState(props), pos: null, size: null, drag: null, onCloseButton: false, closeHot: false, gripHot: false,
  }),
  style: ({ frames, colors }) => ({
    frame: frames.window,
    border: colors.border,
    title: colors.title,
    background: colors.surface,
    close: colors.text,
    closeHover: colors.accent,
    closeHoverBg: colors.hover,
    closeGlyph: '×',
    grip: colors.accent,
    gripHover: colors.textStrong,
  }),
  visible: openVisible,
  inert: openInert,
  measure: (c) => ({ cols: frameHeadingCols(c.props.title, c.props.onClose !== undefined), rows: 2 }),
  content: (c) => framedColumn(c.props),
  placeFloat(c, _size, screen) {
    const { pos, size } = c.state;
    if (!pos) return null;
    if (!size) return pos;
    const min = smallest(c);
    return {
      ...pos,
      cols: Math.max(min.cols, Math.min(size.cols, screen.cols)),
      rows: Math.max(min.rows, Math.min(size.rows, screen.rows)),
    };
  },
  paint(c, painter) {
    const { props, state, style, cols, rows } = c;
    const { title, onClose: close, resizable } = props;
    paintFrame(painter, cols, rows, { ...style, heading: title, closeButton: close !== undefined, closeHot: state.closeHot });
    if (resizable) painter.put(cols - 1, rows - 1, null, { fg: state.gripHot ? style.gripHover : style.grip });
  },
  changed(c, previous) {
    openChanged(c, previous, look(c));
    const now = layoutProps(c);
    const old = previous as Readonly<CommonProps>;
    const { pos } = c.state;
    // A host that only stores what `onMove` told it keeps the window as it is.
    const confirmed = pos !== null && now.x === pos.x && now.y === pos.y && (now.at ?? 'top-left') === 'top-left';
    const moved = now.at !== old.at || now.x !== old.x || now.y !== old.y;
    if (moved && !confirmed) c.setState({ pos: null, size: null });
    else if (now.width !== old.width || now.height !== old.height) c.setState({ size: null });
  },
  layerAdded: (c) => openLayerAdded(c, look(c)),
  onPointer(c, event) {
    const { drag } = c.state;
    switch (event.type) {
      case 'down':
        return press(c, event);
      case 'enter':
      case 'move':
        if (drag) {
          follow(c, drag, event);
          return true;
        }
        c.setState({ closeHot: onClose(c, event), gripHot: onGrip(c, event) });
        return false;
      case 'leave':
        c.setState({ closeHot: false, gripHot: false });
        return false;
      case 'up':
      case 'cancel': {
        if (!drag) return false;
        // A cancelled drag has no place of its own: the window stays where it was last.
        if (event.type === 'up') follow(c, drag, event);
        // Before the host's code, which can throw. `onCloseButton` stays: 'click' comes after 'up'.
        c.setState({ drag: null });
        if (c.ui) report(c, drag);
        return false;
      }
      case 'click':
        if (c.state.onCloseButton && onClose(c, event)) c.props.onClose?.();
        return false;
    }
  },
});
