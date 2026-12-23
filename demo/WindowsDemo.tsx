import { StrictMode, useEffect, useRef, useState } from 'react';
import { createLog, createTheme, wave } from 'atomic-tui';
import { Column, Label, Log, Panel, Scroll, Span, Text, TuiRoot, Window, controlComponent } from 'atomic-tui/react';
import { FrameCount } from './FrameCount';
import { toggle } from './controls/toggle';

const Toggle = controlComponent(toggle, { textProp: 'label' });
const THEME = createTheme();
const STILL = createTheme({ animations: false });
const WAVING = [wave];
const FOOTER = { text: '#787878' };
const NAMES = ['notes', 'bag', 'options', 'log', 'inner'] as const;
type Name = (typeof NAMES)[number];

const messages = createLog();
const LINES = [
  'You hit the training dummy.',
  ['The dummy hits you for ', { text: '3', fg: '#e04830' }, '.'],
  'A door opens somewhere far away, and you hear something heavy being dragged across the floor.',
  ['You find ', { text: '12 gold', fg: '#ffb000' }, '.'],
] as const;
let added = 0;
const addMessage = () => void messages.add(LINES[added++ % LINES.length]);
addMessage();
addMessage();

function Notes() {
  return (
    <Scroll>
      <Text>
        This window can be <Span fg="#ffb000">dragged by its title</Span> and resized by its amber corner. Its text wraps
        between words, and a word that is much too long, such as{' '}
        <Span fg="#4a9fd8">Donaudampfschifffahrtsgesellschaftskapitän</Span>, is cut.
      </Text>
      <Text>
        {'\n'}Colours go on <Span fg="#0c0c0e" bg="#ffb000">across a line break when the marked part is long enough for one</Span>, and a
        blank line stays.{'\n\n'}The <Span fg="#6abf40">wheel</Span>, the bar and, once the window has the keyboard, the arrow keys
        scroll it.{'\n\n'}This is the last line.
      </Text>
    </Scroll>
  );
}

/** Windows, panels, text and a message log, over a stand-in for a game. */
export function WindowsDemo() {
  const [open, setOpen] = useState<ReadonlySet<Name>>(() => new Set(NAMES));
  const [clicks, setClicks] = useState<readonly string[]>([]);
  const [animated, setAnimated] = useState(true);
  const [everySecond, setEverySecond] = useState(false);
  const [report, setReport] = useState('Not moved yet');
  const game = useRef<HTMLDivElement>(null);
  const show = (name: Name, value: boolean) =>
    setOpen((old) => new Set(NAMES.filter((other) => (other === name ? value : old.has(other)))));

  useEffect(() => {
    if (!everySecond) return;
    const timer = setInterval(addMessage, 1000);
    return () => clearInterval(timer);
  }, [everySecond]);
  useEffect(() => {
    const element = game.current!;
    const click = (event: MouseEvent) => setClicks((old) => [...old, `click ${event.clientX}, ${event.clientY}`].slice(-5));
    element.addEventListener('click', click);
    return () => element.removeEventListener('click', click);
  }, []);

  return (
    <StrictMode>
      <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
        <div
          ref={game}
          style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(45deg, #26402a 0 24px, #2c4a31 24px 48px)' }}
        >
          <pre id="clicks" style={{ position: 'absolute', right: 8, bottom: 40, margin: 0, width: 160, height: 110, color: '#fff' }}>
            {`The game's clicks:\n${clicks.join('\n')}`}
          </pre>
        </div>
        <TuiRoot theme={animated ? THEME : STILL}>
          <Column at="top-right" y={1} gap={1} width={20}>
            <Panel title="See-through" fill={false} width={20} height={7} />
            <Panel title="Filled" width={20}>
              <Label>A label that is far too long</Label>
              <Label align="right">right</Label>
              <Text align="center">{report}</Text>
            </Panel>
          </Column>
          <Window
            title="Notes" open={open.has('notes')} onClose={() => show('notes', false)} resizable minWidth={20} x={2} y={3} width={34} height={12}
            onMove={(x, y) => setReport(`Moved to ${x}, ${y}`)} onResize={(cols, rows) => setReport(`Now ${cols} x ${rows}`)}
          >
            <Notes />
            <Text effects={WAVING}>~ This line waves ~</Text>
            <Label style={FOOTER}>The footer stays here</Label>
          </Window>
          <Window title="Bag" open={open.has('bag')} onClose={() => show('bag', false)} x={24} y={12} padding={1}>
            <Toggle>Rusty sword</Toggle>
            <Toggle>Torch</Toggle>
            <Toggle disabled>Empty (disabled)</Toggle>
            <Window title="Inner" open={open.has('inner')} onClose={() => show('inner', false)} x={44} y={13} width={16} height={5}>
              <Text>Inside Bag</Text>
              <Toggle>Shine</Toggle>
            </Window>
          </Window>
          <Window title="Fixed" open={open.has('options')} onClose={() => show('options', false)} draggable={false} x={37} height={11}>
            <Scroll>
              {Array.from({ length: 60 }, (_, i) => <Toggle key={i}>{`Option ${i + 1}`}</Toggle>)}
            </Scroll>
          </Window>
          <Window title="Messages" open={open.has('log')} onClose={() => show('log', false)} resizable x={2} y={17} width={40} height={7}>
            <Log log={messages} />
          </Window>
        </TuiRoot>
        <div style={{ position: 'absolute', left: 8, bottom: 6, display: 'flex', gap: 6, font: '14px sans-serif', color: '#fff' }}>
          {NAMES.map((name) => (
            <button key={name} id={name} disabled={open.has(name)} onClick={() => show(name, true)}>Open {name}</button>
          ))}
          <button id="add" onClick={addMessage}>Add a message</button>
          <button id="add20" onClick={() => { for (let i = 0; i < 20; i++) addMessage(); }}>Add 20</button>
          <button id="clear" onClick={() => messages.clear()}>Clear</button>
          <label>
            <input id="second" type="checkbox" checked={everySecond} onChange={() => setEverySecond(!everySecond)} /> one every second
          </label>
          <label>
            <input id="animations" type="checkbox" checked={animated} onChange={() => setAnimated(!animated)} /> animations
          </label>
          <FrameCount />
        </div>
      </div>
    </StrictMode>
  );
}
