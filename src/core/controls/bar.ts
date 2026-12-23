import type { Animation } from '../animation/animator';
import { DEFAULT_DURATION } from '../animation/animator';
import { easeOut } from '../animation/easing';
import { lerp } from '../animation/values';
import type { Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import type { RichText, TextLine } from '../text/rich';
import { lineCols, paintLine, wrapText } from '../text/wrap';
import { defineControl, type ControlDef, type ControlView } from '../ui/control';
import type { UiNode } from '../ui/node';
import { barHalves, fraction, paintBarCells, type BarColors } from './barCells';

export interface BarProps {
  value: number;
  /** Default 100. */
  max?: number;
  /** The way it fills. Default `'right'`. */
  direction?: 'right' | 'up';
  /** Only its first line. */
  label?: RichText;
  /** Default true. */
  showValue?: boolean;
  /** The text of the value. Default `'75/100'`. */
  format?: (value: number, max: number) => string;
  /** Rows of a bar that fills to the right, columns of one that fills upwards. Default 1. */
  thickness?: number;
  /** The colour changes at or below this part, from 0 to 1, of the maximum. */
  warnBelow?: number;
  dangerBelow?: number;
}
/** Parts of the maximum, from 0 to 1. */
export interface BarState {
  /** What is shown as filled. */
  fill: number;
  /** Up to here it was filled before the last drop. */
  trail: number;
  /** Where `fill` is going. */
  target: number;
}
export interface BarStyle extends BarColors {
  /** Instead of `fill`. */
  warning: Color;
  danger: Color;
  /** The value. */
  text: Color;
  label: Color;
  /** The left half of a cell. */
  halfAcross: Glyph;
  /** The lower half of a cell. */
  halfUp: Glyph;
}

type BarView = ControlView<BarProps, BarState, BarStyle>;

/** The size of the bar itself when nothing else sets it. */
export const BAR_LENGTH = 10;
export const BAR_HEIGHT = 8;
/** How long the lost part stays, and then takes to go, in ms. */
export const TRAIL_DELAY = 500;
export const TRAIL_DRAIN = 300;

const DEFAULT_MAX = 100;
const maxOf = (props: Readonly<BarProps>): number => props.max ?? DEFAULT_MAX;
const fractionOf = (props: Readonly<BarProps>): number => fraction(props.value, maxOf(props));
const thicknessOf = (props: Readonly<BarProps>): number => Math.max(1, Math.floor(props.thickness ?? 1));
const lineOf = (text: RichText): TextLine => wrapText(text, Infinity)[0];
const defaultFormat = (value: number, max: number): string => `${Math.ceil(Math.max(0, value))}/${Math.ceil(max)}`;

interface BarTexts {
  label: TextLine;
  labelCols: number;
  value: TextLine;
  /** Room for the longest value, so that the bar stays where it is as digits drop. */
  valueCols: number;
}
function textsOf({ props }: BarView): BarTexts {
  const { value, format = defaultFormat } = props;
  const max = maxOf(props);
  const label = lineOf(props.label ?? '');
  const shown = props.showValue ?? true;
  const text = lineOf(shown ? format(value, max) : '');
  const valueCols = shown ? Math.max(lineCols(text), lineCols(lineOf(format(max, max)))) : 0;
  return { label, labelCols: lineCols(label), value: text, valueCols };
}

const withSpace = (cols: number): number => (cols > 0 ? cols + 1 : 0);

function fillColor({ props, state, style }: BarView): Color {
  const { warnBelow, dangerBelow } = props;
  if (dangerBelow !== undefined && state.target <= dangerBelow) return style.danger;
  return warnBelow !== undefined && state.target <= warnBelow ? style.warning : style.fill;
}

/** Ends exactly at `to`, or a rounding error could leave a half cell of trail. */
const between = (from: number, to: number, p: number): number => (p === 1 ? to : lerp(from, to, p));

/** What is moving in each bar. */
const running = new WeakMap<UiNode, { slide?: Animation; drain?: Animation }>();

function runningIn(node: UiNode): { slide?: Animation; drain?: Animation } {
  let found = running.get(node);
  if (!found) running.set(node, (found = {}));
  return found;
}

function jump(c: BarView, to: number): void {
  const { slide, drain } = runningIn(c.node);
  slide?.cancel();
  drain?.cancel();
  c.setState({ fill: to, trail: to, target: to });
}

/** Down at once; what was lost stays a moment, then drains. */
function drop(c: BarView, to: number): void {
  const moving = runningIn(c.node);
  moving.slide?.cancel();
  const top = Math.max(c.state.trail, c.state.fill);
  c.setState({ target: to, fill: to, trail: top });
  moving.drain = c.ui!.animator.play({
    target: c.node,
    channel: 'trail',
    delay: TRAIL_DELAY,
    duration: TRAIL_DRAIN,
    ease: easeOut,
    onUpdate(p) {
      const { target, trail, fill } = c.state;
      // Never up again when a gain has raised the target.
      c.setState({ trail: Math.max(Math.min(trail, between(top, target, p)), fill) });
    },
  });
}

function gain(c: BarView, to: number): void {
  const moving = runningIn(c.node);
  const { fill: from, trail } = c.state;
  if (to >= trail) {
    moving.drain?.cancel();
    c.setState({ trail: from });
  }
  c.setState({ target: to });
  moving.slide = c.ui!.animator.play({
    target: c.node,
    channel: 'fill',
    duration: DEFAULT_DURATION,
    ease: easeOut,
    onUpdate(p) {
      const fill = between(from, to, p);
      c.setState({ fill, trail: Math.max(c.state.trail, fill) });
    },
  });
}

/** Shows a value as a part of a maximum. */
export const bar: ControlDef<BarProps, BarState, BarStyle> = defineControl<BarProps, BarState, BarStyle>({
  name: 'bar',
  covers: false,
  init(props) {
    const part = fractionOf(props);
    return { fill: part, trail: part, target: part };
  },
  style: ({ colors }) => ({
    fill: colors.good,
    trail: colors.textStrong,
    track: colors.hover,
    warning: colors.warning,
    danger: colors.danger,
    text: colors.text,
    label: colors.textDim,
    halfAcross: '▌',
    halfUp: '▄',
  }),
  measure(c) {
    const { labelCols, valueCols } = textsOf(c);
    const thickness = thicknessOf(c.props);
    if (c.props.direction === 'up') {
      const textRows = (labelCols > 0 ? 1 : 0) + (valueCols > 0 ? 1 : 0);
      return { cols: Math.max(thickness, labelCols, valueCols), rows: BAR_HEIGHT + textRows };
    }
    return { cols: withSpace(labelCols) + BAR_LENGTH + withSpace(valueCols), rows: thickness };
  },
  paint(c, painter) {
    const { cols, rows, props, state, style } = c;
    const { label, labelCols, value, valueCols } = textsOf(c);
    const thickness = thicknessOf(props);
    const common = {
      thickness,
      colors: { fill: fillColor(c), trail: style.trail, track: style.track },
      halfAcross: style.halfAcross,
      halfUp: style.halfUp,
    };
    const parts = (length: number) => ({ length, fill: barHalves(state.fill, length), trail: barHalves(state.trail, length) });
    // Moved, not padded with spaces: those would take clicks from what is behind.
    const valueShift = valueCols - lineCols(value);
    if (props.direction === 'up') {
      const top = labelCols > 0 ? 1 : 0;
      const length = Math.max(0, rows - top - (valueCols > 0 ? 1 : 0));
      const centred = (width: number): number => Math.floor((cols - width) / 2);
      paintLine(painter, centred(labelCols), 0, label, { fg: style.label });
      paintBarCells(painter, { x: centred(thickness), y: top, direction: 'up', ...parts(length), ...common });
      paintLine(painter, centred(valueCols) + valueShift, top + length, value, { fg: style.text });
      return;
    }
    const textRow = Math.floor((thickness - 1) / 2);
    const x = withSpace(labelCols);
    const length = Math.max(0, cols - x - withSpace(valueCols));
    paintLine(painter, 0, textRow, label, { fg: style.label });
    paintBarCells(painter, { x, y: 0, direction: 'right', ...parts(length), ...common });
    paintLine(painter, x + length + 1 + valueShift, textRow, value, { fg: style.text });
  },
  mounted: (c) => () => jump(c, c.state.target),
  changed(c, previous) {
    const to = fractionOf(c.props);
    // Another maximum is not damage.
    if (maxOf(c.props) !== maxOf(previous) || !c.theme.animations || !c.ui) jump(c, to);
    else if (to === c.state.target) return;
    // Compared with what is shown: a small loss during a gain only makes the gain smaller.
    else if (to < c.state.fill) drop(c, to);
    else gain(c, to);
  },
});
