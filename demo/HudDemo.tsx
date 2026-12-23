import { StrictMode, useEffect, useRef, useState } from 'react';
import { createGlyphAtlas, createTheme, type CellRect, type GlyphAtlas } from 'atomic-tui';
import {
  Bar, Button, Column, Dialog, Icon, ItemGrid, Menu, Row, Scroll, Text, Tooltip, TuiRoot, Window, useShortcut,
  type Item, type SlotRef,
} from 'atomic-tui/react';
import { FrameCount } from './FrameCount';

const THEME = createTheme();
const STILL = createTheme({ animations: false });
const RED = { fill: '#c03020' };
const BLUE = { fill: '#3060d0' };

/** A 4 x 2 cell gem, drawn here pixel by pixel. */
function drawGem(): ImageData {
  const [width, height] = [36, 32];
  const image = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [dx, dy] = [Math.abs(x - 17.5) / 16, Math.abs(y - 15.5) / 14];
      if (dx + dy > 1) continue;
      const light = 90 + Math.round(120 * (1 - dy)) + (x + y < 33 ? 40 : 0);
      image.data.set([30, light, Math.min(255, light + 40), 255], (y * width + x) * 4);
    }
  }
  return image;
}

type Items = Readonly<Record<'hotbar' | 'bag' | 'altar' | 'chest', readonly (Item | null)[]>>;

function startItems(atlas: GlyphAtlas): Items {
  const gem = atlas.art('gem') ?? atlas.registerArt('gem', drawGem());
  return {
    hotbar: [{ id: 'torch', icon: '♠', color: '#ffb000', tooltip: 'Torch' }, null, null, null, null, null, null, null],
    bag: [
      { id: 'sword', icon: '/\\\n\\/', color: '#c0c0d0', tooltip: ['Rusty sword\n', { text: '3 to 5 damage', fg: '#e04830' }] },
      { id: 'potion', icon: '♥', color: '#e04830', count: 5, tooltip: 'Healing potion. Gives back 15 points, but not above the maximum.' },
      { id: 'coins', icon: '$', color: '#ffd040', count: 12480, tooltip: '12480 gold' },
      { id: 'bound', icon: '♦', disabled: true, tooltip: 'Bound to you' },
      { id: 'gem', icon: gem, tooltip: 'A gem for the altar' },
      ...Array<null>(10).fill(null),
    ],
    altar: [null],
    chest: [{ id: 'arrows', icon: '↑', count: 20, tooltip: 'Arrows' }, null, null, null, null, null],
  };
}

/** Selects a slot of the hotbar from the keyboard. */
function SlotKey({ slot, onPress }: { slot: number; onPress: (slot: number) => void }) {
  useShortcut(String(slot + 1), () => onPress(slot));
  return null;
}

const isGrid = (name: string): name is keyof Items => ['hotbar', 'bag', 'altar', 'chest'].includes(name);

/** The items of the two slots change places, in the same grid or in two. */
function swap(items: Items, from: SlotRef, to: SlotRef): Items {
  if (!isGrid(from.grid) || !isGrid(to.grid)) return items;
  const moved = items[from.grid][from.index] ?? null;
  const other = items[to.grid][to.index] ?? null;
  const put = (all: Items, name: keyof Items, index: number, item: Item | null): Items => ({
    ...all, [name]: all[name].map((old, i) => (i === index ? item : old)),
  });
  return put(put(items, from.grid, from.index, other), to.grid, to.index, moved);
}

interface HudProps {
  atlas: GlyphAtlas;
  hp: number;
  max: number;
  say: (what: string) => void;
}

function Hud({ atlas, hp, max, say }: HudProps) {
  const [items, setItems] = useState(() => startItems(atlas));
  const [selected, setSelected] = useState<number | null>(0);
  const [bagOpen, setBagOpen] = useState(true);
  const [chestOpen, setChestOpen] = useState(false);
  const [menu, setMenu] = useState<{ slot: SlotRef; area: CellRect } | null>(null);
  useShortcut('b', () => setBagOpen(!bagOpen));

  const refOf = ({ grid, index }: SlotRef) => `${grid} ${index}`;
  const grid = (name: keyof Items) => ({
    name,
    items: items[name],
    onMove: (from: SlotRef, to: SlotRef) => {
      say(`move ${refOf(from)} > ${refOf(to)}`);
      setItems((old) => swap(old, from, to));
    },
    onActivate: (index: number, item: Item) => say(`use ${item.id} ${name} ${index}`),
    onContext: (slot: SlotRef, item: Item | null, area: CellRect) => {
      say(`context ${refOf(slot)}`);
      if (item) setMenu({ slot, area });
    },
  });

  return (
    <>
      <Column x={2} y={1} gap={1}>
        <Bar label="HP" value={hp} max={max} width={30} style={RED} warnBelow={0.5} dangerBelow={0.2} />
        <Bar label="MP" value={hp / 2} max={max / 2} width={30} style={BLUE} />
        <Row gap={3}>
          <Bar direction="up" label="AIR" value={hp} max={max} thickness={2} showValue={false} />
          <Bar direction="up" value={hp} max={max} height={6} style={BLUE} />
          <Icon icon={'/\\\n\\/'} style={{ color: '#ffb000' }} />
          <Tooltip text={['Opens a chest. ', { text: 'It is a dialog', fg: '#ffb000' }, ', so it blocks the rest.']}>
            <Button onClick={() => setChestOpen(true)}>Chest…</Button>
          </Tooltip>
        </Row>
      </Column>

      <Window title="Bag" open={bagOpen} onClose={() => setBagOpen(false)} x={38} y={2} width={28} height={13} resizable>
        <Scroll>
          <ItemGrid {...grid('bag')} columns={5} rows={3} disabledSlots={[14]} onSelect={(index) => say(`select bag ${index}`)} />
          <Text>The altar takes only the gem:</Text>
          <ItemGrid
            {...grid('altar')} columns={1} rows={1}
            canDrop={(_from, _index, item) => item.id === 'gem'}
          />
        </Scroll>
      </Window>

      <ItemGrid
        {...grid('hotbar')} at="bottom" y={1} columns={8} rows={1}
        selected={selected} onSelect={(index) => {
          say(`select hotbar ${index}`);
          setSelected(index);
        }}
      />

      {items.hotbar.map((_, slot) => <SlotKey key={slot} slot={slot} onPress={setSelected} />)}

      <Dialog title="Chest" open={chestOpen} onClose={() => setChestOpen(false)} buttons={[{ id: 'ok', label: 'Done' }]} onSelect={() => setChestOpen(false)}>
        <ItemGrid {...grid('chest')} columns={3} rows={2} />
      </Dialog>
      <Menu
        open={menu !== null} anchor={menu?.area} items={[{ id: 'use', label: 'Use' }, { id: 'drop', label: 'Drop' }]}
        onSelect={(id) => say(`menu ${id} ${menu ? refOf(menu.slot) : ''}`)} onClose={() => setMenu(null)}
      />
    </>
  );
}

const CHANGES = [-7, -30, 15, 100, -100] as const;

/** Bars, item grids and tooltips, over a stand-in for a game. */
export function HudDemo() {
  const [atlas] = useState(() => createGlyphAtlas());
  const [seen, setSeen] = useState<readonly string[]>([]);
  const [said, setSaid] = useState<readonly string[]>([]);
  const [hp, setHp] = useState(100);
  const [max, setMax] = useState(100);
  const [animated, setAnimated] = useState(true);
  const game = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const listening = new AbortController();
    const options = { signal: listening.signal };
    const log = (what: string) => setSeen((old) => [...old, what].slice(-8));
    for (const type of ['pointerdown', 'click', 'contextmenu'] as const) {
      game.current!.addEventListener(type, () => log(type), options);
    }
    window.addEventListener('keydown', (event) => !event.repeat && log(`keydown ${event.key}`), options);
    window.addEventListener('keyup', (event) => log(`keyup ${event.key}`), options);
    return () => listening.abort();
  }, []);

  return (
    <StrictMode>
      <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
        <div
          ref={game}
          style={{ position: 'absolute', inset: 0, touchAction: 'none', background: 'repeating-linear-gradient(45deg, #26402a 0 24px, #2c4a31 24px 48px)' }}
        >
          <pre id="game" style={{ position: 'absolute', left: 40, bottom: 110, margin: 0, width: 190, height: 150, color: '#fff', userSelect: 'none' }}>
            {`The game saw:\n${seen.join('\n')}`}
          </pre>
          <pre id="ui" style={{ position: 'absolute', left: 240, bottom: 110, margin: 0, width: 260, height: 150, color: '#fff', userSelect: 'none' }}>
            {`The UI said (B opens the bag):\n${said.join('\n')}`}
          </pre>
        </div>
        <TuiRoot theme={animated ? THEME : STILL} atlas={atlas}>
          <Hud atlas={atlas} hp={hp} max={max} say={(what) => setSaid((old) => [...old, what].slice(-8))} />
        </TuiRoot>
        <div style={{ position: 'absolute', left: 8, bottom: 2, display: 'flex', gap: 6, font: '14px sans-serif', color: '#fff' }}>
          {CHANGES.map((change) => (
            <button key={change} id={`hp${change}`} onClick={() => setHp((old) => Math.min(max, Math.max(0, old + change)))}>
              {change === 100 ? 'Full' : change === -100 ? 'Empty' : change > 0 ? `+${change}` : change}
            </button>
          ))}
          <button id="max" onClick={() => setMax(max === 100 ? 200 : 100)}>Max {max}</button>
          <label>
            <input id="animations" type="checkbox" checked={animated} onChange={() => setAnimated(!animated)} /> animations
          </label>
          <FrameCount />
        </div>
      </div>
    </StrictMode>
  );
}
