import type { CellPainter, CellStyle } from '../buffer/buffer';
import { TRANSPARENT, visibleColor, type Color } from '../buffer/color';
import type { GlyphArt } from '../glyphs/atlas';
import { measureText } from '../glyphs/codepoints';
import { defineControl, type ControlDef } from '../ui/control';
import type { Extent } from '../ui/layout';

/** Characters, on one or more lines, or what `atlas.registerArt` returned. */
export type IconSpec = string | GlyphArt;
export interface IconProps {
  icon: IconSpec;
}
export interface IconStyle {
  color: Color;
  background: Color;
}

export function iconLines(icon: IconSpec): readonly string[] {
  return typeof icon === 'string' ? icon.split(/\r\n|\r|\n/) : icon.lines;
}

export function iconSize(icon: IconSpec): Extent {
  return typeof icon === 'string' ? measureText(icon) : { cols: icon.cols, rows: icon.rows };
}

export function paintIcon(painter: CellPainter, x: number, y: number, icon: IconSpec, style: CellStyle): void {
  for (const [i, line] of iconLines(icon).entries()) painter.text(x, y + i, line, style);
}

/** A small picture made of glyphs. */
export const icon: ControlDef<IconProps, undefined, IconStyle> = defineControl<IconProps, undefined, IconStyle>({
  name: 'icon',
  covers: false,
  style: ({ colors }) => ({ color: colors.text, background: TRANSPARENT }),
  measure: (c) => iconSize(c.props.icon),
  paint(c, painter) {
    const bg = visibleColor(c.style.background);
    if (bg !== undefined) painter.fill(0, 0, c.cols, c.rows, ' ', { bg });
    paintIcon(painter, 0, 0, c.props.icon, { fg: c.style.color });
  },
});
