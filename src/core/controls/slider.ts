import { visibleColor, type Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import { changeValue, currentValue, defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { cellCount } from './editModel';

export interface SliderProps {
  /** The host holds it. */
  value?: number;
  /** Or the control does, starting here. Default: `min`. */
  defaultValue?: number;
  /** Default 0. */
  min?: number;
  /** Default 100. */
  max?: number;
  /** Default 1. */
  step?: number;
  /** The value at the right. Default true. */
  showValue?: boolean;
  /** Default `String`. */
  format?(value: number): string;
  /** Every change, also during a drag. */
  onChange?(value: number): void;
  /** Once when a drag or a click ends, and after each key that changed something. For what is slow, such as saving. */
  onCommit?(value: number): void;
}
export interface SliderState {
  value: number;
  /** What it was when the press began. */
  from: number | null;
  /** The last value the user chose. */
  last: number;
}
export interface SliderStyle {
  line: Color;
  knob: Color;
  focusLine: Color;
  text: Color;
  hoverBackground: Color;
  disabled: Color;
  left: Glyph;
  track: Glyph;
  right: Glyph;
  knobGlyph: Glyph;
}

type SliderView = ControlView<SliderProps, SliderState, SliderStyle>;

/** With more steps than this, not every one is asked for its width. */
const MEASURED_STEPS = 100;
/** Of a step: 0.3 / 0.1 is a little less than 3. */
const ROUNDING = 1e-6;

function decimalsOf(n: number): number {
  const [, fraction = '', exponent = '0'] = /^-?\d+(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(n)) ?? [];
  return Math.min(100, Math.max(0, fraction.length - Number(exponent)));
}

/** The nearest value that can be chosen. The steps begin at `min`; `max` can always be chosen. */
export function snap(value: number, min: number, max: number, step: number): number {
  if (max <= min) return min;
  if (value >= max) return max;
  const by = step > 0 ? step : 1;
  const near = min + Math.round((value - min) / by) * by;
  const rounded = Number(near.toFixed(Math.max(decimalsOf(min), decimalsOf(by))));
  return Math.min(max, Math.max(min, rounded));
}

interface Range {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}
function rangeOf({ props, node }: SliderView): Range {
  const { min = 0, max = 100, step = 1 } = props;
  for (const [name, value] of Object.entries({ min, max, step, value: props.value ?? min })) {
    if (!Number.isFinite(value)) throw new RangeError(`The ${name} of "${node.def.name}" must be a finite number, not ${value}.`);
  }
  return { min, max, step: step > 0 ? step : 1 };
}
const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));
const valueOf = (c: SliderView, { min, max }: Range): number => clamp(currentValue<number>(c), min, Math.max(min, max));

const formatOf = ({ props }: SliderView): ((value: number) => string) => props.format ?? String;

const widths = new WeakMap<UiNode, { readonly props: object; readonly cols: number }>();
/** Room for the longest value, so that the line keeps its length. */
function valueCols(c: SliderView, range: Range): number {
  const found = widths.get(c.node);
  if (found?.props === c.props) return found.cols;
  const { min, max, step } = range;
  const format = formatOf(c);
  const count = Math.max(0, Math.ceil((max - min) / step));
  const values = [min, max, snap(min + step, min, max, step), snap(max - step, min, max, step)];
  if (count <= MEASURED_STEPS) for (let i = 2; i < count; i++) values.push(snap(min + i * step, min, max, step));
  const cols = values.reduce((most, value) => Math.max(most, cellCount(format(value))), 0);
  widths.set(c.node, { props: c.props, cols });
  return cols;
}

/** The cells of the line with its ends, and of the track in it. */
function lineOf(c: SliderView, range: Range): { cols: number; inner: number } {
  const cols = c.props.showValue === false ? c.cols : c.cols - valueCols(c, range) - 1;
  return { cols, inner: cols - 2 };
}

function set(c: SliderView, next: number): boolean {
  // Also when the host already has it: it may not have taken what came before.
  c.setState({ last: next });
  if (next === currentValue<number>(c)) return false;
  changeValue<number>(c, next);
  return true;
}

/** The cell of the track that stands for a value. */
function knobCell(value: number, { min, max }: Range, inner: number): number {
  return max > min ? Math.round(((clamp(value, min, max) - min) / (max - min)) * (inner - 1)) : 0;
}

function dragTo(c: SliderView, x: number): void {
  const range = rangeOf(c);
  const { inner } = lineOf(c, range);
  const i = clamp(x - 1, 0, inner - 1);
  // A cell stands for many values. The one it was at stays, so that a press on the knob changes nothing.
  const [from, now] = [c.state.from, currentValue<number>(c)];
  const isAt = (value: number): boolean => knobCell(value, range, inner) === i;
  const { min, max, step } = range;
  if (isAt(now)) set(c, now);
  else if (from !== null && isAt(from)) set(c, clamp(from, min, Math.max(min, max)));
  else set(c, snap(inner > 1 ? min + (i / (inner - 1)) * (max - min) : min, min, max, step));
}

/** The drag is over. A cancelled one has changed the value too. */
function commit(c: SliderView): void {
  const { from, last } = c.state;
  c.setState({ from: null });
  if (from !== null && last !== from) c.props.onCommit?.(last);
}

/** Where a key goes, or null. */
function keyTarget(key: string, value: number, { min, max, step }: Range): number | null {
  const at = (value - min) / step;
  const page = Math.max(step, Math.round((max - min) / 10 / step) * step);
  // From `max`, which can lie between two steps, to the step below it.
  const targets = new Map([
    ['ArrowLeft', min + (Math.ceil(at - ROUNDING) - 1) * step],
    ['ArrowRight', min + (Math.floor(at + ROUNDING) + 1) * step],
    ['PageDown', value - page],
    ['PageUp', value + page],
    ['Home', min],
    ['End', max],
  ]);
  return targets.get(key) ?? null;
}

/** `├──────■───┤ 70` */
export const slider: ControlDef<SliderProps, SliderState, SliderStyle> = defineControl<SliderProps, SliderState, SliderStyle>({
  name: 'slider',
  init({ defaultValue, min = 0 }) {
    const value = defaultValue ?? min;
    return { value, from: null, last: value };
  },
  style: ({ colors }) => ({
    line: colors.border,
    knob: colors.accent,
    focusLine: colors.textDim,
    text: colors.text,
    hoverBackground: colors.hover,
    disabled: colors.disabled,
    left: '├',
    track: '─',
    right: '┤',
    knobGlyph: '■',
  }),
  measure: () => ({ cols: 20, rows: 1 }),
  paint(c, painter) {
    const { style, disabled } = c;
    const range = rangeOf(c);
    const value = valueOf(c, range);
    const { cols, inner } = lineOf(c, range);
    if (inner >= 1) {
      const bg = c.hovered || c.pressed ? visibleColor(style.hoverBackground) : undefined;
      const ink = { fg: disabled ? style.disabled : c.focused ? style.focusLine : style.line, bg };
      painter.put(0, 0, style.left, ink);
      painter.fill(1, 0, inner, 1, style.track, ink);
      painter.put(cols - 1, 0, style.right, ink);
      painter.put(1 + knobCell(value, range, inner), 0, style.knobGlyph, { fg: disabled ? style.disabled : style.knob, bg });
    }
    if (c.props.showValue === false) return;
    const text = formatOf(c)(value);
    painter.text(c.cols - cellCount(text), 0, text, { fg: disabled ? style.disabled : style.text });
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  onPointer(c, event) {
    switch (event.type) {
      case 'down': {
        const range = rangeOf(c);
        const line = lineOf(c, range);
        if (event.button !== 0 || line.inner < 1 || event.x >= line.cols) return false;
        const from = currentValue<number>(c);
        c.setState({ from, last: from });
        dragTo(c, event.x);
        return true;
      }
      case 'move':
        if (c.state.from === null) return false;
        dragTo(c, event.x);
        return true;
      case 'up':
      case 'cancel':
        commit(c);
        return false;
      default:
        return false;
    }
  },
  onKey(c, event) {
    if (event.shift || event.ctrl || event.alt || event.meta) return false;
    const range = rangeOf(c);
    const target = keyTarget(event.key, valueOf(c, range), range);
    if (target === null) return false;
    if (set(c, snap(target, range.min, range.max, range.step))) c.props.onCommit?.(c.state.last);
    return true;
  },
});
