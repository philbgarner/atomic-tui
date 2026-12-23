import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { GridMetrics, Input, Theme, Tui, UiKeyEvent } from '../core/index';
import { ThemeContext, useTuiHost } from './context';

export function useTui(): Tui {
  return useTuiHost().tui;
}

/** The theme given to `<TuiRoot>`. */
export function useTheme(): Theme {
  useTuiHost(); // throws outside <TuiRoot>
  return useContext(ThemeContext);
}

/** The size of the screen in cells. Renders again when it changes, one frame after the resize. */
export function useGrid(): GridMetrics {
  const { renderer } = useTui();
  const subscribe = useCallback((listener: () => void) => renderer.onGridChange(listener), [renderer]);
  const read = useCallback(() => renderer.grid, [renderer]);
  return useSyncExternalStore(subscribe, read);
}

/** The mouse and keyboard: who has them, and `focus`. */
export function useInput(): Input {
  return useTui().input;
}

/** Run something on a key that no control uses. `run` returns false to leave the key to others. */
export function useShortcut(
  keys: string,
  run: (event: UiKeyEvent) => boolean | void,
  options: { whileModal?: boolean; enabled?: boolean } = {},
): void {
  const { whileModal = false, enabled = true } = options;
  const input = useInput();
  const latest = useRef(run);
  useLayoutEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (enabled) return input.shortcut(keys, (event) => latest.current(event), { whileModal });
  }, [input, keys, whileModal, enabled]);
}
