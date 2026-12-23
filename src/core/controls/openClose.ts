import type { FrameOptions } from '../animation/layerMotion';
import { closeLayer, openLayer } from '../animation/layerMotion';
import type { BorderStyle } from '../buffer/box';
import type { Color } from '../buffer/color';
import type { ControlView } from '../ui/control';

// The open and close animation of a floating control with an `open` prop. Put `openVisible` in `visible`, `openInert` in
// `inert`, `openChanged` in `changed` and `openLayerAdded` in `layerAdded`.

export interface OpenProps {
  /** Default true. */
  open?: boolean;
}
export interface OpenState {
  /** False once it has finished closing. */
  shown: boolean;
}
/** What the growing frame looks like. */
export interface FrameLook {
  frame: BorderStyle;
  border: Color;
  background: Color;
}

export function isOpen(props: OpenProps): boolean {
  return props.open ?? true;
}

export function openState(props: OpenProps): OpenState {
  return { shown: isOpen(props) };
}

export function openVisible(c: ControlView<OpenProps, OpenState>): boolean {
  return c.state.shown;
}

/** Its contents can't be seen while it closes, so they must not get keys either. */
export function openInert(c: ControlView<OpenProps, OpenState>): boolean {
  return !isOpen(c.props);
}

const motion = (c: ControlView<OpenProps, OpenState>, look: FrameLook): FrameOptions => ({
  border: look.frame,
  fg: look.border,
  bg: look.background,
  animator: c.ui?.animator,
  duration: c.theme.animations ? undefined : 0,
});

/** Start opening or closing when `open` has changed. */
export function openChanged(c: ControlView<OpenProps, OpenState>, previous: Readonly<OpenProps>, look: FrameLook): void {
  const open = isOpen(c.props);
  if (isOpen(previous) === open) return;
  const { ui, layer } = c;
  if (open) {
    c.setState({ shown: true });
    // Without a layer yet, `openLayerAdded` does it.
    if (ui && layer) openLayer(ui.layers, layer, motion(c, look));
  } else if (!ui || !layer) c.setState({ shown: false });
  else {
    closeLayer(ui.layers, layer, {
      ...motion(c, look),
      onEnd(end) {
        if (end === 'finished' || (end === 'cancelled' && !isOpen(c.props))) c.setState({ shown: false });
      },
    });
  }
}

export function openLayerAdded(c: ControlView<OpenProps, OpenState>, look: FrameLook): void {
  if (c.ui && c.layer) openLayer(c.ui.layers, c.layer, motion(c, look));
}
