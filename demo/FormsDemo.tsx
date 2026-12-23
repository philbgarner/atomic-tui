import { StrictMode, useCallback, useEffect, useState } from 'react';
import {
  Button, Checkbox, ColorPicker, Column, Dialog, Dropdown, Label, RadioGroup, Row, Scroll, Slider, Span, TextArea, TextField,
  TuiRoot, Window,
} from 'atomic-tui/react';
import { FrameCount } from './FrameCount';

const LEVELS = [{ id: 'easy', label: 'Easy' }, { id: 'normal', label: 'Normal' }, { id: 'hard', label: 'Hard' }];
const SIZES = [{ id: 's', label: 'Small' }, { id: 'm', label: 'Medium', disabled: true }, { id: 'l', label: 'Large' }];
const TOWNS = Array.from({ length: 20 }, (_, i) => ({ id: `town${i + 1}`, label: `Town ${i + 1}` }));
const STORY = 'A few words that are long enough to go on over several rows.\n\nAnd a second paragraph.';
const percent = (value: number) => `${Math.round(value * 100)}%`;
const CLOSE = [{ id: 'close', label: 'Close' }];

/** One of each. `say` tells what happened, never what was typed. */
function Form({ disabled = false, say, title, onTitle }: {
  disabled?: boolean;
  say: (text: string) => void;
  title: string;
  onTitle: (hex: string) => void;
}) {
  const [upper, setUpper] = useState('LOUD');
  const name = disabled ? 'disabled ' : '';
  return (
    <Column gap={1} disabled={disabled} width="fill">
      <TextField placeholder="Your name" width="fill" onChange={(text) => say(`${name}name: ${text.length}`)} onSubmit={() => say('name entered')} />
      <TextField password defaultValue={disabled ? 'secret' : ''} placeholder="Password" onChange={(text) => say(`password: ${text.length}`)} />
      <TextField value={upper} onChange={(text) => setUpper(text.toUpperCase())} maxLength={12} />
      <TextArea defaultValue={STORY} maxLength={300} width="fill" height={5} onSubmit={() => say('story entered')} />
      <Row gap={2}>
        <Checkbox defaultValue onChange={(on) => say(`sound ${on}`)}>Sound</Checkbox>
        <Checkbox onChange={(on) => say(`music ${on}`)}>Mus<Span fg="#6abf40">ic</Span></Checkbox>
      </Row>
      <RadioGroup items={LEVELS} defaultValue="normal" direction="row" width="fill" onChange={say} />
      <RadioGroup items={SIZES} onChange={say} />
      <Slider defaultValue={70} width="fill" onCommit={(value) => say(`volume ${value}`)} />
      <Slider defaultValue={0.35} max={1} step={0.05} format={percent} width="fill" onCommit={(value) => say(`light ${value}`)} />
      <Dropdown items={TOWNS} placeholder="Choose a town" onChange={say} />
      <ColorPicker value={title} onChange={onTitle} />
    </Column>
  );
}

/** The form inputs, over a stand-in for a game that lists the keys it gets. */
export function FormsDemo() {
  const [log, setLog] = useState<readonly string[]>([]);
  const [keys, setKeys] = useState<readonly string[]>([]);
  const [open, setOpen] = useState(true);
  const [asking, setAsking] = useState(false);
  const [title, setTitle] = useState('#ffb000');
  const say = useCallback((text: string) => setLog((old) => [...old, text].slice(-8)), []);

  useEffect(() => {
    const hear = (event: KeyboardEvent) => setKeys((old) => [...old, `${event.type} ${event.key}`].slice(-8));
    // Capturing, as the strictest of games would.
    for (const type of ['keydown', 'keypress', 'keyup'] as const) window.addEventListener(type, hear, true);
    return () => {
      for (const type of ['keydown', 'keypress', 'keyup'] as const) window.removeEventListener(type, hear, true);
    };
  }, []);

  return (
    <StrictMode>
      <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
        <div
          style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(45deg, #26402a 0 24px, #2c4a31 24px 48px)' }}
        >
          <pre id="keys" style={{ position: 'absolute', right: 8, bottom: 40, margin: 0, width: 150, height: 150, color: '#fff' }}>
            {`The game's keys:\n${keys.join('\n')}`}
          </pre>
          <pre id="log" style={{ position: 'absolute', right: 170, bottom: 40, margin: 0, width: 170, height: 150, color: '#fff' }}>
            {`The form:\n${log.join('\n')}`}
          </pre>
        </div>
        <TuiRoot>
          <Window title="Form" open={open} onClose={() => setOpen(false)} resizable minWidth={24} x={1} y={1} width={36} height="75%" style={{ title }}>
            <Scroll>
              <Form say={say} title={title} onTitle={setTitle} />
              <Button onClick={() => setAsking(true)}>Open a dialog…</Button>
              <Label>The same, disabled:</Label>
              <Form disabled say={say} title={title} onTitle={setTitle} />
            </Scroll>
          </Window>
          <Dialog title="Name" open={asking} onClose={() => setAsking(false)} buttons={CLOSE} onSelect={() => setAsking(false)}>
            <TextField placeholder="In a dialog" onSubmit={() => setAsking(false)} />
            <Dropdown items={TOWNS} defaultValue="town9" onChange={say} />
          </Dialog>
        </TuiRoot>
        <div style={{ position: 'absolute', left: 8, bottom: 6, display: 'flex', gap: 6, font: '14px sans-serif', color: '#fff' }}>
          <button id="form" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open'} the form</button>
          <input id="host" placeholder="A field of the page" />
          <FrameCount />
        </div>
      </div>
    </StrictMode>
  );
}
