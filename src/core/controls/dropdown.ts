import type { CellPainter } from '../buffer/buffer';
import { visibleColor, type Color } from '../buffer/color';
import type { Glyph } from '../glyphs/codepoints';
import { isActivateKey } from '../input/events';
import { plainText, type RichText, type TextLine } from '../text/rich';
import { lineCols, paintLine, truncateLine, wrapText } from '../text/wrap';
import type { Theme } from '../theme/theme';
import { changeValue, currentValue, defineControl, type ControlDef, type ControlView } from '../ui/control';
import { part } from '../ui/parts';
import { list, type ListItem } from './list';
import { popupParts } from './popupPanel';

export interface DropdownProps {
  items: readonly ListItem[];
  /** The id of the chosen item; `''` for none. The host holds it. */
  value?: string;
  /** Or the control does, starting here. */
  defaultValue?: string;
  /** Shown when nothing is chosen. */
  placeholder?: string;
  /** The most items shown at once. Default 8. */
  maxRows?: number;
  onChange?(id: string): void;
}
export interface DropdownState {
  value: string;
  open: boolean;
}
export interface DropdownStyle {
  text: Color;
  background: Color;
  hover: Color;
  focusText: Color;
  placeholder: Color;
  disabledText: Color;
  arrow: Glyph;
}

type DropdownView = ControlView<DropdownProps, DropdownState, DropdownStyle>;

export function dropdownStyle({ colors, glyphs }: Theme): DropdownStyle {
  return {
    text: colors.text,
    background: colors.surfaceRaised,
    hover: colors.hover,
    focusText: colors.accent,
    placeholder: colors.textDim,
    disabledText: colors.disabled,
    arrow: glyphs.down,
  };
}

/** What a control with a popup looks like while it is closed. Returns the colour for its text. */
export function paintClosed(painter: CellPainter, c: ControlView<object, unknown, Omit<DropdownStyle, 'placeholder'>>): Color {
  const { cols, style, disabled } = c;
  painter.fill(0, 0, cols, 1, ' ', { bg: visibleColor(c.hovered ? style.hover : style.background) });
  const fg = disabled ? style.disabledText : c.focused ? style.focusText : style.text;
  painter.put(cols - 1, 0, style.arrow, { fg });
  return fg;
}

const lineOf = (label: RichText | undefined): TextLine => wrapText(label ?? '', Infinity)[0];
const chosenIn = (c: DropdownView): ListItem | undefined =>
  c.props.items.find((item) => item.id === currentValue<string>(c) && !item.separator);

function choose(c: DropdownView, id: string): void {
  // Another key can come before the list is gone.
  if (!c.state.open) return;
  c.setState({ open: false });
  changeValue<string>(c, id);
}

function openList(c: DropdownView): void {
  if (c.props.items.length > 0) c.setState({ open: true });
}

/** `label ▼`, with a list that opens from it. */
export const dropdown: ControlDef<DropdownProps, DropdownState, DropdownStyle> = defineControl<
  DropdownProps,
  DropdownState,
  DropdownStyle
>({
  name: 'dropdown',
  init: ({ defaultValue = '' }) => ({ value: defaultValue, open: false }),
  style: dropdownStyle,
  measure({ props: { items, placeholder } }) {
    const labels = [placeholder, ...items.filter((item) => !item.separator).map((item) => item.label)];
    return { cols: 3 + labels.reduce<number>((most, label) => Math.max(most, lineCols(lineOf(label))), 0), rows: 1 };
  },
  parts: (c) =>
    popupParts(c, () => ({
      anchor: c.node,
      minCols: c.cols,
      maxHeight: Math.max(1, Math.floor(c.props.maxRows ?? 8)) + 2,
      onDismiss: () => c.setState({ open: false }),
      specs: [
        part('list', list, {
          items: c.props.items,
          // Not `value`, or the highlight couldn't move.
          defaultValue: chosenIn(c)?.id,
          hoverSelects: true,
          activateOnClick: true,
          onActivate: (id) => choose(c, id),
        }),
      ],
    })),
  paint(c, painter) {
    const fg = paintClosed(painter, c);
    const chosen = chosenIn(c);
    const label = chosen?.label ?? (chosen ? '' : c.props.placeholder);
    const plain = c.disabled || c.focused || !chosen;
    const line = truncateLine(plain ? lineOf(plainText(label ?? '')) : lineOf(label), c.cols - 3);
    paintLine(painter, 1, 0, line, { fg: chosen || c.disabled || c.focused ? fg : c.style.placeholder });
  },
  focusable: (c) => c.cols > 0 && c.rows > 0,
  onPointer(c, event) {
    // Events from the list come through here too.
    if (event.target !== c.node) return false;
    if (event.type === 'down') return event.button === 0;
    if (event.type === 'click') openList(c);
    return false;
  },
  onKey(c, event) {
    if (!c.focused || !isActivateKey(event)) return false;
    openList(c);
    return true;
  },
});
