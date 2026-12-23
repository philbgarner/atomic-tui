## Feature: Glyph atlas
## Complexity: Moderate
## Recommended Model: sonnet

## Description
Bake the IBM VGA 9×16 font into the library and hold every glyph in one in-memory atlas that the renderer uploads.
Characters the font lacks fall back to a lookalike. A host can add its own one-colour glyphs, full-colour tiles and
multi-cell art at any time, and use them as ordinary characters in text.

## Decided
- One font for the whole screen, chosen at start-up. The library ships IBM VGA 9×16; a host can pass another baked 9×16
  font.
- Glyphs can be added and replaced at any time while running. The same name and size swaps the picture everywhere it
  shows. There is no removal.
- No extra hand-drawn glyphs. Stay with the original font and use lookalike fallbacks; hosts can register their own.
- Registering returns a character usable in any string (`` `${heart.char} 12/20` ``). Lookup by name works too.
- Custom glyphs are one-colour 9×16 shapes tinted by the foreground, or full-colour 9×16 tiles that keep their own
  colours. Bigger art spans several cells.
- The font stays CC BY-SA 4.0.

## Affected Files
- `assets/fonts/BmPlus_IBM_VGA_9x16.otb`: new, the bake source, copied from the font pack.
- `assets/fonts/LICENSE-IBM-VGA.txt`: new, credit header plus the pack's full licence text.
- `scripts/bake-font-lib.mjs`, `scripts/bake-font.mjs`, `scripts/bake-font.test.ts`: new, font file to TypeScript module.
- `src/core/font/ibmVga9x16.ts`: new, generated and committed.
- `src/core/glyphs/bakedFont.ts`, `bakedFont.test.ts`: new, the baked font type and decoder.
- `src/core/glyphs/fallback.ts`, `fallback.test.ts`: new, lookalikes and base letters.
- `src/core/glyphs/shapes.ts`, `shapes.test.ts`: new, input checking and splitting art into cells.
- `src/core/glyphs/atlas.ts`, `atlas.test.ts`: new, the atlas.
- `src/core/glyphs/codepoints.ts`: **reused, not changed**. The text-buffer plan creates it.
- `src/core/index.ts`: new exports.
- `package.json`, `eslint.config.js`, `vite.lib.config.ts`: bake script, licence file, lint ignore, credit banner.
- `demo/AtlasSheet.tsx`, `demo/App.tsx`: a debug view of the atlas.
- `DOCUMENTATION.md` 2.2, `README.md`: API and credit.

## Run Order
Third of four: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer. Each adds its exports to
`src/core/index.ts`. This plan needs `codepoints.ts` from plan 2; plan 4 reads the atlas API below.

## Implementation Steps

1. **Font and licence files.** From `~/Downloads/oldschool_pc_font_pack_v2.2_FULL`:
   - Copy `otb - Bm (linux bitmap)/BmPlus_IBM_VGA_9x16.otb` to `assets/fonts/`. Use the `BmPlus` file, not `Bm437`: it
     has 787 characters against 294.
   - Write `assets/fonts/LICENSE-IBM-VGA.txt`: the header lines below, a blank line, then the pack's `LICENSE.TXT` in full.
     ```
     Font: IBM VGA 9x16 (BmPlus_IBM_VGA_9x16.otb), and the adaptation of it baked into this library (src/core/font/ibmVga9x16.ts)
     Source: Ultimate Oldschool PC Font Pack v2.2 by VileR, (c) 2016-2020, https://int10h.org/oldschool-pc-fonts/
     Licence: Creative Commons Attribution-ShareAlike 4.0 International (full text below)
     ```

2. **`src/core/glyphs/bakedFont.ts`** (pure).
   ```ts
   /** A 9x16 font. `codePoints` ascends. `bits` holds 18 bytes per glyph in the same order: 144 pixels,
    *  row by row from the top left, most significant bit first, with no padding between rows. */
   export interface BakedFont {
     readonly name: string;
     readonly credit: string;
     readonly codePoints: Uint16Array;
     readonly bits: Uint8Array;
   }
   export const BYTES_PER_GLYPH = 18;
   export function decodeBakedFont(src: { name: string; credit: string; codePoints: string; bits: string }): BakedFont;
   ```
   - `src.codePoints` is base64 of little-endian 16-bit values; `src.bits` is base64 of the bytes. Decode with `atob`
     (present in browsers and Node). Build each code point as `lo | (hi << 8)`; don't depend on the machine's byte order.
   - Throw `Error` when the code point bytes are odd in number, when `bits.length !== codePoints.length * 18`, or when the
     code points are not strictly ascending.

3. **`scripts/bake-font-lib.mjs`** (plain Node ESM, no dependencies). Exports:
   - `readOtb(bytes: Uint8Array): { code: number, rows: boolean[][] }[]`, ascending by code, `rows` being 16 rows of 9.
     All numbers in the file are big-endian. This reading was checked while planning on all 15 9×16 `.otb` files in the pack:
     - Table directory: count is u16 at 4; each 16-byte record from 12 has a 4-character tag and its offset (u32 at +8).
       Needs `cmap`, `EBLC` and `EBDT`; throw naming the missing one.
     - `cmap`: pick the subtable with platform 3, encoding 1. It must be format 4, else throw. Read its segments the
       standard way into code point → glyph index, skipping index 0 and code 0xFFFF.
     - `EBLC`, first strike only (record at +8): subtable array offset is u32 at record+0, subtable count is u32 at
       record+8, ascent is i8 at record+16. Each 8-byte array entry has first and last glyph (u16, u16) and an offset
       (u32) from the array start. The subtable header has index format (u16), image format (u16), and `EBDT` offset (u32).
     - Index format 1: u32 offsets at header+8. Format 2: image size u32 at header+8, shared metrics at header+12.
       Format 3: u16 offsets at header+8. Any other: throw.
     - Image format 5: metrics from the index subtable, data bit-packed. Formats 1 and 2: 5 metric bytes come before the
       data. Formats 6 and 7: 8 metric bytes before it. Formats 1 and 6 pad each row to a whole byte; 2, 5 and 7 don't.
       Any other: throw.
     - Metrics bytes: height, width, left (i8), top (i8), advance. A pixel (x, y) lands at column `x + left`, row
       `ascent - top + y`. Throw with the code point if a lit pixel falls outside 9×16 or the advance isn't 9.
       A glyph with no bitmap entry is skipped.
   - `keepCode(code: number): boolean`: false for 0–0x1F, 0x7F–0x9F, 0xD800–0xDFFF and 0xE000–0xF8FF; true otherwise.
     (The font maps control codes to CP437 pictures, which are all available at their real code points, such as `☺`.)
   - `packGlyphs(glyphs): { codePoints: string, bits: string }`: applies `keepCode` and returns the base64 that
     `decodeBakedFont` reads.
   - `fontModule({ name, credit, exportName, importPath, codePoints, bits }): string`: the generated file's text. A
     `// Generated by scripts/bake-font.mjs. Do not edit.` line, a `/* ... CC BY-SA 4.0 ... */` credit comment,
     `import { decodeBakedFont, type BakedFont } from '<importPath>';` and
     `export const <exportName>: BakedFont = /*#__PURE__*/ decodeBakedFont({ ... });`. Quote every string with
     `JSON.stringify`. No date or path in the output, so a re-bake gives identical bytes.

4. **`scripts/bake-font.mjs`**: `node scripts/bake-font.mjs <in.otb> <out.ts> --name N --export E --credit C [--import P]`.
   `--import` defaults to `atomic-tui` (for a host baking its own font). A missing argument prints the usage and exits 1.
   Prints the glyph count and output size.

5. **`package.json`, `eslint.config.js`, `vite.lib.config.ts`.**
   - Script `"bake:font"`: runs step 4 on the committed `.otb`, writing `src/core/font/ibmVga9x16.ts`, with
     `--name "IBM VGA 9x16" --export ibmVga9x16 --import ../glyphs/bakedFont` and
     `--credit "IBM VGA 9x16 font from the Ultimate Oldschool PC Font Pack by VileR (int10h.org), CC BY-SA 4.0"`.
     Never call it from `build`, `build:lib` or `prepare`.
   - Append `"assets/fonts/LICENSE-IBM-VGA.txt"` to `files`.
   - Add `src/core/font/**` to ESLint's global ignores.
   - Both library builds emit a `/*! ... */` banner holding that credit, the licence URL
     (`https://creativecommons.org/licenses/by-sa/4.0/`) and "library code is not covered by this licence". Check that it
     survives minifying in `dist/index.js` and `dist/atomic-tui.iife.js`. If the build moves the font into a shared chunk,
     the banner must be on that chunk too.

6. **Bake.** Run `npm run bake:font` and commit-ready the output: 754 glyphs, about 20 KB.

7. **`src/core/glyphs/fallback.ts`** (pure).
   - `LOOKALIKES: readonly (readonly [target: string, sources: string])[]`, exactly this table. Every target is in the
     baked font and no source is (checked while planning):
     ```ts
     ['─', '━┄┅┈┉╌╍╴╶╸╺╼╾'], ['│', '┃┆┇┊┋╎╏╵╷╹╻╽╿▏▕'],
     ['┌', '┍┎┏╭'], ['┐', '┑┒┓╮'], ['└', '┕┖┗╰'], ['┘', '┙┚┛╯'],
     ['├', '┝┞┟┠┡┢┣'], ['┤', '┥┦┧┨┩┪┫'], ['┬', '┭┮┯┰┱┲┳'], ['┴', '┵┶┷┸┹┺┻'],
     ['┼', '┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋'], ['/', '╱'], ['\\', '╲'], ['X', '╳☒'],
     ['▁', '▂'], ['▄', '▃▅▖▗'], ['█', '▆▇▉▊▙▛▜▟'], ['▌', '▋▍▎'], ['▀', '▔▘▝'], ['▒', '▚▞'],
     ['*', '★☆✦✧✶✱'], ['✓', '✔'], ['x', '✕✗✖✘'], ['□', '☐'], ['■', '☑◼'], ['♥', '❤♡'],
     ['◊', '◆◇'], ['►', '▶▸▷'], ['◄', '◀◂◁'], ['▲', '▴△'], ['▼', '▾▽'], ['●', '⚫⬤'], ['○', '⚪◯'],
     ['→', '⇒➜➔'], ['←', '⇐'], ['↑', '⇑'], ['↓', '⇓'], ['♫', '♬'], ['♪', '♩'], ['☼', '☀⚙'],
     ['…', '⋯'], ['-', '\u2011'],
     [' ', '\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u202F\u3000'],
     ```
   - `isBlankId(id: number): boolean`: true for 0–0x1F, 0x7F–0x9F, 0x200B–0x200D, 0xFE00–0xFE0F and 0xFEFF.
   - `fallbackId(id: number, has: (id: number) => boolean): number`:
     1. `id` is in `LOOKALIKES` and `has(target)`: the target.
     2. `id` is not a surrogate and not in 0xE000–0xF8FF: take the first code unit of
        `String.fromCharCode(id).normalize('NFD')`. If it differs from `id` and `has` it, return it.
     3. Otherwise 0xFFFD if `has(0xFFFD)`, else 0x3F (`?`) if `has(0x3F)`, else 0.
     Lookalikes don't chain. Build the source → target `Map` once, and cache the NFD results in one lazily built
     `Uint16Array(65536)` (0 = no base letter), so later calls don't normalise.

8. **`src/core/glyphs/shapes.ts`** (pure). Export `CELL_WIDTH = 9` and `CELL_HEIGHT = 16`. The shader
   renderer imports these.
   ```ts
   /** Same shape as the browser's ImageData, so one can be passed directly. RGBA, straight alpha. */
   export interface ImageLike { readonly width: number; readonly height: number; readonly data: Uint8Array | Uint8ClampedArray; }
   /** Rows of text: '#' is lit, '.' or space is empty. */
   export type GlyphRows = readonly string[];
   export function rowsToImage(rows: GlyphRows): ImageLike;
   export function checkImage(image: ImageLike): void;
   export function toWhite(image: ImageLike): ImageLike;
   export function splitCells(image: ImageLike): { cols: number; rows: number; cells: Uint8Array[] };
   ```
   - `rowsToImage`: throw `Error` if there are no rows, the first is empty, lengths differ, or a character isn't `#`, `.` or
     space (say which row). Lit pixels are 255,255,255,255; the rest 255,255,255,0.
   - `checkImage`: throw unless width and height are positive integers and `data.length === width * height * 4`.
   - `toWhite`: a copy with RGB set to 255 and alpha kept, so soft edges work in one-colour glyphs.
   - `splitCells`: `cols = ceil(width / 9)`, `rows = ceil(height / 16)`. Cells go left to right, then down; each is a new
     576-byte RGBA array. Pixels past the right or bottom edge are 0,0,0,0.

9. **`src/core/glyphs/atlas.ts`** (no DOM, no GL). Public types:
   ```ts
   export interface CustomGlyph { readonly name: string; readonly char: string; readonly id: number; }
   export interface GlyphArt {
     readonly name: string; readonly cols: number; readonly rows: number;
     /** One string per row, each `cols` characters long. */
     readonly lines: readonly string[];
   }
   export interface GlyphOptions { /** Draw this real character with the glyph, instead of a new private one. */ char?: string; }
   export interface ArtOptions { /** Tint by the foreground colour. Always true for text rows; default false for images. */ tint?: boolean; }
   export interface RowRange { readonly y: number; readonly height: number; }
   export interface AtlasChanges { readonly resized: boolean; readonly sheet: RowRange | null; readonly lookup: RowRange | null; }

   export interface GlyphAtlas {
     readonly font: BakedFont;
     // Registering
     registerGlyph(name: string, shape: GlyphRows | ImageLike, options?: GlyphOptions): CustomGlyph;
     registerTile(name: string, image: ImageLike, options?: GlyphOptions): CustomGlyph;
     registerArt(name: string, art: GlyphRows | ImageLike, options?: ArtOptions): GlyphArt;
     // Looking up
     glyph(name: string): CustomGlyph | undefined;
     art(name: string): GlyphArt | undefined;
     coverage(char: string): 'exact' | 'fallback' | 'missing';
     // Reading (for the renderer)
     readonly sheetWidth: number;   // always 576
     readonly sheetHeight: number;  // 512, 1024 or 2048
     readonly pixels: Uint8Array;   // RGBA8, straight alpha, sheetWidth * sheetHeight * 4
     readonly lookup: Uint16Array;  // 65536 entries, uploaded as 256x256 R16UI
     readonly version: number;
     changesSince(version: number): AtlasChanges;
     subscribe(listener: () => void): () => void;
   }
   export const SLOTS_PER_ROW = 64;
   export const LOOKUP_SIZE = 256;
   export const SLOT_MASK = 0x1fff;
   export const COLOUR_BIT = 0x8000;
   export function createGlyphAtlas(options?: { font?: BakedFont }): GlyphAtlas;
   ```
   Layout, which the shader relies on:
   - Slot `s` has its top left pixel at `x = (s % 64) * 9`, `y = floor(s / 64) * 16`.
   - `lookup[id]` sits at texel `x = id & 255`, `y = id >> 8`. Low 13 bits are the slot; bit 15 is full colour; bits 13
     and 14 are 0.
   - Slot 0 is always empty, and `lookup[0]` is 0.

   Creating:
   - `font` defaults to `ibmVga9x16`. Fonts go in slots 1, 2, … in code point order. Throw if the font has any code point
     that `isBlankId` accepts or that is in 0xE000–0xF8FF. Start at the smallest of 512, 1024 and 2048 px high that holds
     slot 0 plus the font; throw if none does.
   - Unpack bits to 255,255,255 with alpha 255 or 0.
   - Keep `own: Map<number, number>` from id to lookup entry for real (non-fallback) glyphs. Fill the lookup with
     `resolveAll()`: for each id 1–65535, its `own` entry, else 0 if `isBlankId(id)`, else the `own` entry of
     `fallbackId(id, own.has)` (0 if that returns 0). Write only entries that differ, and mark their rows.
   - `version` is 1 once built, so a reader that starts at 0 gets everything.

   Registering, for all three methods. **Check everything first, and change nothing if it throws:**
   - `name` must not be empty. Glyphs, tiles and art share one set of names. A glyph and a tile may replace each other
     (both are one cell); replacing a glyph with art, or art with a glyph, throws.
   - `registerGlyph` and `registerTile` need exactly 9×16; otherwise throw giving the actual size and naming `registerArt`.
     `registerGlyph` passes images through `toWhite`; `registerTile` keeps the colours.
   - **New name, no `char`:** take the next unused id from `CUSTOM_GLYPH_FIRST` (0xE000) up. Past
     `CUSTOM_GLYPH_LAST` (0xF8FF), throw `no private characters left`.
   - **New name with `char`:** `ids = toGlyphIds(char)` from `codepoints.ts`. Throw unless `ids.length === 1` and
     `String.fromCharCode(ids[0]) === char.normalize('NFC')` (this catches emoji and control characters, which the helper
     substitutes). Also throw if the id is a space, a blank id or in 0xE000–0xF8FF.
     Throw if another name already claimed it. If the font has it, draw into its existing slot; characters that fall back
     to it then change too. If not, take a new slot, then run `resolveAll()`.
   - **Known name:** same `char` option as before, or none; a different one throws. Art must have the same `cols` and
     `rows`, else throw. Draw into the same slots and return the same object as the first call.
   - Art takes one new id and slot per cell, left to right then down, blank cells included. Check there is room for all of
     them first.
   - **New slots:** take the next free one. When the sheet is full, double its height: allocate a new array, copy the old,
     swap `pixels`, and mark the resize. If it would pass 2048 px (8,192 slots), throw `the glyph atlas is full`.
   - **Colour bit:** if a replacement changes a glyph from one-colour to full colour or back, update its `own` entry and
     every lookup entry that points at the same slot.
   - If any pixel, lookup entry or the size changed, raise `version` by exactly 1 for the whole call and then call the
     listeners once. An identical re-register changes nothing and calls nobody.

   Tracking and reading:
   - Keep the version of the last change per slot row (`Uint32Array(128)`), per lookup row (`Uint32Array(256)`), and of the
     last resize.
   - `changesSince(v)`: `resized` is `v < resizedAt`. If resized, `sheet` is `{ y: 0, height: sheetHeight }`; otherwise it
     is the smallest single range covering every slot row changed after `v`, in pixels (multiples of 16), or `null`.
     `lookup` is the same in texel rows. It never clears anything, so several readers can use it. Building the atlas counts
     as a resize at version 1.
   - `subscribe` returns an unsubscribe function that is safe to call twice. Call listeners from a copy of the set.
   - `coverage(char)`: `'exact'` if `own` has the id or it is blank; `'fallback'` if a lookalike or base letter is used;
     `'missing'` if it shows the missing-character glyph. Throw if
     `toGlyphIds(char).length !== 1`.

10. **`src/core/index.ts`**: export `createGlyphAtlas`, `decodeBakedFont`, `ibmVga9x16`, and the types `GlyphAtlas`, `CustomGlyph`,
    `GlyphArt`, `GlyphOptions`, `ArtOptions`, `GlyphRows`, `ImageLike`, `BakedFont`, `AtlasChanges`, `RowRange`. Keep the four layout
    constants internal; the renderer imports them from `../glyphs/atlas`.

11. **`demo/AtlasSheet.tsx`** and **`demo/App.tsx`**: when the page URL has `?atlas`, `App` shows `<AtlasSheet />`, and otherwise what it
    showed before. `AtlasSheet` makes an atlas, registers a one-colour heart, a full-colour tile and a 3×2 piece of art
    (all made in code), copies `pixels` to a `<canvas>` with `putImageData` at 2× (`image-rendering: pixelated`, dark grey
    behind), and redraws on `subscribe`. A key press replaces the heart's picture. This is a debug view that works before
    the renderer exists; keep it afterwards.

12. **Docs** (next section), then `npm test`, `npm run lint` and `npm run build`.

## Public API / Documentation Changes
- `DOCUMENTATION.md` 2.2 "Glyphs and fonts": everything exported in step 10, with an example of each register method and of
  `` `${heart.char} 12/20` ``; the lookalike rules and full table; the limits (6,400 private characters, 8,192 slots); and
  the notes below on saving names and loading images.
- Also there: the reading API (`pixels`, `lookup`, `version`, `changesSince`, `subscribe`) and the slot and lookup layout,
  for hosts writing custom shaders.
- `README.md`: a "Credits and licence" section with the font credit, a link to the licence file, and that the library's own
  code isn't covered by it.

## Compatibility
None needed. Everything is new.

## Tests
- `scripts/bake-font.test.ts`: reading the committed `.otb` gives 787 glyphs, 754 after `keepCode`, with 24,987 lit pixels
  in those 754. `A` matches the rows below. `│` lights columns 3 and 4 in all 16 rows; `█` lights all 144. Baking again gives exactly
  the committed `ibmVga9x16.ts`. A file without `EBDT` throws.
  ```
  ......... ......... ...#..... ..###.... .##.##... ##...##.. ##...##.. #######..
  ##...##.. ##...##.. ##...##.. ##...##.. ......... ......... ......... .........
  ```
- `bakedFont.test.ts`: round trip of a two-glyph font; each of the three throws.
- `fallback.test.ts`: every lookalike target is in the baked font and no source is; no source appears twice; `╭`→`┌`,
  `▇`→`█`, `★`→`*`, `☐`→`□`, `❤`→`♥`; `ǎ`→`a`; `漢`→U+FFFD; `?` when the font has no U+FFFD; 0 when it has neither.
- `shapes.test.ts`: bad rows and bad images throw; a 16×16 image splits into 2×1 cells with columns 7 and 8 of the second
  cell empty; a 9×17 image gives 1×2; `toWhite` keeps alpha.
- `atlas.test.ts`:
  - A new atlas: 576×512, version 1, `lookup[0]` is 0, `A`'s slot holds `A`'s pixels, `╭` and `┌` share an entry.
  - `changesSince(0)` covers everything; `changesSince(version)` is all `null` and not resized; one registration gives a
    16 px sheet range and a one-row lookup range; two readers at different versions each get the right range.
  - First private id is 0xE000 and `char` is U+E000; `glyph(name)` finds it; its colour bit is off for a glyph, on for a tile.
  - Replacing keeps `char` and slot, and raises the version once; the same pixels again raise nothing and notify nobody.
  - Glyph → tile flips the colour bit, also for characters falling back to that slot.
  - `char: '★'` makes ★ exact; `char: '*'` changes what ★ shows; a second name for the same `char` throws.
  - Art: ids, `lines`, one version step; a different size throws; art under a glyph's name throws.
  - Registering past 2,048 slots doubles the height, keeps old pixels and reports `resized`.
  - Running out of private characters throws and leaves `version` and `lookup` unchanged.
  - `subscribe`: called once per call that changed something; not after unsubscribing.

## Edge Cases & Notes
- **`codepoints.ts` comes from the text-buffer plan.** Use its `toGlyphIds`, `CUSTOM_GLYPH_FIRST`, `CUSTOM_GLYPH_LAST` and
  `REPLACEMENT_GLYPH`; don't write a second converter. It already exports a type called `Glyph` (`string | number`), which is
  why the registered kind is called `CustomGlyph` here.
- **The renderer must re-read `atlas.pixels` on every upload**, because growing replaces the array. It must treat a new
  `version` as a reason to redraw even when no cell changed.
- **Full-colour tiles** ignore the foreground's RGB, but its alpha still fades them. The renderer does this, not the atlas.
- **Bars are coarse.** With no eighth blocks in the font, `▏`–`▉` and `▂`–`▇` snap to the nearest shape it has, so a bar drawn
  with them moves in steps of about half a cell. `▁` in this font also sits one pixel above the bottom edge. A host that
  wants smooth bars can register its own, for example with `char: '▎'`.
- **Private characters depend on registration order.** Hosts should save names, never characters or ids.
- **Loading images is the host's job.** Document: `createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })`,
  draw to a canvas, `getImageData`. Without `colorSpaceConversion: 'none'`, PNGs with a colour profile shift their
  colours (a real bug in the dc-edit repo, fixed 2026-12-09). Canvas may round the RGB of partly transparent pixels slightly.
- **Emoji** become `�`. An emoji-style heart (`❤` plus U+FE0F) shows a heart and then one blank cell.
- **No warning for missing characters.** The buffer doesn't know the atlas and the atlas doesn't see text, so nothing can warn
  as text is written. `coverage()` lets a host check.
- **Other fonts:** all 15 of the pack's 9×16 `.otb` files bake. Only IBM VGA and ToshibaSat have the wide set; the rest have 294
  characters and no U+FFFD, so missing characters show `?`. The bake script isn't in the installed package, so a host
  runs it from a clone of this repo.
- **Memory:** 1.2 MB of pixels to start, 4.7 MB at most, plus 128 KB for the lookup.
- **Precedent:** the dc-edit plans `ascii-glyph-pack` and `square-ascii-font` use the same pattern (zero-dependency bake script,
  committed output, licence beside it). Their `.FON` reader only covers 256 characters, so it isn't reused.

## Testing Notes
Run `npm run dev` and open the page with `?atlas` on the URL. Check by eye:
- The font is crisp and complete: letters, accents, box lines, `☺♥♪`.
- The heart, the colour tile and the 3×2 art are at the end, and pressing a key changes the heart at once.

Fallbacks, tinting and icons inside text can only be seen once the shader renderer is built. Then try a line such as
`╭──╮ ★ ❤ ☐ ☑ 漢` and a label with a custom heart in it.
