import { expect, it } from 'vitest';
import type { GlyphArt } from '../glyphs/atlas';
import { testControl } from '../ui/testControl';
import { icon, iconLines, iconSize } from './icon';

const ART: GlyphArt = { name: 'gem', cols: 2, rows: 2, lines: ['\ue000\ue001', '\ue002\ue003'] };

it('measures and splits text and art', () => {
  expect([iconSize('♥'), iconSize('ab\nc'), iconSize(ART)]).toEqual([{ cols: 1, rows: 1 }, { cols: 2, rows: 2 }, { cols: 2, rows: 2 }]);
  expect([iconLines('a\r\nb\rc'), iconLines(ART)]).toEqual([['a', 'b', 'c'], ART.lines]);
});

it('draws text and art, and lets clicks through where it draws nothing', () => {
  const t = testControl(icon, { icon: '/\\\nx' });
  expect(t.text().split('\n').slice(0, 2).map((line) => line.trimEnd())).toEqual(['/\\', 'x']);
  expect([t.cell(0, 0)!.fg, t.cell(0, 0)!.bg, t.cell(1, 1)!.solid]).toEqual([0xc0c0c0ff, 0, false]);
  t.node.update({ icon: ART, style: { color: '#ff0000' } });
  t.frame();
  expect([t.cell(1, 1)!.glyph, t.cell(1, 1)!.fg]).toEqual([0xe003, 0xff0000ff]);
});

it('fills its rectangle only with a background', () => {
  const t = testControl(icon, { icon: 'x', width: 3, style: { background: '#0000ff' } });
  expect([t.cell(2, 0)!.bg, t.cell(2, 0)!.solid, t.cell(3, 0)!.solid]).toEqual([0x0000ffff, true, false]);
});
