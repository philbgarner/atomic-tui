import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { Span, textFromChildren } from './richChildren';

const read = (children: ReactNode) => textFromChildren(children);

it('gives a string without spans', () => {
  expect(read(<>{'HP '}{3}/{10n}{null}{undefined}{false}{['a', ['b']]}<>c</></>)).toEqual({ text: 'HP 3/10abc', hasSpan: false, skipped: false });
  expect(read(undefined)).toEqual({ text: '', hasSpan: false, skipped: false });
});

it('gives a list with them, joining equal neighbours', () => {
  const { text, hasSpan } = read(<>HP <Span fg="#f00">{3}<>!</></Span>{' of'}{' '}<Span>10</Span></>);
  expect(hasSpan).toBe(true);
  expect(text).toEqual([{ text: 'HP ' }, { text: '3!', fg: '#f00' }, { text: ' of 10' }]);
});

it('lets a nested span override only what it sets', () => {
  expect(read(<Span fg={1} bg={2}>a<Span fg={3}>b</Span>c</Span>).text).toEqual([
    { text: 'a', fg: 1, bg: 2 }, { text: 'b', fg: 3, bg: 2 }, { text: 'c', fg: 1, bg: 2 },
  ]);
});

it('skips anything else', () => {
  expect(read(<>a<b>x</b><Span>c<i /></Span></>)).toEqual({ text: [{ text: 'ac' }], hasSpan: true, skipped: true });
});
