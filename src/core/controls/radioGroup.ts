import type { Glyph } from '../glyphs/codepoints';
import type { UiKeyEvent } from '../input/events';
import { nodeOrigin } from '../input/hit';
import { changeValue, currentValue, defineControl, type ControlDef, type ControlView } from '../ui/control';
import { choiceCols, choiceStyle, paintChoice, type ChoiceStyle } from './checkbox';
import type { ListItem } from './list';

export interface RadioGroupProps {
  /** Only `id`, `label` and `disabled` are used; separators are left out. */
  items: readonly ListItem[];
  /** The id of the chosen one; `''` for none. The host holds it. */
  value?: string;
  /** Or the control does, starting here. */
  defaultValue?: string;
  /** Default `'column'`. A row that is too wide goes on below. */
  direction?: 'row' | 'column';
  onChange?(id: string): void;
}
export interface RadioGroupState {
  value: string;
  /** The cell on the grid the pointer is at. Not the entry: the group can move under a pointer that rests. */
  pointer: { readonly col: number; readonly row: number } | null;
}
export interface RadioGroupStyle extends ChoiceStyle {
  bullet: Glyph;
}

type RadioView = ControlView<RadioGroupProps, RadioGroupState, RadioGroupStyle>;

/** Between entries in a row. */
const GAP = 2;

interface Entry {
  readonly item: ListItem;
  readonly x: number;
  readonly y: number;
  readonly cols: number;
}

/** Where each entry goes in a width. */
function entriesOf({ items, direction = 'column' }: Readonly<RadioGroupProps>, width: number): Entry[] {
  let [x, y] = [0, 0];
  return items
    .filter((item) => !item.separator)
    .map((item, i) => {
      const cols = choiceCols(item.label ?? '');
      if (i > 0 && (direction === 'column' || x + cols > width)) {
        x = 0;
        y++;
      }
      const entry = { item, x, y, cols: Math.min(cols, width) };
      x += cols + GAP;
      return entry;
    });
}

const firstEnabled = (entries: readonly Entry[]): number => entries.findIndex(({ item }) => !item.disabled);
const chosenIn = (c: RadioView, entries: readonly Entry[]): number =>
  entries.findIndex(({ item }) => item.id === currentValue<string>(c));
const entryAt = (entries: readonly Entry[], x: number, y: number): number =>
  entries.findIndex((entry) => y === entry.y && x >= entry.x && x < entry.x + entry.cols);

/** The group can be longer than the box it is in. */
function revealEntry(c: RadioView, entry: Entry | undefined): void {
  if (entry) c.ui?.input?.reveal(c.node, { x: entry.x, y: entry.y, cols: entry.cols, rows: 1 });
}

function choose(c: RadioView, index: number): void {
  const entry = entriesOf(c.props, c.cols)[index];
  // Before the host is told, which may throw.
  revealEntry(c, entry);
  changeValue<string>(c, entry.item.id);
}

function moveChoice(c: RadioView, { key }: UiKeyEvent): boolean {
  const column = (c.props.direction ?? 'column') === 'column';
  const step = new Map(column ? [['ArrowUp', -1], ['ArrowDown', 1]] : [['ArrowLeft', -1], ['ArrowRight', 1]]).get(key);
  if (step === undefined && key !== ' ') return false;
  const entries = entriesOf(c.props, c.cols);
  const chosen = chosenIn(c, entries);
  if (chosen < 0) {
    const first = firstEnabled(entries);
    if (first >= 0) choose(c, first);
    return true;
  }
  if (step === undefined) return true;
  let next = chosen + step;
  while (entries[next]?.item.disabled) next += step;
  if (!entries[next]) return false;
  choose(c, next);
  return true;
}

/** One of several: `(•) Easy  ( ) Hard`. */
export const radioGroup: ControlDef<RadioGroupProps, RadioGroupState, RadioGroupStyle> = defineControl<
  RadioGroupProps,
  RadioGroupState,
  RadioGroupStyle
>({
  name: 'radioGroup',
  init: ({ defaultValue = '' }) => ({ value: defaultValue, pointer: null }),
  style: (theme) => ({ ...choiceStyle(theme), bullet: theme.glyphs.bullet }),
  measure(c, maxCols) {
    const entries = entriesOf(c.props, maxCols);
    return {
      cols: entries.reduce((most, { x, cols }) => Math.max(most, x + cols), 0),
      rows: (entries.at(-1)?.y ?? -1) + 1,
    };
  },
  paint(c, painter) {
    const { style, state } = c;
    const origin = nodeOrigin(c.node);
    const entries = entriesOf(c.props, c.cols);
    const chosen = chosenIn(c, entries);
    const cursor = chosen < 0 ? firstEnabled(entries) : chosen;
    const hover = state.pointer ? entryAt(entries, state.pointer.col - origin.x, state.pointer.row - origin.y) : -1;
    for (const [i, entry] of entries.entries()) {
      const disabled = c.disabled || entry.item.disabled === true;
      paintChoice(painter, entry, {
        brackets: '()',
        mark: i === chosen ? style.bullet : null,
        label: entry.item.label ?? '',
        style,
        focused: c.focused && i === cursor,
        hovered: c.hovered && hover === i && !disabled,
        disabled,
      });
    }
  },
  focusable: (c) => c.cols > 0 && c.rows > 0 && c.props.items.some((item) => !item.separator && !item.disabled),
  onPointer(c, event) {
    switch (event.type) {
      case 'down':
        return event.button === 0;
      case 'enter':
      case 'move':
        c.setState({ pointer: { col: event.col, row: event.row } });
        return false;
      case 'leave':
        c.setState({ pointer: null });
        return false;
      case 'click': {
        const entries = entriesOf(c.props, c.cols);
        const at = entryAt(entries, event.x, event.y);
        if (at >= 0 && !entries[at].item.disabled) choose(c, at);
        return false;
      }
      default:
        return false;
    }
  },
  onFocus(c, byPress) {
    if (byPress) return;
    const entries = entriesOf(c.props, c.cols);
    const chosen = chosenIn(c, entries);
    revealEntry(c, entries[chosen < 0 ? firstEnabled(entries) : chosen]);
  },
  onKey(c, event) {
    if (event.shift || event.ctrl || event.alt || event.meta) return false;
    return moveChoice(c, event);
  },
});
