import type { Color } from '../buffer/color';
import { isActivateKey, type UiKeyEvent, type UiPointerEvent } from '../input/events';
import { changeValue, currentValue, defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { part } from '../ui/parts';
import { contrastOn, hexToHsv, hsvToHex, parseHex, type Hsv } from './colorMath';
import { dropdownStyle, paintClosed, type DropdownStyle } from './dropdown';
import { popupParts } from './popupPanel';
import { textField } from './textField';

export interface ColorPickerProps {
  /** `'#rrggbb'`. The host holds it. */
  value?: string;
  /** Or the control does, starting here. Default `'#ffffff'`. */
  defaultValue?: string;
  /** Always `'#rrggbb'` in lower case. */
  onChange?(hex: string): void;
}
export interface ColorPickerState {
  value: string;
  open: boolean;
  /** What was picked. Black and grey have no hue of their own, so it is kept here. */
  hsv: Hsv;
  /** What the host had when it was last told of a pick. Until it answers, the next pick goes on from `hsv`. */
  asked: string | null;
  /** What is typed in the hex field, until something else sets the colour. */
  draft: string | null;
}
export type ColorPickerStyle = Omit<DropdownStyle, 'placeholder'>;

type PickerView = ControlView<ColorPickerProps, ColorPickerState, ColorPickerStyle>;

const BLACK = '#000000';
const hexOf = (c: PickerView): string => parseHex(currentValue<string>(c)) ?? BLACK;
/** The host may have made another colour of it. */
function hsvOf(c: PickerView): Hsv {
  const hex = hexOf(c);
  return hsvToHex(c.state.hsv) === hex ? c.state.hsv : hexToHsv(hex);
}

/** What the next pick changes: the last one, also when the host has not answered it yet. */
const pickedOf = (c: PickerView): Hsv => (c.state.asked === hexOf(c) ? c.state.hsv : hsvOf(c));

function setHex(c: PickerView, hex: string): void {
  c.setState({ asked: hexOf(c) });
  if (hex !== hexOf(c)) changeValue<string>(c, hex);
}
function pick(c: PickerView, change: Partial<Hsv>): void {
  const hsv = { ...pickedOf(c), ...change };
  c.setState({ hsv, draft: null });
  setHex(c, hsvToHex(hsv));
}
function typed(c: PickerView, text: string): void {
  c.setState({ draft: text });
  const hex = parseHex(text);
  if (hex === null || hex === hexOf(c)) return;
  c.setState({ hsv: hexToHsv(hex) });
  setHex(c, hex);
}

/** From 0 to 1, and exactly that at the ends, however many steps it took. */
const unit = (n: number): number => Math.max(0, Math.min(1, Math.round(n * 1e9) / 1e9));
/** Steps from the first to the last of some cells, and at least one. */
const stepsIn = (cells: number): number => Math.max(1, cells - 1);

interface AreaProps {
  hsv: Hsv;
  /** Enter. */
  onDone(): void;
}
interface SquareProps extends AreaProps {
  onPick(s: number, v: number): void;
  /** Returns false when it is at the edge. Asks for the colour as it is by then, not the one last drawn. */
  onStep(s: number, v: number): boolean;
}
interface StripProps extends AreaProps {
  onPick(h: number): void;
  onStep(h: number): void;
}

const hasModifier = ({ shift, ctrl, alt, meta }: UiKeyEvent): boolean => shift || ctrl || alt || meta;

/** The cell of the last press or drag. */
const pressed = new WeakMap<UiNode, { readonly x: number; readonly y: number }>();

/** Pick at a press and while it is dragged, but not by a press on the marker: a cell stands for many colours. */
function pickPointer(
  c: ControlView,
  event: UiPointerEvent,
  marker: { x: number; y: number },
  pickAt: (x: number, y: number) => void,
): boolean {
  const isPress = event.type === 'down' && event.button === 0;
  if (!isPress && !(event.type === 'move' && c.pressed)) return false;
  const inside = (n: number, cells: number): number => Math.max(0, Math.min(n, cells - 1));
  const [x, y] = [inside(event.x, c.cols), inside(event.y, c.rows)];
  const last = isPress ? marker : pressed.get(c.node);
  pressed.set(c.node, { x, y });
  if (last?.x !== x || last.y !== y) pickAt(x, y);
  return true;
}

const markerColor = (c: ControlView, hex: string): Color => (c.focused ? c.theme.colors.accent : contrastOn(hex));

const squareMarker = ({ props: { hsv }, cols, rows }: ControlView<SquareProps>): { x: number; y: number } => ({
  x: Math.round(hsv.s * stepsIn(cols)),
  y: Math.floor(Math.round((1 - hsv.v) * stepsIn(2 * rows)) / 2),
});
const stripMarker = ({ props: { hsv }, cols }: ControlView<StripProps>): { x: number; y: number } => ({
  x: Math.min(cols - 1, Math.floor((hsv.h / 360) * cols + 1e-6)),
  y: 0,
});

/** Saturation to the right, brightness upwards; two shades in each cell. */
const colorSquare: ControlDef<SquareProps> = {
  name: 'colorSquare',
  // The strip and the hex field get their row first.
  claim: -1,
  measure: () => ({ cols: 20, rows: 8 }),
  paint(c, painter) {
    const { cols, rows } = c;
    const { h } = c.props.hsv;
    const shades = stepsIn(2 * rows);
    const shade = (x: number, y: number): string => hsvToHex({ h, s: x / stepsIn(cols), v: 1 - y / shades });
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) painter.put(x, y, '▀', { fg: shade(x, 2 * y), bg: shade(x, 2 * y + 1) });
    }
    const hex = hsvToHex(c.props.hsv);
    const marker = squareMarker(c);
    painter.put(marker.x, marker.y, '○', { fg: markerColor(c, hex), bg: hex });
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  onPointer: (c, event) =>
    pickPointer(c, event, squareMarker(c), (x, y) => c.props.onPick(x / stepsIn(c.cols), 1 - y / stepsIn(c.rows))),
  onKey(c, event) {
    if (hasModifier(event)) return false;
    if (event.key === 'Enter' && isActivateKey(event)) {
      c.props.onDone();
      return true;
    }
    const [right, up] = [1 / stepsIn(c.cols), 1 / stepsIn(c.rows)];
    const step = new Map([
      ['ArrowLeft', [-right, 0]], ['ArrowRight', [right, 0]], ['ArrowUp', [0, up]], ['ArrowDown', [0, -up]],
    ]).get(event.key);
    return step !== undefined && c.props.onStep(step[0], step[1]);
  },
};

const hueStrip: ControlDef<StripProps> = {
  name: 'hueStrip',
  measure: () => ({ cols: 20, rows: 1 }),
  paint(c, painter) {
    const { cols } = c;
    const chosen = stripMarker(c).x;
    for (let x = 0; x < cols; x++) {
      const hex = hsvToHex({ h: (x / cols) * 360, s: 1, v: 1 });
      if (x === chosen) painter.put(x, 0, '■', { fg: markerColor(c, hex), bg: hex });
      else painter.put(x, 0, ' ', { bg: hex });
    }
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  onPointer: (c, event) => pickPointer(c, event, stripMarker(c), (x) => c.props.onPick((x / c.cols) * 360)),
  onKey(c, event) {
    if (hasModifier(event)) return false;
    if (event.key === 'Enter' && isActivateKey(event)) {
      c.props.onDone();
      return true;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
    c.props.onStep((event.key === 'ArrowLeft' ? -360 : 360) / c.cols);
    return true;
  },
};

function pickerParts(c: PickerView): readonly UiNode[] {
  const close = (): void => c.setState({ open: false, draft: null, asked: null });
  return popupParts(c, () => {
    const hsv = hsvOf(c);
    return {
      anchor: c.node,
      gap: 1,
      minRows: 10,
      onDismiss: close,
      specs: [
        part('square', colorSquare, {
          hsv,
          onDone: close,
          onPick: (s, v) => pick(c, { s, v }),
          onStep(ds, dv) {
            const { s, v } = pickedOf(c);
            const next = { s: unit(s + ds), v: unit(v + dv) };
            if (next.s === s && next.v === v) return false;
            pick(c, next);
            return true;
          },
        }),
        part('strip', hueStrip, {
          hsv,
          onDone: close,
          onPick: (h) => pick(c, { h }),
          // 360 is red again, at the other end of the strip.
          onStep(dh) {
            const { h } = pickedOf(c);
            // A hue can be beyond the last step already.
            pick(c, { h: Math.max(0, Math.min(Math.max(h, 360 - Math.abs(dh)), h + dh)) });
          },
        }),
        part('hex', textField, {
          width: 9,
          maxLength: 7,
          value: c.state.draft ?? hexOf(c),
          onChange: (text) => typed(c, text),
          onSubmit: () => c.setState({ draft: null }),
        }),
      ],
    };
  });
}

/** `██ #ffb000 ▼`, with a colour square, a hue strip and a hex field that open from it. */
export const colorPicker: ControlDef<ColorPickerProps, ColorPickerState, ColorPickerStyle> = defineControl<
  ColorPickerProps,
  ColorPickerState,
  ColorPickerStyle
>({
  name: 'colorPicker',
  init({ value, defaultValue = '#ffffff' }) {
    const hex = parseHex(value ?? defaultValue) ?? BLACK;
    return { value: hex, open: false, hsv: hexToHsv(hex), asked: null, draft: null };
  },
  style(theme) {
    const { text, background, hover, focusText, disabledText, arrow } = dropdownStyle(theme);
    return { text, background, hover, focusText, disabledText, arrow };
  },
  measure: () => ({ cols: 13, rows: 1 }),
  parts: pickerParts,
  changed(c) {
    const { draft, asked } = c.state;
    if (asked !== hexOf(c)) c.setState({ asked: null });
    const typedHex = draft === null ? null : parseHex(draft);
    // The host has set another colour than the one typed.
    if (typedHex !== null && typedHex !== hexOf(c)) c.setState({ draft: null });
  },
  paint(c, painter) {
    const fg = paintClosed(painter, c);
    const hex = hexOf(c);
    painter.fill(1, 0, 2, 1, '█', { fg: hex });
    painter.text(4, 0, hex, { fg });
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  onPointer(c, event) {
    if (event.target !== c.node) return false;
    if (event.type === 'down') return event.button === 0;
    if (event.type === 'click') c.setState({ open: true });
    return false;
  },
  onKey(c, event) {
    if (!c.focused || !isActivateKey(event)) return false;
    c.setState({ open: true });
    return true;
  },
});
