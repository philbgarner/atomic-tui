import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  animations, closeLayer, createBuffer, createGlyphAtlas, createLayerStack, createLog, createRenderer, createTheme, crt, dissolve,
  fadeLayer, frames, glow, moveLayer, openLayer, revealText, steps, typeDuration, wave,
  type Animation, type CellPainter, type EffectHandle, type ListItem, type SlotRef,
} from 'atomic-tui';
import {
  Bar, Button, Checkbox, ColorPicker, Column, Dialog, Draw, Dropdown, ItemGrid, Label, List, Log, Menu, RadioGroup, Row, Scroll, Slider,
  Span, Tab, Tabs, Text, TextField, TuiRoot, Window, type Item,
} from 'atomic-tui/react';

// The scenes of the README's screenshots: `?showcase=<name>`. scripts/screenshots.mjs renders them, and calls `showcase`.

type Actions = Readonly<Record<string, () => void>>;
declare global {
  interface Window {
    showcase?: Actions;
  }
}

const COLS = 80;
const ROWS = 25;

/** Rooms and passages as [x, y, cols, rows], floor only. */
const FLOORS = [
  [3, 5, 19, 7], [28, 3, 16, 9], [52, 2, 24, 8], [6, 16, 22, 6], [38, 15, 14, 7], [60, 14, 16, 8],
  [22, 8, 6, 1], [44, 6, 8, 1], [14, 12, 1, 4], [28, 18, 10, 1], [44, 12, 1, 3], [52, 18, 8, 1], [66, 10, 1, 4],
];
const THINGS = [
  [36, 7, '☻', '#ffffff'], [41, 5, 'g', '#6abf40'], [32, 9, '!', '#4a9fd8'], [8, 8, '♠', '#3f7a35'], [12, 6, '♠', '#3f7a35'],
  [17, 10, '♠', '#3f7a35'], [57, 4, '$', '#ffd040'], [70, 7, '≡', '#a07040'], [44, 18, 'Ω', '#c0c0d0'], [68, 18, 'D', '#e04830'],
  [22, 8, '+', '#a07040'], [44, 6, '+', '#a07040'], [14, 12, '+', '#a07040'], [52, 18, '+', '#a07040'], [11, 19, '~', '#4a9fd8'],
  [12, 19, '~', '#4a9fd8'], [13, 19, '~', '#4a9fd8'], [12, 18, '~', '#4a9fd8'], [13, 20, '~', '#4a9fd8'],
] as const;

/** A dungeon map, in place of a game. */
function drawMap(painter: Pick<CellPainter, 'put'>) {
  const isFloor = (x: number, y: number) => FLOORS.some(([left, top, cols, rows]) => x >= left && x < left + cols && y >= top && y < top + rows);
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (isFloor(x, y)) painter.put(x, y, '·', { fg: '#4a4a40', bg: '#14140f' });
      else if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => isFloor(x + dx, y + dy)))) painter.put(x, y, '▒', { fg: '#5c5548', bg: '#26231d' });
    }
  }
  for (const [x, y, glyph, fg] of THINGS) painter.put(x, y, glyph, { fg, bg: '#14140f' });
}

const Dungeon = () => <Draw width={COLS} height={ROWS} draw={drawMap} passThrough />;

/** Gives the script the scene's actions. */
function useActions(actions: Actions) {
  useEffect(() => {
    window.showcase = actions;
  });
}

// ---- The HUD of a game

const RED = { fill: '#c03020' };
const BLUE = { fill: '#3060d0' };
const NONE = (count: number) => Array<null>(count).fill(null);
const BAG: readonly (Item | null)[] = [
  { id: 'sword', icon: '/', color: '#c0c0d0' },
  { id: 'potion', icon: '♥', color: '#e04830', count: 5 },
  { id: 'coins', icon: '$', color: '#ffd040', count: 1248 },
  { id: 'ring', icon: 'o', color: '#4a9fd8' },
  ...NONE(6),
];
const HOTBAR: readonly (Item | null)[] = [{ id: 'torch', icon: '♠', color: '#d04020' }, { id: 'arrows', icon: '↑', count: 20 }, ...NONE(4)];

function Hud() {
  const [hp, setHp] = useState(84);
  const [items, setItems] = useState({ bag: BAG, hotbar: HOTBAR });
  const [selected, setSelected] = useState<number | null>(0);
  const [log] = useState(() => {
    const created = createLog();
    created.add('You enter the old cellars.');
    created.add(['You find ', { text: '12 gold', fg: '#ffd040' }, '.']);
    created.add(['A ', { text: 'goblin', fg: '#6abf40' }, ' looks up from its supper.']);
    return created;
  });
  const hit = (damage: number) => {
    setHp((old) => old - damage);
    log.add(['The goblin hits you for ', { text: String(damage), fg: '#e04830' }, '.']);
  };
  useActions({
    hit: () => hit(23),
    hitHard: () => hit(38),
    heal: () => {
      setHp(100);
      log.add(['You drink a potion. ', { text: 'Much better', fg: '#6abf40' }, '.']);
    },
  });
  const move = (from: SlotRef, to: SlotRef) =>
    setItems((old) => {
      const next = { bag: [...old.bag], hotbar: [...old.hotbar] };
      const [a, b] = [next[from.grid as 'bag'], next[to.grid as 'bag']];
      [a[from.index], b[to.index]] = [b[to.index], a[from.index]];
      return next;
    });
  return (
    <>
      <Dungeon />
      <Column x={1} y={1}>
        <Bar label="HP" value={hp} max={100} width={26} style={RED} warnBelow={0.5} dangerBelow={0.25} />
        <Bar label="MP" value={31} max={40} width={26} style={BLUE} />
      </Column>
      <Window title="Bag" at="top-right" x={1} y={1}>
        <ItemGrid name="bag" items={items.bag} columns={5} rows={2} onMove={move} />
      </Window>
      <Window title="Messages" at="bottom-left" x={1} y={1} width={42} height={7}>
        <Log log={log} />
      </Window>
      <ItemGrid name="hotbar" items={items.hotbar} at="bottom-right" x={1} y={1} columns={6} rows={1} selected={selected} onSelect={setSelected} onMove={move} />
    </>
  );
}

// ---- Windows

function Windows() {
  const [open, setOpen] = useState(false);
  useActions({ open: () => setOpen(true) });
  return (
    <>
      <Dungeon />
      <Window title="A letter" open={open} onClose={() => setOpen(false)} resizable minWidth={20} x={6} y={3} width={34} height={11} padding={1}>
        <Scroll>
          <Text>
            <Span fg="#ffb000">Dear adventurer,</Span>{'\n\n'}drag this window by its title and resize it by its corner. The text wraps
            again to fit, and a <Span fg="#4a9fd8">scroll bar</Span> comes when there is <Span fg="#6abf40">too much of it</Span>.
            {'\n\n'}Everything here is a character in a grid: the frame, the bar and the map behind them.
          </Text>
        </Scroll>
      </Window>
    </>
  );
}

// ---- Menus and dialogs

const FILE: readonly ListItem[] = [
  { id: 'new', label: 'New game', hint: 'Ctrl+N' },
  { id: 'load', label: 'Load', items: [
    { id: 'a', label: 'The old cellars', hint: '2h 10m' }, { id: 'b', label: 'Bridge of sighs', hint: '5h 42m' }, { id: 'c', label: 'Autosave', hint: '5h 58m' },
  ] },
  { id: 'line', separator: true },
  { id: 'sound', label: 'Sound', glyph: '✓' },
  { id: 'cloud', label: 'Cloud saves', disabled: true },
  { id: 'quit', label: ['Quit ', { text: '(really)', fg: '#e04830' }] },
];
const SPELLS: readonly ListItem[] = [
  { id: 'ember', label: 'Ember', hint: '2 MP' }, { id: 'frost', label: 'Frost ray', hint: '4 MP' }, { id: 'mend', label: 'Mend flesh', hint: '6 MP' },
  { id: 'line', separator: true }, { id: 'storm', label: 'Call storm', hint: '18 MP', disabled: true },
];
const QUIT = [{ id: 'no', label: 'Stay' }, { id: 'yes', label: 'Leave' }];

function Menus() {
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  const [spell, setSpell] = useState<string | null>('frost');
  return (
    <>
      <Dungeon />
      <Window title="Spellbook" at="right" x={3} width={32} height={13}>
        <Tabs defaultValue="spells">
          <Tab id="spells" label="Spells"><List items={SPELLS} value={spell} onChange={setSpell} width="fill" /></Tab>
          <Tab id="lore" label="Lore"><Text>Nothing yet.</Text></Tab>
          <Tab id="notes" label="Notes"><Text>Nothing yet.</Text></Tab>
        </Tabs>
      </Window>
      <Button x={2} y={1} onClick={() => setMenu(true)}>Game</Button>
      <Menu
        open={menu} x={2} y={2} items={FILE} onClose={() => setMenu(false)}
        onSelect={(id) => setAsking(id === 'quit')}
      />
      <Dialog
        title="Leave?" open={asking} message="The goblin will tell everyone that you ran away." buttons={QUIT}
        onClose={() => setAsking(false)} onSelect={() => setAsking(false)}
      />
    </>
  );
}

// ---- Form inputs

const LEVELS = [{ id: 'easy', label: 'Easy' }, { id: 'normal', label: 'Normal' }, { id: 'hard', label: 'Hard' }];
const CLASSES = ['Ranger', 'Smuggler', 'Tide mage', 'Lamplighter'].map((label) => ({ id: label, label }));
const percent = (value: number) => `${value}%`;

function Forms() {
  const [color, setColor] = useState('#4a9fd8');
  return (
    <>
      <Dungeon />
      <Window title="New character" x={5} y={2} width={36} padding={1} gap={1}>
        <TextField defaultValue="Mira" width="fill" />
        <Dropdown items={CLASSES} defaultValue="Tide mage" width="fill" />
        <RadioGroup items={LEVELS} defaultValue="normal" direction="row" width="fill" />
        <Row gap={2}><Checkbox defaultValue>Tutorial</Checkbox><Checkbox>One life only</Checkbox></Row>
        <Column><Label>Volume</Label><Slider defaultValue={70} format={percent} width="fill" /></Column>
        <Row gap={1} alignSelf="end"><Button>Back</Button><Button>Begin</Button></Row>
      </Window>
      <Window title="Cloak" x={46} y={4} padding={1} gap={1}>
        <ColorPicker value={color} onChange={setColor} />
      </Window>
    </>
  );
}

// ---- Themes, side by side

const THEMES = [
  { name: 'Default', theme: createTheme() },
  {
    name: 'Blue', theme: createTheme({
      colors: {
        surface: '#0000a0', surfaceRaised: '#000070', text: '#ffffff', textDim: '#9090ff', border: '#80ffff', title: '#ffff55', accent: '#55ffff',
        accentText: '#000070', hover: '#0000d0', pressed: '#3030ff',
      },
      frames: { window: 'double' },
    }),
  },
  {
    name: 'Phosphor', theme: createTheme({
      colors: {
        surface: '#041004', surfaceRaised: '#0a240a', text: '#40d040', textDim: '#208020', textStrong: '#a0ffa0', border: '#208020', title: '#80ff80',
        accent: '#40ff40', accentText: '#041004', hover: '#0f300f', pressed: '#186018',
      },
      frames: { window: 'double' },
    }),
  },
];

function Themes() {
  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {THEMES.map(({ name, theme }) => (
        <div key={name} style={{ position: 'relative', flex: 1 }}>
          <TuiRoot theme={theme} scale={1}>
            <Window title={name} at="center" width={24} padding={1} gap={1}>
              <Text>The same window in another theme.</Text>
              <List items={SPELLS.slice(0, 3)} defaultValue="frost" width="fill" />
              <Checkbox defaultValue>Sound</Checkbox>
              <Slider defaultValue={60} width="fill" />
              <Button alignSelf="end">Done</Button>
            </Window>
          </TuiRoot>
        </div>
      ))}
    </div>
  );
}

// ---- Without React: the animator and the effects

const STORY = 'The door creaks open.\nSomething small and green\nlooks up from its supper.';
const FRAME = { fg: '#ffb000', bg: '#0c0c0e', border: 'double' } as const;

function animationScene(container: HTMLElement) {
  const stack = createLayerStack();
  const renderer = createRenderer({ container, layers: stack, atlas: createGlyphAtlas(), scale: 1 });
  const screen = createBuffer(COLS, ROWS);
  drawMap(screen);
  const map = stack.add(screen, { opacity: 0 });

  const page = createBuffer(34, 7);
  let shown = 0;
  const paint = () => {
    page.box(0, 0, 34, 7, { ...FRAME, fill: ' ' });
    revealText(STORY, shown).split('\n').forEach((line, row) => page.text(3, 2 + row, line, { fg: '#ffffff' }));
  };
  paint();
  const pane = stack.add(page, { x: 6, y: 13, order: 1, visible: false });

  const mark = createBuffer(3, 1);
  mark.text(0, 0, '─═►', { fg: '#ffd040' });
  const arrow = stack.add(mark, { x: 38, y: 7, order: 2, visible: false });

  const actions = {
    fadeIn: () => void fadeLayer(map, 1, { duration: 900 }),
    fadeOut: () => {
      void fadeLayer(map, 0, { duration: 900 });
      void fadeLayer(pane, 0, { duration: 900 });
    },
    open: () => void openLayer(stack, pane, { ...FRAME, duration: 300 }),
    type: () => {
      const task = () => paint();
      animations.play({
        duration: typeDuration(STORY),
        onUpdate(p) {
          shown = Math.round(p * STORY.length);
          frames.request(task, 'paint');
        },
      });
    },
    step: () => void moveLayer(pane, { x: 40 }, { duration: 700 }),
    glide: () => void moveLayer(pane, { x: 6 }, { duration: 700, glide: true }),
    dim: () => void fadeLayer(pane, 0.25, { duration: 500 }),
    undim: () => void fadeLayer(pane, 1, { duration: 500, ease: steps(4) }),
    shoot: () => {
      arrow.set({ visible: true });
      const flight: Animation = moveLayer(arrow, { x: 74 }, { duration: 900, glide: true });
      void flight.finished.then(() => arrow.set({ visible: false }));
    },
    close: () => void closeLayer(stack, pane, { ...FRAME, duration: 300 }),
  };
  return { actions, destroy: () => renderer.destroy() };
}

function effectScene(container: HTMLElement) {
  const stack = createLayerStack();
  const renderer = createRenderer({ container, layers: stack, atlas: createGlyphAtlas(), scale: 2 });
  const screen = createBuffer(40, 13);
  const caption = (name: string) => {
    screen.clear();
    screen.text(1, 11, name, { fg: '#ffb000' });
  };
  caption('no effect');
  stack.add(screen);
  const sign = createBuffer(26, 7);
  sign.box(0, 0, 26, 7, { border: 'double', fg: '#4a9fd8', bg: '#0c1420', fill: ' ' });
  sign.text(4, 2, 'THE DROWNED LAMP', { fg: '#ffffff' });
  sign.text(4, 4, '♥', { fg: '#ff5040' });
  sign.text(6, 4, 'ale, beds, rumours', { fg: '#ffd040' });
  const layer = stack.add(sign, { x: 7, y: 2, order: 1 });

  let current: EffectHandle | null = null;
  const show = (name: string, create: () => EffectHandle | null) => () => {
    current?.remove();
    current = create();
    caption(name);
  };
  const burn = show('dissolve', () => renderer.addEffect(dissolve, { layer }));
  const actions = {
    glow: show('glow', () => renderer.addEffect(glow, { layer }, { strength: 2, radius: 10 })),
    wave: show('wave', () => renderer.addEffect(wave, { layer }, { amplitude: 4, speed: 1 })),
    crt: show('crt', () => renderer.addEffect(crt, 'screen', { scanlines: 0.5, glow: 0.8 })),
    dissolve: () => {
      burn();
      const burning = current;
      animations.play({ duration: 1300, repeat: 2, alternate: true, onUpdate: (progress) => burning?.set({ progress }) });
    },
    none: show('no effect', () => null),
  };
  return { actions, destroy: () => renderer.destroy() };
}

function CoreScene({ create }: { create: (container: HTMLElement) => { actions: Actions; destroy(): void } }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!place.current) return;
    const scene = create(place.current);
    window.showcase = scene.actions;
    return () => scene.destroy();
  }, [create]);
  return <div ref={place} style={{ width: '100%', height: '100%' }} />;
}

const inRoot = (scene: ReactNode) => <TuiRoot scale={1}>{scene}</TuiRoot>;
const SCENES: Readonly<Record<string, () => ReactNode>> = {
  hud: () => inRoot(<Hud />),
  windows: () => inRoot(<Windows />),
  menus: () => inRoot(<Menus />),
  forms: () => inRoot(<Forms />),
  themes: () => <Themes />,
  animation: () => <CoreScene create={animationScene} />,
  effects: () => <CoreScene create={effectScene} />,
};

/** One scene, in the 720 x 400 pixels of the screenshots. */
export function Showcase({ name }: { name: string }) {
  const scene = SCENES[name] ?? SCENES.hud;
  return <div style={{ position: 'relative', width: COLS * 9, height: ROWS * 16, overflow: 'hidden', background: '#08080a' }}>{scene()}</div>;
}
