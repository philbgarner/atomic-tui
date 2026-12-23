## Feature: Text Buffer
## Complexity: Moderate
## Recommended Model: sonnet

## Description
The grid as plain data: a glyph, two colours and an ownership flag per cell, with clipped drawing helpers, resize and
change tracking. A layer stack places several buffers over each other and answers "which layer is at this cell?".
Pure TypeScript, fully tested, with no rendering.

## Decided
- The screen is made of layers. Each has its own buffer, position, order and opacity, and the GPU draws each one
  separately; they are not merged.
- See-through text over other text shows both, overlapping.
- Colours in code are hex strings (`'#ffcc00'`, `'#ffcc0080'`) or packed numbers from `rgba()` and the other helpers.
- Box lines join existing lines only when asked (`join: true`).

## Affected Files
All new unless noted.
- `src/core/glyphs/codepoints.ts`: the one string-to-glyph-ids helper, reused by the glyph atlas.
- `src/core/buffer/color.ts`: colour parsing and packing.
- `src/core/buffer/box.ts`: border styles and line joining.
- `src/core/buffer/buffer.ts`: cell storage, drawing, regions and change tracking.
- `src/core/buffer/layers.ts`: layers, the layer stack and the hit test.
- `*.test.ts` beside each of the five.
- `src/core/index.ts` (from project setup): add the exports.
- `DOCUMENTATION.md`: section 2.1, and a new 2.1.1 for layers.

## Run Order
1. `project-setup`
2. **`text-buffer` (this plan)**: needs project setup's package, test and lint configuration, and `src/core/index.ts`.
3. `glyph-atlas`: reuses `codepoints.ts`.
4. `shader-renderer`: reads the buffer and stack through the version and subscribe API below.

## Implementation Steps

Nothing here may import React, use the DOM or WebGL, or import the atlas. Use the import-path and export style that
project setup established. Each step includes its test file; the cases are under **Tests**.

### 1. `src/core/glyphs/codepoints.ts`

A glyph id is a Unicode code point from 1 to 0xFFFF. 0 means "no glyph".

```ts
export type Glyph = string | number
export const NO_GLYPH = 0
export const REPLACEMENT_GLYPH = 0xfffd
export const CUSTOM_GLYPH_FIRST = 0xe000
export const CUSTOM_GLYPH_LAST = 0xf8ff

export function toGlyphIds(text: string): number[]
export function toGlyphId(glyph: Glyph): number
export function measureText(text: string): { cols: number; rows: number }
```

- `toGlyphIds`: call `text.normalize('NFC')`, then iterate with `for...of` (by code point). For each code point `cp`:
  - `cp > 0xffff`: push `0xfffd`.
  - `0xd800 <= cp <= 0xdfff` (a lone surrogate): push `0xfffd`.
  - `cp < 0x20`, or `0x7f <= cp <= 0x9f` (control characters, including tab, newline and NUL): push `0x20`.
  - otherwise push `cp`.
  - An empty string returns `[]`.
- `toGlyphId`:
  - number: if it is an integer from 0 to 0xffff and not from 0xd800 to 0xdfff, return it; otherwise return `0xfffd`.
    Numbers are not mapped to space, so `0` stays "no glyph".
  - string: return `toGlyphIds(glyph)[0] ?? 0`, so `''` is `0` and only the first character of a longer string counts.
  - Fast path before that: if `glyph.length === 1` and its char code is from 0x20 to 0x7e, return the char code.
- `measureText`: split on `/\r\n|\r|\n/`. `rows` is the number of lines and `cols` is the longest `toGlyphIds(line).length`.
  `''` gives `{ cols: 0, rows: 1 }`.

### 2. `src/core/buffer/color.ts`

A packed colour is an unsigned 32-bit number `0xRRGGBBAA` with straight alpha.

```ts
export type Color = string | number
export const TRANSPARENT = 0

export function rgba(r: number, g: number, b: number, a?: number): number   // r,g,b 0-255; a 0-1, default 1
export function rgb(r: number, g: number, b: number): number                // rgba(r, g, b, 1)
export function parseColor(text: string): number
export function toColor(color: Color): number
export function withAlpha(color: Color, a: number): number                   // a 0-1
export function unpackColor(color: Color): { r: number; g: number; b: number; a: number } // same ranges as rgba
```

- `rgba`: round and clamp r, g and b to 0-255. Alpha byte = `a * 255`, rounded and clamped to 0-255. Return
  `((r << 24) | (g << 16) | (b << 8) | alpha) >>> 0`. The `>>> 0` is required; without it, reds become negative numbers.
- `parseColor`: case-insensitive. Accept `#rgb`, `#rgba` (each digit doubled), `#rrggbb` (alpha ff), `#rrggbbaa`, and the
  word `transparent` (returns 0). Anything else throws `new Error('Invalid colour: "<text>"')`. No other CSS colour
  names and no `rgb(...)` strings.
- `toColor`: a number returns `color >>> 0`. A string goes through a module-level `Map<string, number>` cache in front of
  `parseColor`; when the map reaches 1024 entries, clear it before adding.
- `withAlpha`: `((toColor(color) & 0xffffff00) | alphaByte) >>> 0`, with the alpha byte computed as in `rgba`.
- `unpackColor`: `a` is the alpha byte divided by 255.

### 3. `src/core/buffer/box.ts`

```ts
export interface BorderChars {
  topLeft: Glyph; top: Glyph; topRight: Glyph
  left: Glyph; right: Glyph
  bottomLeft: Glyph; bottom: Glyph; bottomRight: Glyph
}
export type BorderStyle = 'single' | 'double' | 'double-horizontal' | 'double-vertical' | 'solid' | BorderChars
export type BorderIds = { [K in keyof BorderChars]: number }

export const ARM_UP = 0x03, ARM_RIGHT = 0x0c, ARM_DOWN = 0x30, ARM_LEFT = 0xc0, ARM_ALL = 0xff

export function borderIds(style: BorderStyle): BorderIds
export function armsOf(id: number): number
export function joinGlyph(existing: number, incoming: number, armMask?: number): number  // armMask default ARM_ALL
```

Named styles, in the order topLeft, top, topRight, left, right, bottomLeft, bottom, bottomRight:

| Style | Characters |
|---|---|
| `single` | `┌ ─ ┐ │ │ └ ─ ┘` |
| `double` | `╔ ═ ╗ ║ ║ ╚ ═ ╝` |
| `double-horizontal` | `╒ ═ ╕ │ │ ╘ ═ ╛` |
| `double-vertical` | `╓ ─ ╖ ║ ║ ╙ ─ ╜` |
| `solid` | `█` for all eight |

`borderIds` returns precomputed ids for a named style, and maps each entry through `toGlyphId` for a `BorderChars` object.

**Arms.** Each line character has four arms with a weight: 0 none, 1 single, 2 double. Pack them as
`up | right << 2 | down << 4 | left << 6`. The table, as `up right down left`:

```
─ 0101  │ 1010  ┌ 0110  ┐ 0011  └ 1100  ┘ 1001  ├ 1110  ┤ 1011  ┬ 0111  ┴ 1101  ┼ 1111
═ 0202  ║ 2020
╒ 0210  ╓ 0120  ╔ 0220    ╕ 0012  ╖ 0021  ╗ 0022
╘ 1200  ╙ 2100  ╚ 2200    ╛ 1002  ╜ 2001  ╝ 2002
╞ 1210  ╟ 2120  ╠ 2220    ╡ 1012  ╢ 2021  ╣ 2022
╤ 0212  ╥ 0121  ╦ 0222    ╧ 1202  ╨ 2101  ╩ 2202
╪ 1212  ╫ 2121  ╬ 2222
```

That is all 40 line characters in the font. Build two maps from it, id to arms and arms to id. `armsOf` returns 0 for
any other id.

**`joinGlyph`:**
1. `a = armsOf(existing)`, `b = armsOf(incoming)`. If either is 0, return `incoming`.
2. `b = b & armMask`. For each arm, the merged weight is `b`'s if non-zero, otherwise `a`'s.
3. If up and down are both non-zero and differ, set both to 2. Do the same for left and right. (No character mixes
   weights along one axis, so the heavier line wins.)
4. Return the id for the merged arms, or `incoming` if there is none. After step 3 every combination has a character,
   so the fallback only satisfies the type checker.

Example: `joinGlyph('║', '─', ARM_RIGHT)` is `╟`, and `joinGlyph('║', '─')` is `╫` (shown as characters; the function
takes ids).

### 4. `src/core/buffer/buffer.ts`

```ts
export const CELL_WORDS = 4
export const GLYPH_MASK = 0xffff
export const SOLID = 0x10000          // bit 16 of word 0
export const DEFAULT_FG = 0xaaaaaaff  // DOS light grey

export interface CellStyle {
  fg?: Color             // omitted: keep the cell's colour
  bg?: Color             // omitted: keep the cell's colour
  passThrough?: boolean  // default false; true = the cell does not belong to the UI
}
export interface LineOptions extends CellStyle { border?: BorderStyle; join?: boolean }  // default 'single', false
export interface BoxOptions extends LineOptions { fill?: Glyph | null }
export interface Cell { glyph: number; fg: number; bg: number; solid: boolean }

export interface CellPainter {
  readonly cols: number
  readonly rows: number
  put(x: number, y: number, glyph: Glyph | null, style?: CellStyle): void
  text(x: number, y: number, text: string, style?: CellStyle): void
  fill(x: number, y: number, cols: number, rows: number, glyph: Glyph | null, style?: CellStyle): void
  hline(x: number, y: number, length: number, options?: LineOptions): void
  vline(x: number, y: number, length: number, options?: LineOptions): void
  box(x: number, y: number, cols: number, rows: number, options?: BoxOptions): void
  clear(): void
  clear(x: number, y: number, cols: number, rows: number): void
  get(x: number, y: number): Cell | null
  region(x: number, y: number, cols: number, rows: number, scroll?: { x?: number; y?: number }): CellPainter
}

export interface TextBuffer extends CellPainter {
  readonly cells: Uint32Array
  readonly version: number
  readonly rowVersions: Float64Array   // one per row
  subscribe(listener: () => void): () => void
  isSolid(x: number, y: number): boolean
  resize(cols: number, rows: number): void
  toText(): string
}

export function createBuffer(cols: number, rows: number): TextBuffer
```

**Storage.** One `Uint32Array` of `cols * rows * 4`. Cell (x, y) starts at `(y * cols + x) * 4`:

| Word | Content |
|---|---|
| 0 | low 16 bits: glyph id, 0 = none. Bit 16: `SOLID`. Bits 17-31: reserved, always 0. |
| 1 | foreground, `0xRRGGBBAA`, straight alpha |
| 2 | background, same |
| 3 | reserved for a control/owner id. Drawing never touches it; `clear` sets it to 0. |

An all-zero cell is empty, see-through and not owned. `cells` and `rowVersions` are for reading only;
`resize` replaces both arrays, so readers must not keep a reference to them.

**Sizes.** `createBuffer` and `resize` floor both numbers and throw a `RangeError` if either is negative or not finite.
0 is allowed.

**Change tracking** (the renderer, input and animation rely on this)
- `version` starts at 1, and so does every row's version. A reader that starts with "last seen = 0" therefore reads
  everything the first time.
- Each public mutating call (`put`, `text`, `fill`, `hline`, `vline`, `box`, `clear`, `resize`), on the buffer or on a
  region of it, that changes at least one stored word does this **once**: `version += 1`, every changed row's version
  becomes the new `version`, then every subscriber is called.
- A call that changes nothing bumps nothing and calls no one. Compare words 0-2 before writing (0-3 for `clear`).
- Subscribers are called synchronously, with no arguments, after the data is complete. They should only set a flag or
  schedule a frame, and must not draw into the buffer. `subscribe` returns an unsubscribe function that is safe to call
  twice.
- `rowVersions` is a `Float64Array`, not a `Uint32Array`: at a thousand writes a frame a 32-bit counter would wrap
  in under a day.
- To read changes: `if (buffer.version !== seen)`, take each row with `rowVersions[y] > seen`, then `seen = buffer.version`.
  A reader that holds sized storage also compares `cols` and `rows` with its own.

**Writing one cell** (internal, used by every drawing call). Inputs: absolute x and y, a glyph id or `null`, and the
style already resolved to numbers.
1. Return if the cell is outside the painter's clip rectangle or outside the buffer's current size. Write the test as
   `if (!(x >= x0 && x < x1 && y >= y0 && y < y1)) return`, so NaN is rejected too.
2. Glyph: `null` keeps the stored glyph, otherwise use the id.
3. fg: use the given one, otherwise keep the stored one. **Exception:** if fg was omitted, the stored fg is exactly 0 and
   the glyph is not `null`, use `DEFAULT_FG`. Without this, `text(0, 0, 'hi')` on an empty buffer would be invisible.
4. bg: use the given one, otherwise keep the stored one.
5. `SOLID`: set it, or clear it if `passThrough` is true.
6. If words 0-2 are all unchanged, stop. Otherwise write them and mark the row as changed.

Colours replace what is stored; they never blend inside a buffer. Blending only happens between layers and with the game.

Resolve the style (including `toColor`, which can throw), glyph and border **before** writing the first cell, so an
invalid colour leaves the buffer untouched. Floor all positions and sizes. A size below 1 draws nothing. Work out the
clipped range before looping in `fill` and `clear`, so a huge rectangle costs only its visible part.

**Each call**
- `put`: one cell. Of a longer string only the first character is used.
- `text`: split on `/\r\n|\r|\n/`; line `i` starts at `(x, y + i)`. Each line goes through `toGlyphIds`, one cell per id.
  No wrapping. An empty line writes nothing.
- `fill`: every cell in the rectangle. `null` as the glyph recolours without changing characters (for hover highlights).
- `hline`: uses the border's `top` character. `vline`: uses its `left` character. With `join`, each cell's id becomes
  `joinGlyph(storedGlyph, id, mask)`:
  - `hline`: the first cell's mask is `ARM_RIGHT`, the last is `ARM_LEFT`, and the rest are `ARM_ALL`.
  - `vline`: the first is `ARM_DOWN`, the last is `ARM_UP`, and the rest are `ARM_ALL`.
  - Length 1: `ARM_ALL`.
  - First and last mean the line's own ends, not where clipping cut it.
- `box`:
  - `rows === 1`: draw as `hline`. Otherwise `cols === 1`: draw as `vline`. `fill` is ignored in both.
  - Otherwise draw the four corners and four edges, each with `ARM_ALL` when joining.
  - Interior: `fill` omitted leaves it untouched; otherwise fill it as `fill()` does, with the same style.
  - It must notify once, so build it from internal functions, not from the public methods.
- `clear(x, y, cols, rows)`: set all four words of each cell to 0. With no arguments, clear the whole clip rectangle: the
  whole buffer, or a region's visible area whatever its scroll.
- `get`: a new object, or `null` outside the clip rectangle or the buffer. On a region it takes local coordinates.
- `region(x, y, cols, rows, scroll)`: a painter whose drawing is clipped to that rectangle **and** to its parent's clip.
  - `region.cols` and `region.rows` are the requested size, at least 0, even if the parent clips part of it.
  - Local (0, 0) is the rectangle's top-left, shifted by the scroll: absolute x = parent origin + x - scroll.x + local x.
    So with `scroll.y = 3`, local row 3 is the first visible one.
  - Regions nest. They are cheap and meant to be made for each draw. One kept across a `resize` stays safe (step 1 checks
    the current size) but does not grow.
- `isSolid(x, y)`: floors both; false outside the buffer.
- `resize`: same size does nothing. Otherwise make a new array, copy the overlapping top-left part row by row (all four
  words), and leave new cells at zero. Every row counts as changed.
- `toText`: rows joined with `\n`, one character per cell from `String.fromCharCode`, a space for glyph 0, and trailing
  spaces kept. For tests and debugging.

### 5. `src/core/buffer/layers.ts`

```ts
export interface LayerProps {
  x: number          // whole cells
  y: number
  offsetX: number    // font pixels, for gliding
  offsetY: number
  order: number      // higher is in front
  opacity: number    // 0-1
  visible: boolean
}
export interface Layer extends Readonly<LayerProps> {
  readonly buffer: TextBuffer
  set(changes: Partial<LayerProps>): void
}
export type StackChange = 'layers' | 'cells'
export interface LayerHit { layer: Layer; x: number; y: number }   // x, y: the cell inside the layer's buffer

export interface LayerStack {
  readonly version: number
  readonly layers: readonly Layer[]    // back to front
  add(buffer: TextBuffer, props?: Partial<LayerProps>): Layer
  remove(layer: Layer): void
  raise(layer: Layer): void
  subscribe(listener: (change: StackChange) => void): () => void
  hitTest(col: number, row: number): LayerHit | null
}

export function createLayerStack(): LayerStack
```

- **Defaults:** 0 for `x`, `y`, `offsetX`, `offsetY` and `order`; `opacity` 1; `visible` true.
- **Validation** (`add` and `set`): floor `x` and `y`, and clamp `opacity` to 0-1. A number that is not finite throws a
  `RangeError` before anything changes. A key whose value is `undefined` counts as absent.
- **Order:** sort by `order`, then by when the layer was added. `raise` moves a layer in front of the others with the
  same `order`, never past a higher one. If it is already there, nothing happens.
- **`layers`** is a new array whenever the list or its order changes, and is never changed in place. A reader may loop
  over it while layers are added or removed.
- **`version`** starts at 1. It goes up by 1 for each `add`, `remove`, `raise` or `set` that changes something. It does
  **not** go up when cells change; buffers have their own versions. A `set` with identical values does nothing.
- **`subscribe`:** listeners are called synchronously, once per change, after it is complete:
  - `'layers'` when `version` went up.
  - `'cells'` when the buffer of a **visible** layer changed. A hidden layer's changes are not reported; showing it
    reports `'layers'`, and readers catch up from the buffer's version.
  - So one subscription to the stack is enough to know when to redraw.
- To do that, `add` subscribes to the buffer and `remove` unsubscribes. Two layers may share a buffer; its changes are
  then reported once per visible layer.
- **After `remove`:** the layer's `set` still updates its values but reports nothing. Calling `remove` or `raise` with a
  layer not in the stack does nothing.
- **`hitTest(col, row)`:** floor both. Go front to back, skipping layers that are hidden or have opacity 0. Return the
  first one where `buffer.isSolid(col - layer.x, row - layer.y)`, with those local coordinates; otherwise `null`.
  `offsetX` and `offsetY` are ignored, so a gliding layer is hit at its whole-cell position.

### 6. `src/core/index.ts`

Export everything declared in steps 1-5 except the internals `borderIds`, `armsOf`, `joinGlyph`, `BorderIds` and the
`ARM_*` constants.

### 7. `DOCUMENTATION.md`

See the next section.

## Public API / Documentation Changes
All of this is new.
- **2.1 Text buffer:** the glyph and colour types and helpers, `createBuffer`, every `CellPainter` and `TextBuffer`
  member, the cell format table, and the change-tracking rules with the reader example. State these plainly:
  - Omitted colours keep the cell's own.
  - A bare `0xffcc00` is **not** `#ffcc00`, because numbers include alpha. Use a string, `rgb()` or `rgba()`.
  - Every drawn cell, spaces included, takes clicks unless `passThrough` is set. A box without `fill` leaves its inside
    see-through and clickable through to the game.
  - Joining happens in shared cells, so a divider must start and end **on** the frame, not beside it.
  - Use `measureText`, not `.length`, to size text.
- **2.1.1 Layers:** `createLayerStack`, every `LayerStack` and `Layer` member, order, notifications and the hit test.

## Compatibility
None needed. This is new code.

## Tests
**`codepoints.test.ts`**
- ASCII and box characters map to their code points. `'e\u0301'` becomes one id, 0xe9.
- An emoji and a lone surrogate each become one 0xfffd. Tab, newline and NUL become 0x20. A U+E000 character is kept.
- `toGlyphId`: `''` is 0, `'AB'` is 0x41, 0 stays 0, and -1, 1.5, 0x10000, 0xd800 and NaN are 0xfffd.
- `measureText` for `''`, `'ab\ncde'`, `'a\r\nb'` and text containing an emoji.

**`color.test.ts`**
- All four hex forms, upper case, and `transparent`. Invalid text throws: `'red'`, `'#12345'`, `'#gggggg'`, `''`.
- `rgba(255, 204, 0, 0.5)` is `0xffcc0080`. Results are never negative. Channels clamp. `toColor(-1)` is `0xffffffff`.
- `withAlpha` keeps the colour, and `unpackColor` reverses `rgba`.
- More than 1024 different strings still parse correctly.

**`box.test.ts`**
- The table has 40 entries with unique arms, and every named style's characters.
- Joins: `║`+`─` right is `╟`; left is `╢`; both is `╫`. `│`+`─` is `┼`. `═`+`│` down is `╤`. `║`+`┌` is `╟` (the heavier
  line wins).
- Every pair of line characters gives a line character. A non-line on either side returns the incoming id.

**`buffer.test.ts`**
- A new buffer is all zero, with version 1. Word layout is checked directly in `cells`, including bit 16.
- Omitted fg and bg keep the stored ones. Default fg applies on an empty cell. An explicit transparent fg stays 0.
- `null` glyph recolours only. `passThrough` clears `SOLID`. Spaces set it.
- Drawing off each edge is clipped and never wraps to the next row. Fractions are floored. NaN and sizes below 1 do nothing.
- `text` with several lines. `box` at normal size, 2×2, 1×n, n×1 and 1×1; `fill` omitted, `' '` and `null`.
- `join`: a divider across a double frame gives `╟` and `╢`; two dividers cross as `┼`; without `join` it overwrites.
  A divider whose end is clipped away still uses the line's own ends.
- Regions: local coordinates, nesting, scroll in both directions, `clear()` on a scrolled region, `get` outside, and use
  after the buffer shrinks.
- Versions: one bump and one notification per call, including `box`. Only changed rows get the new version. Identical
  writes do nothing. Drawing through a region notifies the buffer's subscribers. Unsubscribing works, also twice.
- An invalid colour throws and leaves cells and version unchanged.
- `resize` larger, smaller, to 0 and to the same size; invalid sizes throw. `toText`.

**`layers.test.ts`**
- Defaults, flooring, clamping, and non-finite values throwing without changing anything.
- Order by `order`, then by when added. `raise` inside a group, and when already in front.
- `version` and `'layers'` for each kind of change, once per call; nothing for identical values.
- `'cells'` for a visible layer, none for a hidden or removed one, and no change to the stack's `version`.
- Moving a layer leaves its buffer's `version` alone.
- `layers` is a new array after a change, and the old one is untouched.
- `hitTest`: the front layer wins; gaps, `passThrough` cells, hidden layers and opacity 0 fall through; negative
  positions; local coordinates are right; offsets are ignored.

## Edge Cases & Notes
- **Box characters the font lacks:** rounded, heavy and dashed lines. They can be passed as `BorderChars`, but show the
  atlas fallback unless the host registers glyphs for them, and they never join.
- **Raw control-code glyphs:** strings turn control characters into spaces. The font's low glyphs (☺, ♥, ♪ and so on)
  are written as their normal Unicode characters.
- **Full-colour glyphs** ignore the foreground. The atlas knows which those are; the buffer does not.
- **Not in this feature:** wrapping, coloured spans within one string, shadows, titles on boxes, owner ids, blink or
  inverse flags.
- **For later plans:** input uses `hitTest` and word 3. Animation uses `layer.set` with `offsetX` and `offsetY`. A glide
  should set the new `x` and an opposite offset in the same `set` call, so there is no one-frame jump.
- **Local model:** steps 1, 2 and 3 are self-contained enough to hand over. Steps 4 and 5 are not.

## Testing Notes
There is nothing to see until the shader renderer exists. For this feature, check that `npm test` passes, and read
section 2.1 of `DOCUMENTATION.md` as if you were writing a window with it: does the API read the way you want? The real
manual test comes with the renderer: overlapping layers, joined dividers and moving a window.
