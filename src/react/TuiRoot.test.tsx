// @vitest-environment happy-dom
import { Component, StrictMode, act, createRef, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGlyphAtlas, createLayerStack, createTheme, createUi, defaultTheme, wave, type Tui, type TuiOptions } from '../core/index';
import { fakeRenderer, manualFrames } from '../core/ui/testControl';
import { Text } from './controls';
import { useTheme, useTui } from './hooks';
import { TuiRoot } from './TuiRoot';

const made = vi.hoisted(() => ({ tuis: [] as { tui: Tui; options: TuiOptions; frame: () => void }[], fail: false }));
vi.mock('../core/ui/tui', () => ({
  createTui(options: TuiOptions) {
    if (made.fail) throw new Error('no WebGL2');
    const { scheduler, frame } = manualFrames();
    const [renderer, layers] = [fakeRenderer(20, 4), createLayerStack()];
    const ui = createUi({ renderer, layers, scheduler, theme: options.theme });
    vi.spyOn(ui, 'setTheme');
    const tui = { ui, layers, renderer, setScale: vi.fn(), setEffects: vi.fn(), destroy: vi.fn(() => ui.destroy()) } as unknown as Tui;
    made.tuis.push({ tui, options, frame: () => frame() });
    return tui;
  },
}));

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  made.tuis.length = 0;
  made.fail = false;
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
});
const render = (node: ReactNode) => act(() => root.render(<StrictMode>{node}</StrictMode>));
const last = () => made.tuis.at(-1)!;
const line = () => last().tui.ui.root.layer!.buffer.toText().split('\n')[0].trimEnd();

it('uses only the last Tui under StrictMode, and destroys every one', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const ref = createRef<Tui>();
  render(<TuiRoot ref={ref}><Text>hello</Text></TuiRoot>);
  expect(made.tuis).toHaveLength(2);
  expect(made.tuis.map(({ tui }) => vi.mocked(tui.destroy).mock.calls.length)).toEqual([1, 0]);
  expect(ref.current).toBe(last().tui);
  last().frame();
  expect(line()).toBe('hello');
  const outer = container.firstElementChild as HTMLElement;
  expect([outer.className, outer.style.pointerEvents]).toEqual(['atomic-tui', 'none']);
  expect(last().options.container).toBe(outer);
  act(() => root.unmount());
  expect(vi.mocked(last().tui.destroy)).toHaveBeenCalledTimes(1);
  expect(ref.current).toBeNull();
  expect(error).not.toHaveBeenCalled();
  root = createRoot(container);
});

it('passes changed props to the setters', () => {
  const theme = createTheme({ colors: { text: '#010203' } });
  let seen = null;
  function Child() {
    seen = useTheme();
    return <Text>{useTui() === last().tui ? 'same' : 'other'}</Text>;
  }
  render(<TuiRoot scale={3}><Child /></TuiRoot>);
  const { tui, options } = last();
  expect(options).toMatchObject({ scale: 3, theme: defaultTheme });
  expect(seen).toBe(defaultTheme);
  const effects = [wave];
  render(<TuiRoot theme={theme} minCols={80} minRows={25} effects={effects}><Child /></TuiRoot>);
  expect(last().tui).toBe(tui);
  expect(seen).toBe(theme);
  expect(tui.ui.theme).toBe(theme);
  expect(tui.setScale).toHaveBeenLastCalledWith(2, 80, 25);
  expect(tui.setEffects).toHaveBeenLastCalledWith(effects);
  render(<TuiRoot><Child /></TuiRoot>);
  expect(tui.ui.theme).toBe(defaultTheme);
  expect(tui.setScale).toHaveBeenLastCalledWith(2, undefined, undefined);
  expect(tui.setEffects).toHaveBeenLastCalledWith([]);
});

it('starts anew for another atlas, keeping the controls', () => {
  const [one, two] = [createGlyphAtlas(), createGlyphAtlas()];
  render(<TuiRoot atlas={one}><Text>hello</Text></TuiRoot>);
  const first = last().tui;
  last().frame();
  const node = first.ui.root.children[0];
  render(<TuiRoot atlas={two}><Text>hello</Text></TuiRoot>);
  expect(first.destroy).toHaveBeenCalledTimes(1);
  expect(last().options.atlas).toBe(two);
  last().frame();
  expect(last().tui.ui.root.children).toEqual([node]);
  expect(line()).toBe('hello');
});

it('reaches the error boundary when the UI cannot be made', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  class Boundary extends Component<{ children: ReactNode }, { message: string }> {
    state = { message: '' };
    static getDerivedStateFromError(error: Error) {
      return { message: error.message };
    }
    render() {
      return this.state.message || this.props.children;
    }
  }
  made.fail = true;
  render(<Boundary><TuiRoot /></Boundary>);
  expect(container.textContent).toBe('no WebGL2');
});
