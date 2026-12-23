// @vitest-environment happy-dom
import { Activity, StrictMode, act, createRef, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLayerStack, createUi, defineControl, type Tui, type UiNode } from '../core/index';
import { fakeRenderer, manualFrames } from '../core/ui/testControl';
import { TuiContext, type TuiHost } from './context';
import { controlComponent } from './controlComponent';
import { Column, Row, Text } from './controls';
import { useGrid } from './hooks';
import { createMarkerTree } from './markers';
import { Span } from './richChildren';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root;
let host: TuiHost;
let renderer: ReturnType<typeof fakeRenderer>;
let frame: () => void;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  root = createRoot(container);
  renderer = fakeRenderer(20, 6);
  const manual = manualFrames();
  frame = () => manual.frame();
  const layers = createLayerStack();
  const ui = createUi({ renderer, layers, scheduler: manual.scheduler });
  const markers = createMarkerTree(container, ui.root, ui.requestUpdate);
  ui.beforeUpdate(markers.sync);
  host = { tui: { ui, layers, renderer } as unknown as Tui, markers };
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
});

/** The observer reports moves a moment later, but always before a real frame. */
const nextFrame = async () => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  frame();
};
const render = (children: ReactNode) => {
  act(() => root.render(<StrictMode><TuiContext value={host}>{children}</TuiContext></StrictMode>));
  return nextFrame();
};
const lines = () => host.tui.ui.root.layer!.buffer.toText().split('\n').map((line) => line.trimEnd()).filter(Boolean);
const list = (...keys: string[]) => <Column>{keys.map((key) => <Text key={key}>{key}</Text>)}</Column>;

const counter = defineControl<{ onReady?: (count: () => void) => void }, { n: number }>({
  name: 'counter',
  init: () => ({ n: 0 }),
  measure: () => ({ cols: 1, rows: 1 }),
  paint: (c, painter) => painter.text(0, 0, String(c.state.n)),
});
const Counter = controlComponent(counter);

describe('controlComponent', () => {
  it('gives each node once and in order under StrictMode', async () => {
    await render(<Column><Text>a</Text><div><Text>b</Text></div><Row><Text>c</Text><Text>d</Text></Row></Column>);
    expect(lines()).toEqual(['a', 'b', 'cd']);
    expect(host.tui.ui.root.children).toHaveLength(1);
    expect(host.tui.ui.root.children[0].children).toHaveLength(3);
  });

  it('follows reordering, inserting and removing', async () => {
    await render(list('a', 'b', 'c'));
    await render(list('c', 'a', 'b'));
    expect(lines()).toEqual(['c', 'a', 'b']);
    await render(list('c', 'x', 'b'));
    expect(lines()).toEqual(['c', 'x', 'b']);
    await render(null);
    expect(lines()).toEqual([]);
  });

  it('follows a list that reorders below a parent that does not render', async () => {
    let flip!: () => void;
    function Inner() {
      const [keys, setKeys] = useState(['a', 'b']);
      flip = () => setKeys((old) => [...old].reverse());
      return keys.map((key) => <Text key={key}>{key}</Text>);
    }
    await render(<Column><Inner /></Column>);
    act(() => flip());
    await nextFrame();
    expect(lines()).toEqual(['b', 'a']);
  });

  it('keeps state through a reorder and a hidden Activity', async () => {
    const ref = createRef<UiNode>();
    const show = (order: string[], mode: 'visible' | 'hidden') =>
      render(
        <Column>
          {order.map((key) => (key === 'n'
            ? <Activity key={key} mode={mode}><Counter ref={ref} /></Activity>
            : <Text key={key}>{key}</Text>))}
        </Column>,
      );
    await show(['n', 'a'], 'visible');
    const node = ref.current!;
    act(() => node.view.setState({ n: 7 }));
    await show(['a', 'n'], 'visible');
    expect(lines()).toEqual(['a', '7']);
    await show(['a', 'n'], 'hidden');
    expect(lines()).toEqual(['a']);
    await show(['a', 'n'], 'visible');
    expect(lines()).toEqual(['a', '7']);
    expect(ref.current).toBe(node);
  });

  it('turns children into text', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await render(<Column><Text>{'HP '}{3}/{10}{null}{false}</Text><Text text="given">not this</Text><Text>a<b>x</b>c<i /></Text></Column>);
    expect(lines()).toEqual(['HP 3/10', 'given', 'ac']);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('turns spans into coloured text, and keeps an equal list', async () => {
    const ref = createRef<UiNode>();
    const show = (hp: number) => render(<Text ref={ref}>HP <Span fg="#ff0000">{hp}</Span></Text>);
    const given = () => (ref.current!.props as { text?: unknown }).text;
    await show(3);
    expect(lines()).toEqual(['HP 3']);
    expect(host.tui.ui.root.layer!.buffer.get(3, 0)?.fg).toBe(0xff0000ff);
    const first = given();
    await show(3);
    expect(given()).toBe(first);
    await show(4);
    expect(lines()).toEqual(['HP 4']);
    // A bad number is not a reason to render forever.
    await render(<Text ref={ref}><Span fg={NaN}>x</Span></Text>);
    expect(lines()).toEqual(['x']);
  });

  it('gives plain text to a control that takes no spans', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Plain = controlComponent(
      defineControl<{ label: string }>({
        name: 'plain',
        measure: () => ({ cols: 9, rows: 1 }),
        paint: (c, painter) => painter.text(0, 0, c.props.label),
      }),
      { textProp: 'label' },
    );
    await render(<Plain>a<Span fg="#ff0000">b</Span></Plain>);
    expect(lines()).toEqual(['ab']);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('gives the node through ref, and passes new props on', async () => {
    const ref = createRef<UiNode>();
    await render(<Text ref={ref}>a</Text>);
    const node = ref.current;
    expect(node?.def.name).toBe('text');
    await render(<Text ref={ref} x={2}>b</Text>);
    expect(ref.current).toBe(node);
    expect(lines()).toEqual(['  b']);
  });

  it('throws outside TuiRoot', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => act(() => root.render(<Text>a</Text>))).toThrow('<TuiRoot>');
  });
});

it('useGrid follows the grid', async () => {
  function Size() {
    const { cols, rows } = useGrid();
    return <Text>{cols}x{rows}</Text>;
  }
  await render(<Size />);
  expect(lines()).toEqual(['20x6']);
  act(() => renderer.resize(9, 3));
  await nextFrame();
  expect(lines()).toEqual(['9x3']);
});
