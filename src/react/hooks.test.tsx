// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLayerStack, createUi, type Input, type Tui, type UiKeyEvent } from '../core/index';
import { createController, type Controller } from '../core/input/controller';
import { fakeRenderer, manualFrames } from '../core/ui/testControl';
import { TuiContext, type TuiHost } from './context';
import { useInput, useShortcut } from './hooks';

let root: Root;
let host: TuiHost;
let input: Controller;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
  const layers = createLayerStack();
  const ui = createUi({ renderer: fakeRenderer(20, 5), layers, scheduler: manualFrames().scheduler });
  input = createController({ ui, layers });
  host = { tui: { ui, input } as unknown as Tui, markers: {} as TuiHost['markers'] };
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const press = (key: string) =>
  input.key({ key, code: key, repeat: false, shift: false, ctrl: false, alt: false, meta: false });

it('runs the newest function, only while enabled and mounted', () => {
  const seen: Input[] = [];
  function Watcher({ keys = 'm', run, enabled }: { keys?: string; run: (event: UiKeyEvent) => boolean | void; enabled?: boolean }) {
    seen.push(useInput());
    useShortcut(keys, run, { enabled });
    return null;
  }
  const render = (props: Parameters<typeof Watcher>[0] | null) =>
    act(() => root.render(<TuiContext value={host}>{props && <Watcher {...props} />}</TuiContext>));
  const register = vi.spyOn(input, 'shortcut');
  const [first, second] = [vi.fn(), vi.fn(() => false)];

  render({ run: first });
  expect(press('m')).toBe('used');
  render({ run: second });
  expect(press('m')).toBe('pass');
  expect([first, second].map((run) => run.mock.calls.length)).toEqual([1, 1]);
  expect(register).toHaveBeenCalledTimes(1);
  expect(seen[0]).toBe(input);

  render({ run: first, keys: 'k' });
  expect([press('m'), press('k')]).toEqual(['pass', 'used']);
  render({ run: first, keys: 'k', enabled: false });
  expect(press('k')).toBe('pass');
  render({ run: first });
  expect(press('m')).toBe('used');
  render(null);
  expect(press('m')).toBe('pass');
});
