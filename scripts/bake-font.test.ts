import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { isBlankId } from '../src/core/glyphs/fallback';
import { fontModule, keepCode, packGlyphs, readOtb } from './bake-font-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const font = readFileSync(join(root, 'assets/fonts/BmPlus_IBM_VGA_9x16.otb'));
const glyphs = readOtb(font);
const picture = (code: number): string[] =>
  glyphs.find((glyph) => glyph.code === code)!.rows.map((row) => row.map((lit) => (lit ? '#' : '.')).join(''));

describe('reading the font', () => {
  it('reads every glyph and keeps the printable ones', () => {
    expect(glyphs).toHaveLength(787);
    const kept = glyphs.filter((glyph) => keepCode(glyph.code));
    expect(kept).toHaveLength(754);
    expect(kept.reduce((sum, glyph) => sum + glyph.rows.flat().filter(Boolean).length, 0)).toBe(24987);
    expect(Buffer.from(packGlyphs(glyphs).bits, 'base64')).toHaveLength(754 * 18);
  });

  it('drops exactly what the atlas refuses', () => {
    const wrong = Array.from({ length: 0x10000 }, (_, code) => code).filter((code) => {
      const reserved = isBlankId(code) || (code >= 0xd800 && code <= 0xf8ff);
      return keepCode(code) === reserved;
    });
    expect(wrong).toEqual([]);
  });

  it('places pixels in the cell', () => {
    expect(picture(0x41)).toEqual([
      '.........', '.........', '...#.....', '..###....', '.##.##...', '##...##..', '##...##..', '#######..',
      '##...##..', '##...##..', '##...##..', '##...##..', '.........', '.........', '.........', '.........',
    ]);
    expect(picture(0x2502)).toEqual(Array(16).fill('...##....'));
    expect(picture(0x2588)).toEqual(Array(16).fill('#########'));
  });

  it('throws when a table is missing', () => {
    const broken = Buffer.from(font);
    broken.write('XXXX', broken.indexOf('EBDT'), 'latin1');
    expect(() => readOtb(broken)).toThrow('EBDT');
  });
});

describe('bake:font', () => {
  it('names only the licence it is given', () => {
    const base = { name: 'F', credit: '(c) Foo, OFL', exportName: 'f', importPath: 'atomic-tui', codePoints: '', bits: '' };
    expect(fontModule(base)).toContain('/* (c) Foo, OFL */');
    expect(fontModule(base)).not.toContain('CC BY');
  });

  it('reproduces the committed module exactly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bake-font-'));
    try {
      const out = join(dir, 'out.ts');
      // The arguments of the npm script, with the output redirected.
      const args = [...pkg.scripts['bake:font'].matchAll(/"([^"]*)"|(\S+)/g)]
        .map((match) => match[1] ?? match[2])
        .slice(1)
        .map((arg) => (arg === 'src/core/font/ibmVga9x16.ts' ? out : arg));
      execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' });
      expect(readFileSync(out, 'utf8')).toBe(readFileSync(join(root, 'src/core/font/ibmVga9x16.ts'), 'utf8'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
