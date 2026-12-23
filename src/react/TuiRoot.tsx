import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import { defaultTheme, type Animator, type EffectUse, type GlyphAtlas, type Theme, type Tui } from '../core/index';
import { DEFAULT_SCALE } from '../core/render/geometry';
import { createTui } from '../core/ui/tui';
import { ThemeContext, TuiContext, type TuiHost } from './context';
import { createMarkerTree } from './markers';

export interface TuiRootProps {
  /** Default `defaultTheme`. Create it outside render. */
  theme?: Theme;
  /** Default: a new one. Another atlas starts the UI anew. */
  atlas?: GlyphAtlas;
  /** The preferred text scale. Default 2. */
  scale?: number;
  /** The text gets smaller, down to scale 1, when this many cells don't fit. */
  minCols?: number;
  minRows?: number;
  /** Over the whole screen. */
  effects?: readonly EffectUse[];
  /** Default: the shared `animations`. Another animator starts the UI anew. */
  animator?: Animator;
  children?: ReactNode;
  ref?: Ref<Tui | null>;
}

// Without `pointer-events: none` this element would keep the mouse from the game, even though the canvas doesn't.
const OUTER: CSSProperties = { position: 'absolute', inset: 0, pointerEvents: 'none' };
const NO_EFFECTS: readonly EffectUse[] = [];

/** Shows controls over the element it is in, which needs a size and a `position`. */
export function TuiRoot(props: TuiRootProps): ReactNode {
  const { theme = defaultTheme, atlas, scale = DEFAULT_SCALE, minCols, minRows, effects = NO_EFFECTS, animator } = props;
  const { children, ref } = props;
  const outer = useRef<HTMLDivElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<TuiHost | null>(null);

  // What a new `Tui` starts with. A ref, because these changing must not make a new one.
  const latest = useRef({ theme, scale, minCols, minRows, effects });
  useLayoutEffect(() => {
    latest.current = { theme, scale, minCols, minRows, effects };
  });

  useLayoutEffect(() => {
    const tui = createTui({ container: outer.current!, atlas, animator, ...latest.current });
    const markers = createMarkerTree(tree.current!, tui.ui.root, tui.ui.requestUpdate);
    tui.ui.beforeUpdate(markers.sync);
    // In an effect, because the canvas can only be made once its container exists.
    setHost({ tui, markers });
    return () => {
      markers.destroy();
      tui.destroy();
    };
  }, [atlas, animator]);

  useLayoutEffect(() => host?.tui.ui.setTheme(theme), [host, theme]);
  useLayoutEffect(() => host?.tui.setScale(scale, minCols, minRows), [host, scale, minCols, minRows]);
  useLayoutEffect(() => host?.tui.setEffects(effects), [host, effects]);
  useImperativeHandle<Tui | null, Tui | null>(ref, () => host?.tui ?? null, [host]);

  return (
    <div className="atomic-tui" ref={outer} style={OUTER}>
      <div hidden ref={tree}>
        {host && (
          <TuiContext value={host}>
            <ThemeContext value={theme}>{children}</ThemeContext>
          </TuiContext>
        )}
      </div>
    </div>
  );
}
