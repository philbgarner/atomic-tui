import { StrictMode, useRef, useState, type ReactNode } from 'react';
import {
  LAYER_ORDER,
  closeLayer,
  createTheme,
  defaultTheme,
  defineControl,
  openLayer,
  wave,
  type AnimationEnd,
  type CellPainter,
  type Color,
  type ControlView,
  type UiNode,
} from 'atomic-tui';
import { Column, Draw, Row, Spacer, Text, TuiRoot, controlComponent, useGrid } from 'atomic-tui/react';
import { setInteraction } from '../src/core/ui/node';
import { FrameCount } from './FrameCount';
import { flipToggle, toggle, type ToggleView } from './controls/toggle';

const STRIPES = 'repeating-linear-gradient(45deg, #26402a 0 24px, #35573a 24px 48px)';
const WAVE = [wave];
const BLUE = { text: '#ffffff', background: '#000080' };
const LOUD = { mark: '#ff4040', text: '#ffffff', onGlyph: '■', offGlyph: '□' };

const blueColors = { surface: '#000080', text: '#ffffff', border: '#80ffff', title: '#ffff55', accent: '#55ff55', hover: '#0000c0' };
/** Outside render: a new theme repaints everything. */
const THEMES = {
  dark: { on: defaultTheme, off: createTheme({ animations: false }) },
  blue: {
    on: createTheme({ colors: blueColors, frames: { window: 'double' } }),
    off: createTheme({ colors: blueColors, frames: { window: 'double' }, animations: false }),
  },
};

const Toggle = controlComponent(toggle, { textProp: 'label' });

interface PanelProps {
  open: boolean;
  title: string;
}
interface PanelStyle {
  frame: Color;
  title: Color;
  background: Color;
}
type PanelView = ControlView<PanelProps, { shown: boolean }, PanelStyle>;

/** `shown` stays true until the closing animation is over. */
function animatePanel(c: PanelView, opening: boolean) {
  if (!c.ui || !c.layer) return;
  const options = {
    border: c.theme.frames.window,
    fg: c.style.frame,
    bg: c.style.background,
    animator: c.ui.animator,
    duration: c.theme.animations ? undefined : 0,
  };
  if (opening) {
    openLayer(c.ui.layers, c.layer, options);
    return;
  }
  closeLayer(c.ui.layers, c.layer, {
    ...options,
    onEnd(end: AnimationEnd) {
      if (end === 'finished' || (end === 'cancelled' && !c.props.open)) c.setState({ shown: false });
    },
  });
}

/** A floating panel that opens and closes with an animation. The real one comes with the windows plan. */
const Panel = controlComponent(
  defineControl<PanelProps, { shown: boolean }, PanelStyle>({
    name: 'demoPanel',
    layer: LAYER_ORDER.window,
    init: (props) => ({ shown: props.open }),
    style: ({ colors }) => ({ frame: colors.border, title: colors.title, background: colors.surface }),
    visible: (c) => c.state.shown,
    content: () => ({ direction: 'column', gap: 1, insets: { top: 2, right: 2, bottom: 1, left: 2 } }),
    paint(c, painter) {
      const { frame: fg, title, background: bg } = c.style;
      painter.box(0, 0, c.cols, c.rows, { border: c.theme.frames.window, fg, bg, fill: ' ' });
      painter.text(2, 0, ` ${c.props.title} `, { fg: title });
    },
    changed(c, previous) {
      if (previous.open === c.props.open) return;
      if (c.props.open) {
        c.setState({ shown: true });
        // Still there: it was closing.
        if (c.layer) animatePanel(c, true);
      } else if (c.layer) animatePanel(c, false);
      else c.setState({ shown: false });
    },
    layerAdded: (c) => animatePanel(c, true),
  }),
);

function drawPicture(painter: CellPainter) {
  const shades = ['░', '▒', '▓', '█'];
  painter.box(0, 0, painter.cols, painter.rows, { border: 'double', fg: '#ffb000', bg: '#0c0c0e', fill: ' ' });
  shades.forEach((shade, i) => painter.fill(1 + i * 3, 1, 3, painter.rows - 2, shade, { fg: '#4a9fd8' }));
}

function GridSize() {
  const { cols, rows, scale } = useGrid();
  return <Text style={BLUE}>{`Grid ${cols}x${rows}, ${scale} device pixels per font pixel`}</Text>;
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <label style={{ background: '#000', padding: '2px 6px' }}>
      <input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} /> {label}
    </label>
  );
}

function Corner({ at, children }: { at: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; children: ReactNode }) {
  return <Column at={at} align={at.endsWith('right') ? 'end' : 'start'}>{children}</Column>;
}

/** The React layer, with every control the core has so far. */
export function ReactDemo() {
  const [items, setItems] = useState([1, 2, 3, 4]);
  const nextItem = useRef(5);
  const [blue, setBlue] = useState(false);
  const [animated, setAnimated] = useState(true);
  const [minimum, setMinimum] = useState(false);
  const [waving, setWaving] = useState(true);
  const [open, setOpen] = useState(false);
  const [music, setMusic] = useState(true);
  const sound = useRef<UiNode>(null);
  const held = useRef<UiNode>(null);

  const theme = THEMES[blue ? 'blue' : 'dark'][animated ? 'on' : 'off'];
  const flip = (node: UiNode | null) => node && flipToggle(node.view as ToggleView);
  const interact = (key: 'hovered' | 'focused') => {
    if (sound.current) setInteraction(sound.current, { [key]: !sound.current.view[key] });
  };
  const shuffle = () => {
    const order = new Map(items.map((item) => [item, Math.random()]));
    setItems([...items].sort((a, b) => order.get(a)! - order.get(b)!));
  };
  const insert = () => {
    const item = nextItem.current++;
    setItems((old) => [...old.slice(0, 1), item, ...old.slice(1)]);
  };

  return (
    <StrictMode>
      <div style={{ position: 'relative', width: '100%', height: '100%', background: STRIPES }}>
        <TuiRoot theme={theme} minCols={minimum ? 80 : undefined} minRows={minimum ? 25 : undefined}>
          <Corner at="top-left">
            <GridSize />
            <Text>Top left</Text>
          </Corner>
          <Corner at="top-right">
            <Text>Top right</Text>
            <Draw width={14} height={4} draw={drawPicture} />
          </Corner>
          <Corner at="bottom-left">
            {items.map((item) => (
              <Text key={item}>{`Item ${item}`}</Text>
            ))}
            {/* The page's own buttons are below. */}
            <Text>{'Bottom left\n\n'}</Text>
          </Corner>
          <Corner at="bottom-right">
            <Text effects={waving ? WAVE : undefined}>~ waving text ~</Text>
            <Text>{'Bottom right\n\n'}</Text>
          </Corner>
          <Column at="center" width="50%" gap={1}>
            <Row width="fill">
              <Text style={BLUE}>Half</Text>
              <Spacer height={1} />
              <Text style={BLUE}>the width</Text>
            </Row>
            <Toggle ref={sound} defaultValue>Sound</Toggle>
            <Toggle ref={held} value={music} onChange={setMusic}>Music, held by the host</Toggle>
            <Toggle disabled>Disabled</Toggle>
            <Toggle style={LOUD} defaultValue>With a style</Toggle>
          </Column>
          <Panel open={open} title="Panel" minWidth={26}>
            <Text>A floating panel.</Text>
            <Toggle defaultValue>Keeps its state</Toggle>
          </Panel>
        </TuiRoot>
      </div>
      <div
        style={{
          position: 'fixed', left: 8, bottom: 8, display: 'flex', flexWrap: 'wrap', gap: 6, font: '14px sans-serif', color: '#fff',
        }}
      >
        <button onClick={shuffle}>Shuffle</button>
        <button onClick={insert}>Insert</button>
        <button onClick={() => setItems(items.slice(1))}>Remove first</button>
        <button onClick={() => flip(sound.current)}>Flip sound</button>
        <button onClick={() => flip(held.current)}>Flip music</button>
        <button onClick={() => interact('hovered')}>Hover sound</button>
        <button onClick={() => interact('focused')}>Focus sound</button>
        <button onClick={() => setOpen(!open)}>Open/close panel</button>
        <Check label="Blue theme" value={blue} onChange={setBlue} />
        <Check label="Animations" value={animated} onChange={setAnimated} />
        <Check label="At least 80x25" value={minimum} onChange={setMinimum} />
        <Check label="Wave" value={waving} onChange={setWaving} />
        <FrameCount />
      </div>
    </StrictMode>
  );
}
