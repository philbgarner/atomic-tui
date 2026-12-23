import { StrictMode, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  LAYER_ORDER,
  defineControl,
  isActivateKey,
  measureText,
  type Color,
  type UiInput,
  type UiNode,
} from 'atomic-tui';
import { Column, Row, Text, TuiRoot, controlComponent, useInput, useShortcut } from 'atomic-tui/react';
import { FrameCount } from './FrameCount';
import { toggle } from './controls/toggle';

const SOLID = { background: '#0c0c0e', text: '#c0c0c0' };
const Toggle = controlComponent(toggle, { textProp: 'label' });

/** A demo-only button. The real one comes with the menus plan. */
const Button = controlComponent(
  defineControl<{ label: string; onClick: () => void }, undefined, { text: Color; bg: Color; hover: Color; pressed: Color; focus: Color }>({
    name: 'demoButton',
    style: ({ colors }) => ({
      text: colors.textStrong, bg: colors.surfaceRaised, hover: colors.hover, pressed: colors.pressed, focus: colors.accent,
    }),
    measure: (c) => ({ cols: measureText(c.props.label).cols + 4, rows: 1 }),
    focusable: () => true,
    paint(c, painter) {
      const { text, bg, hover, pressed, focus } = c.style;
      painter.fill(0, 0, c.cols, 1, ' ', { bg: c.pressed && c.hovered ? pressed : c.hovered ? hover : bg });
      painter.text(2, 0, c.props.label, { fg: c.focused ? focus : text });
    },
    onPointer(c, event) {
      if (event.type === 'down') return event.button === 0;
      if (event.type === 'click') c.props.onClick();
    },
    onKey(c, event) {
      if (!isActivateKey(event)) return false;
      c.props.onClick();
      return true;
    },
  }),
  { textProp: 'label' },
);

interface FrameStyle {
  frame: Color;
  title: Color;
  background: Color;
}

/** Only its frame, its first row and its children are drawn, but all of it belongs to the UI. */
const Panel = controlComponent(
  defineControl<{ onSteps: (cols: number, rows: number) => void }, undefined, FrameStyle>({
    name: 'demoInputPanel',
    layer: LAYER_ORDER.window,
    style: ({ colors }) => ({ frame: colors.border, title: colors.title, background: colors.surface }),
    content: () => ({ direction: 'column', gap: 1, insets: { top: 1, right: 2, bottom: 1, left: 2 } }),
    paint: (c, painter) => painter.box(0, 0, c.cols, c.rows, { border: 'single', fg: c.style.frame, bg: c.style.background }),
    onWheel(c, event) {
      c.props.onSteps(event.cols, event.rows);
      return true;
    },
  }),
);

/** Reports how far it is dragged, in cells. */
const Handle = controlComponent(
  defineControl<{ onDrag: (cols: number, rows: number) => void }, { col: number; row: number }, FrameStyle>({
    name: 'demoHandle',
    init: () => ({ col: 0, row: 0 }),
    style: ({ colors }) => ({ frame: colors.hover, title: colors.title, background: colors.surfaceRaised }),
    measure: () => ({ cols: 12, rows: 1 }),
    paint(c, painter) {
      painter.fill(0, 0, c.cols, 1, ' ', { bg: c.hovered || c.pressed ? c.style.frame : c.style.background });
      painter.text(1, 0, 'Drag me', { fg: c.style.title });
    },
    onPointer(c, { type, button, col, row }) {
      if (type === 'down' && button === 0) {
        c.setState({ col, row });
        return true;
      }
      if (type !== 'move' || !c.pressed) return;
      c.props.onDrag(col - c.state.col, row - c.state.row);
      c.setState({ col, row });
    },
  }),
);

interface PopupProps {
  open: boolean;
  title: string;
  closeOnOutside?: boolean;
  onClose: () => void;
}
/** A demo-only menu or dialog. */
const Popup = controlComponent(
  defineControl<PopupProps, undefined, FrameStyle>({
    name: 'demoPopup',
    layer: LAYER_ORDER.dialog,
    style: ({ colors }) => ({ frame: colors.border, title: colors.title, background: colors.surface }),
    visible: (c) => c.props.open,
    content: () => ({ direction: 'column', gap: 1, insets: { top: 2, right: 3, bottom: 1, left: 3 } }),
    paint(c, painter) {
      painter.box(0, 0, c.cols, c.rows, { border: 'double', fg: c.style.frame, bg: c.style.background, fill: ' ' });
      painter.text(2, 0, ` ${c.props.title} `, { fg: c.style.title });
    },
    modal: (c) => (c.props.open ? { dismissOnOutside: c.props.closeOnOutside, onDismiss: () => c.props.onClose() } : null),
  }),
);

function Block() {
  return (
    <Column>
      {['A', 'B', 'C'].map((row) => (
        <Row key={row} gap={2}>
          {[1, 2, 3].map((column) => (
            <Toggle key={column}>{`${row}${column}`}</Toggle>
          ))}
        </Row>
      ))}
    </Column>
  );
}

const nameOf = (node: UiNode | null): string => {
  if (!node) return 'nothing';
  const { label } = node.props as { label?: string };
  return label ? `${node.def.name} "${label}"` : node.def.name;
};
const describe = (input: UiInput): string =>
  `Hovered: ${nameOf(input.hovered)}\nFocused: ${nameOf(input.focused)}\nThe UI has the keyboard: ${input.hasKeyboard ? 'yes' : 'no'}`;

function Status({ steps }: { steps: string }) {
  const input = useInput();
  const subscribe = useCallback((listener: () => void) => input.subscribe(listener), [input]);
  const state = useSyncExternalStore(subscribe, () => describe(input));
  return <Text style={SOLID}>{`${state}\nWheel: ${steps}`}</Text>;
}

function Popups({ later }: { later: number }) {
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState(false);
  useShortcut('m', () => setMenu(true));
  useEffect(() => {
    if (later === 0) return;
    const timer = setTimeout(() => setDialog(true), 2000);
    return () => clearTimeout(timer);
  }, [later]);
  return (
    <>
      <Popup open={menu} title="Menu" at="center" closeOnOutside onClose={() => setMenu(false)}>
        <Text>A click outside closes it.</Text>
        <Toggle>Music</Toggle>
        <Toggle>Sound</Toggle>
        <Button onClick={() => setDialog(true)}>Open the dialog</Button>
        <Button onClick={() => setMenu(false)}>Close</Button>
      </Popup>
      <Popup open={dialog} title="Dialog" at="center" onClose={() => setDialog(false)}>
        <Text>A click outside does nothing.</Text>
        <Block />
        <Button onClick={() => setDialog(false)}>Close</Button>
      </Popup>
    </>
  );
}

const GAME_EVENTS = [
  'pointerenter', 'pointerleave', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick',
  'contextmenu', 'wheel', 'touchstart', 'touchmove', 'touchend',
];
const STEPS: ReadonlyMap<string, readonly [number, number]> = new Map([
  ['KeyW', [0, -1]], ['KeyA', [-1, 0]], ['KeyS', [0, 1]], ['KeyD', [1, 0]],
  ['ArrowUp', [0, -1]], ['ArrowLeft', [-1, 0]], ['ArrowDown', [0, 1]], ['ArrowRight', [1, 0]],
]);

/** Stands in for a game: it knows nothing of the UI and listens the ordinary way. */
function Game({ children }: { children: ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const [events, setEvents] = useState<readonly string[]>([]);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [player, setPlayer] = useState({ x: 300, y: 300 });

  useEffect(() => {
    const element = area.current!;
    const held = new Set<string>();
    let frame = 0;
    const log = (line: string) => setEvents((old) => [...old, line].slice(-12));
    const walk = () => {
      frame = 0;
      if (held.size === 0) return;
      const steps = [...held].map((code) => STEPS.get(code)!);
      setPlayer(({ x, y }) => ({
        x: x + 3 * steps.reduce((sum, [dx]) => sum + dx, 0),
        y: y + 3 * steps.reduce((sum, [, dy]) => sum + dy, 0),
      }));
      frame = requestAnimationFrame(walk);
    };
    const listening = new AbortController();
    const options = { signal: listening.signal };
    for (const type of GAME_EVENTS) element.addEventListener(type, () => log(type), { ...options, passive: true });
    element.addEventListener('pointermove', (event) => setCursor({ x: event.clientX, y: event.clientY }), options);
    element.addEventListener('pointerleave', () => setCursor(null), options);
    document.addEventListener('keydown', (event) => {
      if (!event.repeat) log(`keydown ${event.key}`);
      if (!STEPS.has(event.code)) return;
      held.add(event.code);
      if (frame === 0) frame = requestAnimationFrame(walk);
    }, options);
    document.addEventListener('keyup', (event) => {
      log(`keyup ${event.key}`);
      held.delete(event.code);
    }, options);
    window.addEventListener('blur', () => held.clear(), options);
    return () => {
      listening.abort();
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <div
        id="game"
        ref={area}
        style={{ position: 'absolute', inset: 0, background: cursor ? '#35573a' : '#26402a', cursor: 'crosshair', touchAction: 'none' }}
      >
        <div id="player" style={{ position: 'absolute', left: player.x, top: player.y, width: 24, height: 24, background: '#ffb000' }} />
        {cursor && (
          <div style={{ position: 'absolute', left: cursor.x - 12, top: cursor.y - 12, width: 24, height: 24, border: '1px solid #fff' }} />
        )}
        <pre id="events" style={{ position: 'absolute', right: 8, bottom: 8, margin: 0, width: 200, height: 230, color: '#fff', userSelect: 'none' }}>
          {`The game's events:\n${events.join('\n')}`}
        </pre>
      </div>
      {children}
    </div>
  );
}

/** Mouse, touch and keyboard, shared with a stand-in for a game. */
export function InputDemo() {
  const [place, setPlace] = useState({ x: 34, y: 8 });
  const [steps, setSteps] = useState('nothing yet');
  const [later, setLater] = useState(0);
  const [presses, setPresses] = useState(0);
  return (
    <StrictMode>
      <Game>
        <TuiRoot>
          <Column at="top-left">
            <Toggle>Sound</Toggle>
            <Toggle>Map</Toggle>
            <Toggle>Names</Toggle>
          </Column>
          <Column at="top-right" align="end">
            <Status steps={steps} />
          </Column>
          <Text at="bottom-left">{'WASD or arrows walk, M opens a menu.\nClick empty space: it belongs to the game.'}</Text>
          <Panel {...place} width={30} height={12} onSteps={(cols, rows) => setSteps(`${cols}, ${rows}`)}>
            <Handle onDrag={(cols, rows) => setPlace(({ x, y }) => ({ x: x + cols, y: y + rows }))} />
            <Block />
            <Button onClick={() => setLater(later + 1)}>Dialog in 2 s</Button>
          </Panel>
          <Popups later={later} />
        </TuiRoot>
        <div style={{ position: 'absolute', left: 240, top: 8, display: 'flex', gap: 6, font: '14px sans-serif', color: '#fff' }}>
          <button id="html" onClick={() => setPresses(presses + 1)}>HTML button: {presses}</button>
          <FrameCount />
        </div>
      </Game>
    </StrictMode>
  );
}
