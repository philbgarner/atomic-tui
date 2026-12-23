import type { CellPainter } from '../buffer/buffer';
import type { ControlDef, ControlView } from '../ui/control';

export interface DrawProps {
  /** Called to paint. It only draws; a new function repaints. */
  draw(painter: CellPainter, c: ControlView): void;
}

/** The host's own picture. Its size comes from `width` and `height`. */
export const draw: ControlDef<DrawProps> = {
  name: 'draw',
  covers: false,
  paint: (c, painter) => c.props.draw(painter, c),
};
