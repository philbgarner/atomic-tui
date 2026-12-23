import { expect, it } from 'vitest';
import { createNode } from '../ui/node';
import { testControl, type TestControl } from '../ui/testControl';
import { draw } from './draw';
import type { RichText } from '../text/rich';
import { column, stack } from './containers';
import { label, text } from './text';

it('draws line breaks and measures itself', () => {
  const t = testControl(text, { text: 'Hello\nyou' });
  expect(t.text().split('\n').slice(0, 2).map((line) => line.trimEnd())).toEqual(['Hello', 'you']);
  expect(t.node.rect).toEqual({ x: 0, y: 0, cols: 5, rows: 2 });
  expect(t.cell(0, 0)).toMatchObject({ fg: 0xc0c0c0ff, bg: 0 });
});

it('keeps the background behind it unless it has its own', () => {
  const panel = createNode(draw, { width: 9, height: 2, draw: (p) => p.fill(0, 0, 9, 2, ' ', { bg: '#000080' }) });
  const plain = createNode(text, { text: 'a' });
  const marked = createNode(text, { text: 'b', y: 1, style: { background: '#ff0000', text: '#ffffff' } });
  const t = testControl(stack, {}, { children: [panel, plain, marked] });
  expect(t.cell(0, 0)?.bg).toBe(0x000080ff);
  expect(t.cell(0, 1)).toMatchObject({ bg: 0xff0000ff, fg: 0xffffffff });
});

const lines = (t: TestControl) => t.text().split('\n').map((line) => line.trimEnd());

it('wraps in a narrow column, which grows', () => {
  const child = createNode(text, { text: 'the quick brown fox' });
  const t = testControl(column, { width: 10 }, { children: [child, createNode(text, { text: 'end' })] });
  expect(lines(t)).toEqual(['the quick', 'brown fox', 'end', '', '']);
  child.update({ text: 'the quick brown fox', wrap: false });
  t.frame();
  expect(lines(t).slice(0, 2)).toEqual(['the quick', 'end']);
});

it('aligns, and colours spans', () => {
  const value = ['ab ', { text: 'cd', fg: '#ff0000' }, '\ne'];
  const t = testControl(text, { text: value, width: 8, align: 'right' });
  expect(lines(t).slice(0, 2)).toEqual(['   ab cd', '       e']);
  expect(t.cell(3, 0)?.fg).toBe(0xc0c0c0ff);
  expect(t.cell(6, 0)?.fg).toBe(0xff0000ff);
  t.node.update({ text: value, width: 8, align: 'center' });
  t.frame();
  expect(lines(t).slice(0, 2)).toEqual([' ab cd', '   e']);
});

it('has rows without any letters, but none without room', () => {
  const t = testControl(column, {}, { children: [createNode(text, { text: '' }), createNode(text, { text: '\n' }), createNode(text, { text: 'a' })] });
  expect(t.node.children.map((node) => node.rect.rows)).toEqual([1, 2, 1]);
  const narrow = testControl(column, { width: 0 }, { children: [createNode(text, { text: 'abc' })] });
  expect(narrow.node.children[0].rect.rows).toBe(0);
});

it('label is one line that ends in … where it is cut', () => {
  const value: RichText = ['Rusty ', { text: 'sword', fg: '#ff0000' }];
  const t = testControl(label, { text: value, width: 8 });
  expect(lines(t)[0]).toBe('Rusty s…');
  expect(t.node.rect.rows).toBe(1);
  expect(t.cell(7, 0)?.fg).toBe(0xff0000ff);
  t.node.update({ text: value });
  t.frame();
  expect(t.node.rect.cols).toBe(11);
  t.node.update({ text: 'one\ntwo and more' });
  t.frame();
  expect(lines(t)[0]).toBe('one…');
  expect(t.node.rect.cols).toBe(4);
  t.node.update({ text: 'one', width: 7, align: 'right' });
  t.frame();
  expect(lines(t)[0]).toBe('    one');
});
