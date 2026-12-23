import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type FunctionComponent,
  type ReactNode,
  type Ref,
} from 'react';
import { createNode, plainText, sameRich, type ControlDef, type NodeProps, type RichText, type UiNode } from '../core/index';
import { useTuiHost } from './context';
import { textFromChildren } from './richChildren';

export type ControlProps<P, St> = NodeProps<P, St> & { children?: ReactNode; ref?: Ref<UiNode> };
type OptionalKey<P, K extends keyof P> = Omit<P, K> & Partial<Pick<P, K>>;

/** What has been reported, so that each thing is only once. */
const reported = new Set<string>();
function reportOnce(message: string): void {
  if (reported.has(message)) return;
  reported.add(message);
  console.error(`atomic-tui: ${message}`);
}

/** The text among the children: with `rich`, spans keep their colours. */
function textOf(children: ReactNode, name: string, rich: boolean): RichText {
  const { text, hasSpan, skipped } = textFromChildren(children);
  if (skipped) {
    reportOnce(`<${name}> takes only text${rich ? ' and <Span>' : ''} as children, written directly inside it; the rest is left out.`);
  }
  if (!hasSpan || rich) return text;
  reportOnce(`<${name}> takes plain text; the colours of <Span> are left out.`);
  return plainText(text);
}

/**
 * Make a React component of a control. With `textProp`, its children become that prop, and
 * with `rich` that can be a `RichText`: `<Span>` children keep their colours.
 */
export function controlComponent<P extends object, S, St extends object>(
  def: ControlDef<P, S, St>,
): FunctionComponent<ControlProps<P, St>>;
export function controlComponent<P extends object, S, St extends object, K extends keyof P & string>(
  def: ControlDef<P, S, St>,
  options: { textProp: K; rich?: boolean },
): FunctionComponent<ControlProps<OptionalKey<P, K>, St>>;
export function controlComponent(def: ControlDef, options?: { textProp: string; rich?: boolean }): FunctionComponent<ControlProps<object, object>> {
  const { textProp, rich = false } = options ?? {};

  function Control({ children, ref, ...rest }: ControlProps<object, object>): ReactNode {
    const { markers } = useTuiHost();
    let props: object = rest;
    let fromChildren = false;
    if (textProp !== undefined) {
      const given = new Map<string, unknown>(Object.entries(rest));
      fromChildren = given.get(textProp) === undefined;
    }
    const written = fromChildren ? textOf(children, def.name, rich) : '';
    // An equal list stays the same object, so that a render by itself doesn't repaint.
    const [kept, setKept] = useState(written);
    const same = sameRich(kept, written);
    if (!same) setKept(written);
    if (textProp !== undefined && fromChildren) props = { ...rest, [textProp]: same ? kept : written };
    const [node] = useState(() => createNode(def, props));
    const marker = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      node.update(props);
    });
    useLayoutEffect(() => markers.register(marker.current!, node), [markers, node]);
    useImperativeHandle(ref, () => node, [node]);
    // Empty and hidden: it only holds this control's place among the others.
    return <div ref={marker}>{textProp === undefined ? children : null}</div>;
  }
  Control.displayName = def.name;
  return Control;
}
