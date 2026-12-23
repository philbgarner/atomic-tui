import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import type { Color, RichText, TextSpan } from '../core/index';

export interface SpanProps {
  fg?: Color;
  bg?: Color;
  children?: ReactNode;
}

/** Coloured text, written directly inside a `<Text>` or `<Label>`. Those read it; it draws nothing itself. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the props are for its parent
export function Span(props: SpanProps): null {
  return null;
}

type Colours = Pick<TextSpan, 'fg' | 'bg'>;

/** The text among the children. `skipped`: there was something else too. */
export function textFromChildren(children: ReactNode): { text: RichText; hasSpan: boolean; skipped: boolean } {
  const spans: { text: string; fg?: Color; bg?: Color }[] = [];
  let hasSpan = false;
  let skipped = false;

  const walk = (nodes: ReactNode, { fg, bg }: Colours): void => {
    // `toArray` leaves out null, undefined and booleans, and flattens arrays.
    for (const child of Children.toArray(nodes)) {
      if (typeof child === 'string' || typeof child === 'number' || typeof child === 'bigint') {
        const last = spans.at(-1);
        if (last && Object.is(last.fg, fg) && Object.is(last.bg, bg)) last.text += String(child);
        else spans.push({ text: String(child), ...(fg !== undefined && { fg }), ...(bg !== undefined && { bg }) });
      } else if (isValidElement<SpanProps>(child) && child.type === Span) {
        hasSpan = true;
        walk(child.props.children, { fg: child.props.fg ?? fg, bg: child.props.bg ?? bg });
      } else if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) {
        walk(child.props.children, { fg, bg });
      } else skipped = true;
    }
  };
  walk(children, {});
  return { text: hasSpan ? spans : spans.map(({ text }) => text).join(''), hasSpan, skipped };
}
