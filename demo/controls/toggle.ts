import { changeValue, currentValue, defineControl, isActivateKey, measureText } from 'atomic-tui';
import type { Color, ControlView, Glyph } from 'atomic-tui';

export interface ToggleProps {
  label: string;
  /** The host holds the value. */
  value?: boolean;
  /** Or the control does. */
  defaultValue?: boolean;
  onChange?: (value: boolean) => void;
}
export interface ToggleState {
  value: boolean;
}
export interface ToggleStyle {
  text: Color;
  mark: Color;
  hoverBg: Color;
  focusText: Color;
  disabledText: Color;
  onGlyph: Glyph;
  offGlyph: Glyph;
}
export type ToggleView = ControlView<ToggleProps, ToggleState, ToggleStyle>;

export const toggle = defineControl<ToggleProps, ToggleState, ToggleStyle>({
  name: 'toggle',
  init: (props) => ({ value: props.defaultValue ?? false }),
  style: ({ colors, glyphs }) => ({
    text: colors.text,
    mark: colors.accent,
    hoverBg: colors.hover,
    focusText: colors.accent,
    disabledText: colors.disabled,
    onGlyph: glyphs.tick,
    offGlyph: glyphs.bullet,
  }),
  measure: (c) => ({ cols: measureText(c.props.label).cols + 2, rows: 1 }),
  focusable: () => true,
  paint(c, painter) {
    const { style } = c;
    const bg = c.hovered ? style.hoverBg : undefined;
    const text = c.disabled ? style.disabledText : c.focused ? style.focusText : style.text;
    painter.fill(0, 0, c.cols, 1, ' ', { bg });
    painter.put(0, 0, currentValue(c) ? style.onGlyph : style.offGlyph, { fg: c.disabled ? text : style.mark });
    painter.text(2, 0, c.props.label, { fg: text });
  },
  onPointer(c, event) {
    if (event.type === 'down') return event.button === 0;
    if (event.type === 'click') flipToggle(c);
  },
  onKey(c, event) {
    if (!isActivateKey(event)) return false;
    flipToggle(c);
    return true;
  },
});

export function flipToggle(c: ToggleView): void {
  changeValue(c, !currentValue(c));
}
