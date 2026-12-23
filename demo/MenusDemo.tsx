import { StrictMode, useEffect, useRef, useState, type RefObject } from 'react';
import { createTheme, type ListItem, type UiNode } from 'atomic-tui';
import { Button, Column, Dialog, List, Menu, Row, Tab, Tabs, Text, TuiRoot, Window, useShortcut } from 'atomic-tui/react';
import { FrameCount } from './FrameCount';

const THEME = createTheme();
const STILL = createTheme({ animations: false });
const RED = { background: '#601810', hoverBg: '#802818', pressedBg: '#a03828', focusBg: '#e04830' };
const DIM = { text: '#787878' };

const FILES: readonly ListItem[] = Array.from({ length: 40 }, (_, i) => ({ id: `file${i + 1}`, label: `level-${i + 1}.map` }));
const ITEMS: readonly ListItem[] = [
  { id: 'new', label: 'New', hint: 'Ctrl+N' },
  { id: 'open', label: 'Open', items: [
    { id: 'recent', label: 'Recent files', items: FILES },
    { id: 'from', label: 'From', items: [{ id: 'disk', label: 'Disk' }, { id: 'tape', label: 'Tape' }] },
    { id: 'browse', label: 'Browse…' },
  ] },
  { id: 'line', separator: true },
  { id: 'save', label: 'Save', hint: 'Ctrl+S', glyph: '✓' },
  { id: 'print', label: 'Print', disabled: true },
  { id: 'quit', label: ['Quit ', { text: '(really)', fg: '#e04830' }] },
];
const BAG: readonly ListItem[] = [
  { id: 'sword', label: 'Rusty sword', hint: '3 kg' },
  { id: 'torch', label: 'Torch' },
  { id: 'line', separator: true },
  { id: 'key', label: 'Key (bound)', disabled: true },
  ...Array.from({ length: 12 }, (_, i) => ({ id: `gem${i}`, label: `Gem ${i + 1}` })),
];
const YES_NO = [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes' }];
const OK = [{ id: 'ok', label: 'OK' }];

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
type Open = (typeof CORNERS)[number] | 'center' | 'dialog' | 'second' | 'inner' | 'bright' | null;

function Controls({ say }: { say: (what: string) => void }) {
  const [menu, setMenu] = useState<Open>(null);
  const [dialogs, setDialogs] = useState<readonly Open[]>([]);
  const corners = [useRef<UiNode>(null), useRef<UiNode>(null), useRef<UiNode>(null), useRef<UiNode>(null)];
  const more = useRef<UiNode>(null);
  useShortcut('m', () => setMenu('center'));

  const show = (dialog: Open, open: boolean) =>
    setDialogs((old) => [...old.filter((other) => other !== dialog), ...(open ? [dialog] : [])]);
  const menuFor = (name: Open, anchor?: RefObject<UiNode | null>) => (
    <Menu
      open={menu === name} items={ITEMS} anchor={anchor}
      onSelect={(id) => say(`menu ${id}`)} onClose={() => setMenu(null)}
    />
  );

  return (
    <>
      {CORNERS.map((corner, i) => (
        <Button key={corner} ref={corners[i]} at={corner} onClick={() => setMenu(corner)}>Menu</Button>
      ))}
      {CORNERS.map((corner, i) => <Column key={corner}>{menuFor(corner, corners[i])}</Column>)}
      {menuFor('center')}

      <Column x={3} y={3} gap={1}>
        <Row gap={2}>
          <Button onClick={() => say('plain')}>Plain</Button>
          <Button disabled onClick={() => say('disabled')}>Disabled</Button>
        </Row>
        <Button shortcut="Ctrl+B" onClick={() => say('shortcut')}>Shortcut Ctrl+B</Button>
        <Button style={RED} onClick={() => say('red')}>Red</Button>
        <Button onClick={() => show('dialog', true)}>Dialog…</Button>
        <Button onClick={() => show('bright', true)}>Not dimmed…</Button>
        <Text style={DIM}>M opens a menu in the middle</Text>
      </Column>

      <Window title="Tabs" x={36} y={3} width={30} height={14}>
        <Tabs height="fill" onChange={(id) => say(`tab ${id}`)}>
          <Tab id="bag" label="Bag">
            <List items={BAG} height="fill" onActivate={(id) => say(`use ${id}`)} />
          </Tab>
          <Tab id="closed" label="Closed" disabled />
          <Tab id="map" label="Map" padding={1} gap={1}>
            <Text>Nothing has been drawn yet.</Text>
            <Button onClick={() => say('map')}>Draw</Button>
          </Tab>
        </Tabs>
      </Window>

      <Dialog
        title="Quit" open={dialogs.includes('dialog')} onClose={() => show('dialog', false)}
        message="Do you really want to quit? What you haven't saved is lost."
        buttons={YES_NO}
        onSelect={(id) => {
          say(`dialog ${id}`);
          if (id === 'yes') show('second', true);
          else show('dialog', false);
        }}
      >
        <Row><Button ref={more} onClick={() => setMenu('inner')}>More</Button></Row>
        {menuFor('inner', more)}
      </Dialog>
      <Dialog
        open={dialogs.includes('second')} onClose={() => show('second', false)} closeOnOutside
        message="Are you quite sure?" buttons={OK}
        onSelect={() => {
          say('second ok');
          show('second', false);
          show('dialog', false);
        }}
      />
      <Dialog
        title="Bright" open={dialogs.includes('bright')} onClose={() => show('bright', false)} dim={false}
        message="Nothing is dark behind this one." buttons={OK} onSelect={() => show('bright', false)}
      />
    </>
  );
}

/** Buttons, menus, lists, tabs and dialogs, over a stand-in for a game. */
export function MenusDemo() {
  const [seen, setSeen] = useState<readonly string[]>([]);
  const [said, setSaid] = useState<readonly string[]>([]);
  const [animated, setAnimated] = useState(true);
  const game = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = game.current!;
    const log = (what: string) => setSeen((old) => [...old, what].slice(-8));
    const click = (event: MouseEvent) => log(`click ${event.clientX}, ${event.clientY}`);
    const key = (event: KeyboardEvent) => log(`${event.type} ${event.key}`);
    element.addEventListener('click', click);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      element.removeEventListener('click', click);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    };
  }, []);

  return (
    <StrictMode>
      <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
        <div
          ref={game}
          style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(45deg, #26402a 0 24px, #2c4a31 24px 48px)' }}
        >
          <pre id="game" style={{ position: 'absolute', left: 60, bottom: 70, margin: 0, width: 190, height: 150, color: '#fff' }}>
            {`The game saw:\n${seen.join('\n')}`}
          </pre>
          <pre id="ui" style={{ position: 'absolute', left: 260, bottom: 70, margin: 0, width: 150, height: 150, color: '#fff' }}>
            {`The UI said:\n${said.join('\n')}`}
          </pre>
        </div>
        <TuiRoot theme={animated ? THEME : STILL}>
          <Controls say={(what) => setSaid((old) => [...old, what].slice(-8))} />
        </TuiRoot>
        <div style={{ position: 'absolute', left: 200, bottom: 6, display: 'flex', gap: 6, font: '14px sans-serif', color: '#fff' }}>
          <label>
            <input id="animations" type="checkbox" checked={animated} onChange={() => setAnimated(!animated)} /> animations
          </label>
          <FrameCount />
        </div>
      </div>
    </StrictMode>
  );
}
