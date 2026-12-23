import { createContext, useContext, type Context } from 'react';
import { defaultTheme, type Theme, type Tui } from '../core/index';
import type { MarkerTree } from './markers';

export interface TuiHost {
  readonly tui: Tui;
  readonly markers: MarkerTree;
}

export const TuiContext: Context<TuiHost | null> = createContext<TuiHost | null>(null);
/** The theme given to `<TuiRoot>`, so that components render again with it. */
export const ThemeContext: Context<Theme> = createContext<Theme>(defaultTheme);

export function useTuiHost(): TuiHost {
  const host = useContext(TuiContext);
  if (!host) throw new Error('atomic-tui components and hooks only work inside <TuiRoot>.');
  return host;
}
