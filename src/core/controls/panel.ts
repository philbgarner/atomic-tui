import type { BorderStyle } from '../buffer/box';
import type { Color } from '../buffer/color';
import type { RichText } from '../text/rich';
import { defineControl, type ControlDef } from '../ui/control';
import type { Align, ContentLayout } from '../ui/layout';
import { frameHeadingCols, paintFrame } from './frame';

export interface PanelProps {
  title?: RichText;
  /** Default true. False: the inside shows what is behind and lets the mouse through. */
  fill?: boolean;
  /** Empty rows between the children. */
  gap?: number;
  /** Empty cells inside the frame. */
  padding?: number;
  /** Of the children, across. Default `'stretch'`. */
  align?: Align;
}
export interface PanelStyle {
  frame: BorderStyle;
  border: Color;
  title: Color;
  background: Color;
}

/** The content of a framed control: a column inside the frame. */
export function framedColumn({ gap, padding = 0, align = 'stretch' }: Pick<PanelProps, 'gap' | 'padding' | 'align'>): ContentLayout {
  const edge = 1 + padding;
  return { direction: 'column', gap, align, insets: { top: edge, right: edge, bottom: edge, left: edge } };
}

/** A frame around a column of controls, in the flow. */
export const panel: ControlDef<PanelProps, undefined, PanelStyle> = defineControl<PanelProps, undefined, PanelStyle>({
  name: 'panel',
  // When filled it draws every cell, so all of it is the UI's anyway.
  covers: false,
  style: ({ frames, colors }) => ({
    frame: frames.group,
    border: colors.border,
    title: colors.title,
    background: colors.surface,
  }),
  measure: (c) => ({ cols: frameHeadingCols(c.props.title, false), rows: 2 }),
  content: (c) => framedColumn(c.props),
  paint: (c, painter) => paintFrame(painter, c.cols, c.rows, { ...c.style, heading: c.props.title, fill: c.props.fill }),
});
