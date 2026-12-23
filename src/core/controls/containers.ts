import { defineControl, type ControlDef } from '../ui/control';
import type { Align, Insets } from '../ui/layout';

export interface GroupProps {
  /** Empty cells between the children. */
  gap?: number;
  /** Empty cells inside all four edges. */
  padding?: number;
  /** Across the direction. Default `'start'`. */
  align?: Align;
  /** Along the direction, when there is room left. Default `'start'`. */
  justify?: 'start' | 'center' | 'end';
}

const allSides = (padding = 0): Insets => ({ top: padding, right: padding, bottom: padding, left: padding });

const group = (direction: 'row' | 'column'): ControlDef<GroupProps> =>
  defineControl<GroupProps, unknown>({
    name: direction,
    covers: false,
    content: ({ props: { gap, padding, align, justify } }) => ({
      direction, gap, align, justify, insets: allSides(padding),
    }),
  });

/** Children side by side. */
export const row: ControlDef<GroupProps> = group('row');

/** Children below each other. */
export const column: ControlDef<GroupProps> = group('column');

/** Children over each other. */
export const stack: ControlDef<{ padding?: number }> = {
  name: 'stack',
  covers: false,
  content: ({ props }) => ({ direction: 'stack', insets: allSides(props.padding) }),
};

/** Takes the space that is left in a row or column. */
export const spacer: ControlDef = {
  name: 'spacer',
  covers: false,
  defaults: { width: 'fill', height: 'fill' },
};
