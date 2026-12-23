# atomic-tui documentation

The public API: everything a host app can use. Whoever changes the public API updates this file in the same change.

## 1. Overview

A text-mode UI library for the web. See `README.md` for the idea.

### Install

A host app takes the library as a git dependency at a version tag. The GitHub repository is
private, so whoever installs it needs access. If the install can't sign in to GitHub, run `gh auth setup-git` once.

```json
"dependencies": {
  "atomic-tui": "github:philbgarner/atomic-tui#v0.1.0"
}
```

The package builds itself on install (its `prepare` script), which needs Node 22.12 or newer. If your npm settings
block git dependencies or their install scripts, allow them for this package.

### Entry points

| Import | What it is |
| --- | --- |
| `atomic-tui` | The core: plain TypeScript, ESM. No React. |
| `atomic-tui/react` | The React layer, ESM only. |
| `atomic-tui/iife` | The core as a script file, `dist/atomic-tui.iife.js`, which sets `window.AtomicTui`. |

React 19 is an optional peer dependency, needed only for `atomic-tui/react`. TypeScript hosts need
`"moduleResolution": "bundler"`.

### `VERSION`

```ts
const VERSION: string
```

The library's version, the same as in its `package.json`. Exported from `atomic-tui` and `atomic-tui/react`, and
available as `window.AtomicTui.VERSION` in the IIFE build.

### Getting started

```tsx
import { Column, Text, TuiRoot } from 'atomic-tui/react';

<div style={{ position: 'relative', width: '100%', height: '100%' }}>
  <Game />
  <TuiRoot>
    <Column at="bottom-left" width={30}>
      <Text>HP 12/20</Text>
    </Column>
  </TuiRoot>
</div>
```

The element around `<TuiRoot>` needs a size and a `position`; the UI covers it. Without React:

```ts
import { column, createNode, createTui, text } from 'atomic-tui';

const { ui } = createTui({ container: document.querySelector<HTMLElement>('#game')! });
const health = createNode(text, { text: 'HP 12/20' });
const corner = createNode(column, { at: 'bottom-left', width: 30 });
corner.setChildren([health]);
ui.root.setChildren([corner]);

health.update({ text: 'HP 11/20' });   // replaces all props; drawn in the next frame
```

From here on, a change to a control redraws the screen by itself, and nothing runs while nothing changes. `createRenderer` (2.3) with
layers you draw yourself also works without any of this.

## 2. Core

### 2.1 Text buffer

The screen as plain data: a grid of cells, each with a glyph, a foreground colour, a background colour and a flag saying
whether the UI owns it. Nothing here renders.

```ts
const panel = createBuffer(30, 8);
panel.box(0, 0, 30, 8, { border: 'double', fg: '#ffcc00', bg: '#000080', fill: ' ' });
panel.hline(0, 2, 30, { join: true });            // starts and ends on the frame: ╟───╢
panel.text(2, 1, 'Inventory', { fg: '#ffffff' });
```

Things to know first:

- **Omitted colours keep the cell's own.** The one exception: a glyph drawn with no `fg` onto a cell whose foreground is
  fully zero gets `DEFAULT_FG`, so that it can be seen.
- **A bare `0xffcc00` is not `#ffcc00`,** because numbers include alpha (`0xRRGGBBAA`). Use a string, `rgb()` or `rgba()`.
- **Every drawn cell, spaces included, takes clicks** unless `passThrough` is set. A box without `fill` leaves its inside
  see-through, and clicks there go through to the game.
- **Joining happens in shared cells,** so a divider must start and end **on** the frame, not beside it.
- **Use `measureText`, not `.length`,** to size text.

#### Glyphs

```ts
type Glyph = string | number
const NO_GLYPH = 0
const REPLACEMENT_GLYPH = 0xfffd
const CUSTOM_GLYPH_FIRST = 0xe000
const CUSTOM_GLYPH_LAST = 0xf8ff
function toGlyphIds(text: string): number[]
function toGlyphId(glyph: Glyph): number
function measureText(text: string): { cols: number; rows: number }
```

A glyph id is a Unicode code point from 1 to 0xFFFF; 0 means "no glyph".

- `toGlyphIds` normalises to NFC and returns one id per code point. Code points above 0xFFFF (emoji) and lone surrogates
  become `REPLACEMENT_GLYPH`; control characters, including tab and newline, become a space.
- `toGlyphId` takes a string (only its first character counts; `''` is 0) or a number, which is kept if it is an integer
  from 0 to 0xFFFF outside the surrogates and is otherwise `REPLACEMENT_GLYPH`.
- `measureText` gives the size in cells of a text as `text()` draws it. `''` is `{ cols: 0, rows: 1 }`.

#### Colours

```ts
type Color = string | number
const TRANSPARENT = 0
function rgba(r: number, g: number, b: number, a?: number): number   // r, g, b 0-255; a 0-1, default 1
function rgb(r: number, g: number, b: number): number
function parseColor(text: string): number
function toColor(color: Color): number
function withAlpha(color: Color, a: number): number                  // a 0-1
function unpackColor(color: Color): { r: number; g: number; b: number; a: number }
```

A packed colour is an unsigned 32-bit number `0xRRGGBBAA` with straight alpha. `parseColor` accepts `#rgb`, `#rgba`,
`#rrggbb`, `#rrggbbaa` and `transparent`, in any case, and throws an `Error` for anything else (no other colour names, no
`rgb(...)` strings). `toColor` takes either form. Channels are rounded and clamped. `unpackColor` uses the ranges of `rgba`.

#### Buffers

```ts
function createBuffer(cols: number, rows: number): TextBuffer
```

Sizes are floored; 0 is allowed; a negative or non-finite size throws a `RangeError`.

`CellPainter`, the drawing surface shared by buffers and regions:

| Member | What it does |
| --- | --- |
| `cols`, `rows` | Size in cells. |
| `put(x, y, glyph, style?)` | One cell. A `null` glyph keeps the character and changes only the style. |
| `text(x, y, text, style?)` | Text from `(x, y)`. Newlines start a new row at `x`. No wrapping. |
| `fill(x, y, cols, rows, glyph, style?)` | Every cell of a rectangle. A `null` glyph recolours, for hover highlights. |
| `hline(x, y, length, options?)` | A horizontal line in the border's `top` character. |
| `vline(x, y, length, options?)` | A vertical line in the border's `left` character. |
| `box(x, y, cols, rows, options?)` | A frame. One row or column draws a line and ignores `fill`. |
| `clear()` / `clear(x, y, cols, rows)` | Empty the cells: no glyph, no colour, not owned. |
| `get(x, y)` | A new `Cell` `{ glyph, fg, bg, solid }`, or `null` outside. |
| `region(x, y, cols, rows, scroll?)` | A painter clipped to a rectangle. |

```ts
interface CellStyle { fg?: Color; bg?: Color; passThrough?: boolean }   // passThrough: default false
interface LineOptions extends CellStyle { border?: BorderStyle; join?: boolean }   // 'single', false
interface BoxOptions extends LineOptions { fill?: Glyph | null }
interface Cell { glyph: number; fg: number; bg: number; solid: boolean }
```

Positions and sizes are floored. Drawing is clipped and never wraps; a size below 1 or a `NaN` draws nothing. An invalid
colour throws before any cell is written. Colours replace what is stored; blending happens only between layers and with the
game. `box` without `fill` leaves the inside as it was; `fill: null` recolours it.

**Regions.** Local `(0, 0)` is the rectangle's top left, shifted back by `scroll` (`{ x?, y? }`): with `scroll.y = 3`,
local row 3 is the first visible one. A region is also clipped by its parent, though `cols` and `rows` report the size
asked for. Regions nest, are cheap, and are meant to be made for each draw; one kept across a `resize` stays safe but does
not grow. `clear()` on a region empties its visible area.

**Borders.** `BorderStyle` is `'single'` (`┌─┐`), `'double'` (`╔═╗`), `'double-horizontal'` (`╒═╕`), `'double-vertical'`
(`╓─╖`), `'solid'` (`█`), or a `BorderChars` object with `topLeft`, `top`, `topRight`, `left`, `right`, `bottomLeft`,
`bottom` and `bottomRight`. With `join: true`, a line character merges with the one already in the cell (`║` crossed by
`─` gives `╫`); where a single and a double arm would meet along one direction, double wins. Along a shared edge the line drawn last
replaces the old one, so a single line joined over a double one becomes single: draw the double line last to keep it. A line's two end cells only join inwards.
Only the font's 40 single and double line characters join; rounded, heavy and dashed ones never do.

`TextBuffer` adds:

| Member | What it does |
| --- | --- |
| `cells` | The `Uint32Array` of cell data, for reading. `resize` replaces it. |
| `version` | Goes up once for each call that changes something. Starts at 1. |
| `rowVersions` | `Float64Array`, per row: the `version` of its last change. `resize` replaces it. |
| `subscribe(listener)` | Called after each change. Returns an unsubscribe function, safe to call twice. |
| `isSolid(x, y)` | Whether the UI owns the cell; false outside. |
| `resize(cols, rows)` | Keeps the overlapping top left; new cells are empty. |
| `toText()` | The characters as rows joined with `\n`, for tests and debugging. |

#### Cell format

Cell `(x, y)` starts at `(y * cols + x) * CELL_WORDS` (`CELL_WORDS` is 4).

| Word | Content |
| --- | --- |
| 0 | Low 16 bits (`GLYPH_MASK`): glyph id, 0 = none. Bit 16 (`SOLID`): owned by the UI. Bits 17-31: reserved, 0. |
| 1 | Foreground, `0xRRGGBBAA`, straight alpha. |
| 2 | Background, same. |
| 3 | Which control drew the cell, set only by the control tree; otherwise 0. Other drawing leaves it alone; `clear` sets it to 0. |

An all-zero cell is empty, see-through and not owned.

#### Change tracking

A call that changes nothing bumps nothing and calls no one. Otherwise `version` goes up by 1, each changed row takes the
new `version`, and the subscribers are called synchronously with no arguments. A subscriber should only set a flag or
schedule a frame, and must not draw into the buffer. To read the changes:

```ts
let seen = 0;
function update() {
  if (buffer.version === seen) return;
  for (let y = 0; y < buffer.rows; y++) {
    if (buffer.rowVersions[y] > seen) readRow(y);
  }
  seen = buffer.version;
}
```

A reader that holds sized storage also compares `cols` and `rows` with its own.

#### 2.1.1 Layers

The screen is a stack of layers, each with its own buffer. They are drawn separately, not merged: see-through text over
other text shows both, overlapping.

```ts
const stack = createLayerStack();
const window1 = stack.add(panel, { x: 4, y: 2, order: 1 });
window1.set({ x: 10 });
stack.hitTest(12, 3);   // { layer: window1, x: 2, y: 1 } if that cell of the panel is owned
```

```ts
function createLayerStack(): LayerStack
interface LayerProps { x: number; y: number; offsetX: number; offsetY: number; order: number; opacity: number; visible: boolean }
type StackChange = 'layers' | 'cells'
interface LayerHit { layer: Layer; x: number; y: number }   // x, y: the cell inside the layer's buffer
```

A `Layer` has a readonly `buffer`, a readonly view of each `LayerProps` value, and `set(changes)`.

| Property | Meaning | Default |
| --- | --- | --- |
| `x`, `y` | Position in whole cells (floored). | 0 |
| `offsetX`, `offsetY` | Extra offset in font pixels, for gliding. | 0 |
| `order` | Higher is in front. | 0 |
| `opacity` | Clamped to 0-1. | 1 |
| `visible` | Whether it is drawn. | true |

A non-finite number passed to `add` or `set` throws a `RangeError` and changes nothing. A key set to `undefined` counts as
absent.

| `LayerStack` member | What it does |
| --- | --- |
| `layers` | Back to front, by `order` and then by when added. A new array after a change, safe to loop over. |
| `add(buffer, props?)` | Returns the new `Layer`. Two layers may share a buffer. |
| `remove(layer)` | Takes it out. Its `set` still updates its values but reports nothing. |
| `raise(layer)` | Puts it in front of the others with the same `order`. |
| `version` | Starts at 1; up by 1 for each `add`, `remove`, `raise` or `set` that changes something. Cell changes don't count. |
| `subscribe(listener)` | Listener gets `'layers'` or `'cells'`. Returns an unsubscribe function, safe to call twice. |
| `hitTest(col, row)` | The front-most layer owning that screen cell, or `null`. |

`'layers'` means `version` went up; `'cells'` means the buffer of a visible layer changed (a hidden layer's changes are not
reported; showing it reports `'layers'`, and readers catch up from the buffer's version). One subscription to the stack is
enough to know when to redraw. `remove` and `raise` do nothing for a layer that is not in the stack.

`hitTest` skips hidden layers, layers with opacity 0 and cells that are not owned. It ignores `offsetX` and `offsetY`, so a
gliding layer is hit at its whole-cell position. To glide without a one-frame jump, set the new `x` and an opposite
`offsetX` in the same `set` call.

### 2.2 Glyphs and fonts

The atlas is one in-memory picture of every glyph, which the renderer uploads. It starts with the built-in IBM VGA 9×16
font, and a host can add its own glyphs, tiles and multi-cell art at any time. It does not touch the DOM or WebGL.

```ts
const atlas = createGlyphAtlas();

// A one-colour glyph, tinted by the foreground: rows of '#' (lit) and '.' or space (empty).
const heart = atlas.registerGlyph('heart', [
  '.........', '.........', '.........', '.........', '.##...##.', '####.####', '#########', '#########',
  '.#######.', '..#####..', '...###...', '....#....', '.........', '.........', '.........', '.........',
]);
panel.text(2, 1, `${heart.char} 12/20`, { fg: '#ff5555' });

// A full-colour tile: a 9×16 image that keeps its own colours.
const gem = atlas.registerTile('gem', gemImage);

// Bigger art spans several cells. `lines` are ordinary strings.
const logo = atlas.registerArt('logo', logoImage);
logo.lines.forEach((line, i) => panel.text(2, 3 + i, line));
```

#### Creating

```ts
function createGlyphAtlas(options?: { font?: BakedFont }): GlyphAtlas   // default font: ibmVga9x16
const ibmVga9x16: BakedFont
function decodeBakedFont(src: { name: string; credit: string; codePoints: string; bits: string }): BakedFont
interface BakedFont { readonly name: string; readonly credit: string; readonly codePoints: Uint16Array; readonly bits: Uint8Array }
```

One font serves the whole screen. `ibmVga9x16` has 754 characters. A `BakedFont` holds its code points in ascending order
and 18 bytes per glyph: 144 pixels row by row from the top left, most significant bit first, with no padding.
`decodeBakedFont` reads the base64 form (code points as little-endian 16-bit values) and throws on broken data.
`createGlyphAtlas` throws for a font that has glyphs at control, zero-width or private code points, or too many glyphs.

To bake another 9×16 `.otb` font, run this from a clone of this repository (the script is not in the installed package),
then pass the exported font to `createGlyphAtlas`:

```bash
node scripts/bake-font.mjs my.otb myFont.ts --name "My font" --export myFont --credit "..." [--licence "..."] [--import atomic-tui]
```

#### Registering

```ts
registerGlyph(name: string, shape: GlyphRows | ImageLike, options?: GlyphOptions): CustomGlyph
registerTile(name: string, image: ImageLike, options?: GlyphOptions): CustomGlyph
registerArt(name: string, art: GlyphRows | ImageLike, options?: ArtOptions): GlyphArt
glyph(name: string): CustomGlyph | undefined
art(name: string): GlyphArt | undefined

type GlyphRows = readonly string[]
interface ImageLike { readonly width: number; readonly height: number; readonly data: Uint8Array | Uint8ClampedArray }
interface GlyphOptions { char?: string }
interface ArtOptions { tint?: boolean }
interface CustomGlyph { readonly name: string; readonly char: string; readonly id: number }
interface GlyphArt { readonly name: string; readonly cols: number; readonly rows: number; readonly lines: readonly string[] }
```

- `ImageLike` is RGBA with straight alpha, so a canvas `ImageData` can be passed as it is.
- `registerGlyph` and `registerTile` take exactly 9×16. A glyph keeps only the alpha of an image; a tile keeps the colours.
- `registerArt` cuts art of any size into cells, left to right then down, padding the right and bottom edges with
  transparency. Text rows are always tinted by the foreground; images keep their colours unless `tint` is set.
- Each new glyph, and each cell of art, gets a private character (`char`), usable in any string. With the `char` option the
  glyph draws a real character instead, replacing the font's picture or adding one the font lacks; characters that fall
  back to it change too. It must be a single character below U+10000, not a space, invisible or private one.
- **Registering a known name again replaces the picture everywhere it shows** and returns the same object. A glyph and a
  tile may replace each other. Art must keep its size in cells, and cannot swap with a glyph. Leave `char` out or repeat
  the first one. There is no removal.
- A call that throws changes nothing.
- Limits: 6,400 private characters, and 8,192 slots in the whole atlas, font included.

**Save names, not characters.** Private characters depend on the order of registration, so saved data should hold names
and look them up with `glyph(name)` or `art(name)`.

**Loading images is the host's job.** Decode with
`createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })`, draw to a canvas and call
`getImageData`. Without `colorSpaceConversion: 'none'`, PNGs with a colour profile shift their colours. A canvas may round
the colour of partly transparent pixels slightly.

#### Missing characters

```ts
coverage(char: string): 'exact' | 'fallback' | 'missing'   // throws unless given one character
```

A character the atlas lacks shows, in this order: its lookalike from the table below, the letter under its accents
(`ǎ` shows `a`), or `�` (`?` in a font without it). A symbol negated with a slash, such as `≰`, never shows as
its opposite. Control codes, combining marks without a composed letter, zero-width characters and variation selectors show
nothing. Emoji become `�` before they reach the atlas, and an emoji-style heart (`❤` plus U+FE0F) shows a heart and then
one blank cell. Nothing warns as text is written; use `coverage()` to check.

| Shows | For |
| --- | --- |
| `─` | ━┄┅┈┉╌╍╴╶╸╺╼╾ |
| `│` | ┃┆┇┊┋╎╏╵╷╹╻╽╿▏▕ |
| `┌` | ┍┎┏╭ |
| `┐` | ┑┒┓╮ |
| `└` | ┕┖┗╰ |
| `┘` | ┙┚┛╯ |
| `├` | ┝┞┟┠┡┢┣ |
| `┤` | ┥┦┧┨┩┪┫ |
| `┬` | ┭┮┯┰┱┲┳ |
| `┴` | ┵┶┷┸┹┺┻ |
| `┼` | ┽┾┿╀╁╂╃╄╅╆╇╈╉╊╋ |
| `/` | ╱ |
| `\` | ╲ |
| `X` | ╳☒ |
| `▁` | ▂ |
| `▄` | ▃▅▖▗ |
| `█` | ▆▇▉▊▙▛▜▟ |
| `▌` | ▋▍▎ |
| `▀` | ▔▘▝ |
| `▒` | ▚▞ |
| `*` | ★☆✦✧✶✱ |
| `✓` | ✔ |
| `x` | ✕✗✖✘ |
| `□` | ☐ |
| `■` | ☑◼ |
| `♥` | ❤♡ |
| `◊` | ◆◇ |
| `►` | ▶▸▷ |
| `◄` | ◀◂◁ |
| `▲` | ▴△ |
| `▼` | ▾▽ |
| `●` | ⚫⬤ |
| `○` | ⚪◯ |
| `→` | ⇒➜➔ |
| `←` | ⇐ |
| `↑` | ⇑ |
| `↓` | ⇓ |
| `♫` | ♬ |
| `♪` | ♩ |
| `☼` | ☀⚙ |
| `…` | ⋯ |
| `-` | U+2011 (non-breaking hyphen) |
| space | U+2002-U+200A, U+202F, U+3000 (wide and narrow spaces) |

With no eighth blocks in the font, `▏`–`▉` and `▂`–`▇` snap to the nearest shape it has, so a bar drawn with them moves in
steps of about half a cell. For smooth bars, register your own glyphs, for example with `char: '▎'`.

#### Reading the atlas

For the renderer, and for hosts writing custom shaders.

```ts
readonly font: BakedFont
readonly sheetWidth: number     // 576
readonly sheetHeight: number    // 512, 1024 or 2048
readonly pixels: Uint8Array     // RGBA8, straight alpha; growing replaces the array
readonly lookup: Uint16Array    // 65536 entries, uploaded as 256x256 R16UI
readonly version: number        // starts at 1
changesSince(version: number): AtlasChanges
subscribe(listener: () => void): () => void

interface AtlasChanges { readonly resized: boolean; readonly sheet: RowRange | null; readonly lookup: RowRange | null }
interface RowRange { readonly y: number; readonly height: number }
```

- Slot `s` has its top left pixel at `x = (s % 64) * 9`, `y = floor(s / 64) * 16`. Slot 0 is always empty.
- `lookup[id]` is texel `x = id & 255`, `y = id >> 8`. The low 13 bits are the slot; bit 15 means full colour (ignore the
  foreground's colour, but not its alpha); bits 13 and 14 are 0. `lookup[0]` is 0.
- `version` goes up once for each call that changes a pixel, a lookup entry or the size. Listeners are then called once.
- `changesSince(v)` gives the rows changed after version `v`: `sheet` in pixels, `lookup` in texels, or `null`. When
  `resized` is true, `sheet` is the whole sheet. Start at 0 to get everything. It clears nothing, so several readers can
  use it.
- Read `pixels` again on every upload, and redraw on a new `version` even if no cell changed.

### 2.3 Rendering and effects

The renderer draws a layer stack with WebGL2 on a see-through canvas over the game. `createTui` (section 3) makes one for you.
On its own:

```ts
import { createBuffer, createGlyphAtlas, createLayerStack, createRenderer } from 'atomic-tui';

const atlas = createGlyphAtlas();
const layers = createLayerStack();
const renderer = createRenderer({ container: document.querySelector<HTMLElement>('#game')!, layers, atlas });

const screen = createBuffer(renderer.grid.cols, renderer.grid.rows);
layers.add(screen);
const paint = () => screen.text(1, 1, 'Hello', { fg: '#ffffff', bg: '#000080' });
paint();
renderer.onGridChange((grid) => {
  screen.resize(grid.cols, grid.rows);
  paint();
});
```

```ts
function createRenderer(options: RendererOptions): Renderer

interface RendererOptions {
  container: HTMLElement;
  layers: LayerStack;
  atlas: GlyphAtlas;
  scale?: number;               // default 2
  scheduler?: FrameScheduler;   // default: the shared `frames`
}
interface GridMetrics { cols: number; rows: number; scale: number; left: number; top: number }
interface PixelRect { x: number; y: number; width: number; height: number }
```

`createRenderer` adds a canvas with the class `atomic-tui-canvas`, which fills the container and lets every pointer event
through. The container must be in the page and have a size of its own; if its `position` is `static`, it becomes `relative`.
It throws a `RangeError` for a scale that is not a number above 0, and an `Error` when the browser has no WebGL2.

| `Renderer` member | What it does |
| --- | --- |
| `canvas` | The canvas. |
| `grid` | The current `GridMetrics`, ready as soon as `createRenderer` returns. |
| `setScale(scale)` | Changes the text size at once. Throws like `createRenderer`. |
| `onGridChange(fn)` | Calls `fn(grid)` when any field of the grid changes, before it is drawn. Returns an unsubscribe function. |
| `requestDraw()` | Draws in the next frame. Only needed for changes the renderer cannot see. |
| `drawNow()` | Draws at once and drops the pending draw. |
| `clientToCell(clientX, clientY)` | The screen cell `{ x, y }` under a pointer event's position, or `null` outside the grid. |
| `cellToClient(x, y)` | A screen cell's rectangle in client (CSS) pixels. Cells outside the grid are allowed. |
| `addEffect(effect, target?, params?)` | Runs a shader over the picture. Returns an `EffectHandle`. See Effects. |
| `effectsEnabled` | `false` draws as if there were no effects. Default `true`. |
| `destroy()` | Removes the canvas and frees the GPU. Safe to call twice. |

**Size.** The `scale` option is a multiple of the font's 9×16 size in CSS pixels. It is multiplied by `devicePixelRatio` and
rounded to a whole number, at least 1, so that text stays sharp; `grid.scale` is that result, in device pixels per font pixel.
The grid has as many whole cells as fit, at least 1×1, and is centred. `grid.left` and `grid.top` are the strip beside it
in device pixels. Only a screen effect draws in the strip; otherwise the game shows through.

**Resizing buffers is the host's job.** The renderer never resizes one. Resize full-screen buffers in `onGridChange`, and move
windows back on screen there if they need it. Listeners run in the order they were added. While the container is hidden, the
grid keeps its last value; a container that starts hidden gives a 1×1 grid until it is shown.

**Colours.** Each layer is drawn over the ones behind it, and the result over the game, blending in ordinary sRGB as CSS does.
Within a cell, the glyph goes over the background, each with its own alpha. A see-through foreground therefore shows the
cell's background and does not cut a hole to the game. Full-colour glyphs ignore the foreground's colour but follow its alpha.
A layer's `opacity` fades its glyphs and backgrounds together. Layers sit on whole device pixels, also while gliding.

**Limits.** A buffer wider or taller than the GPU's largest texture (at least 2048 cells) is not drawn and logs one error.

**Lost context.** When the browser takes the GPU context away, the canvas is blank until it gives it back; then everything is
uploaded and drawn again. The host does nothing.

**Destroying.** `destroy` puts back the container's `position`. The layers and the atlas are the host's and stay usable with
another renderer. Afterwards `requestDraw`, `drawNow`, `setScale`, `addEffect` and effect handles do nothing.

#### Effects

An effect is a shader over the finished picture: on the whole screen, one layer or a rectangle of cells.

```ts
renderer.addEffect(crt);                                                   // the screen
const shine = renderer.addEffect(glow, { layer: window1 }, { radius: 8 });
renderer.addEffect(wave, { x: 2, y: 4, cols: 20, rows: 3 });
shine.set({ strength: 0.5 });
shine.remove();
```

```ts
type EffectTarget = 'screen' | { layer: Layer } | CellRect        // default 'screen'
interface CellRect { x: number; y: number; cols: number; rows: number }   // screen cells, floored
type EffectValue = number | string | readonly number[]            // a string is a hex colour; an array has 2 to 4 numbers
type EffectParams = Readonly<Record<string, EffectValue>>
```

| `EffectHandle` member | What it does |
| --- | --- |
| `params` | The current settings. |
| `set(params)` | Changes only the given settings, and draws if one differs. |
| `enabled` | Turns it off without removing it. Default `true`. |
| `remove()` | Takes it off. Safe to call twice. |

**Order.** Each layer's effects run first, then rectangles, then the screen; on one target, in the order added. A layer's
`opacity` is applied after its effects, so a glow fades with its window.

**Ready-made effects.** Every setting is a number unless noted.

| Effect | Setting | Default | Range |
| --- | --- | --- | --- |
| `crt`: a flat old monitor | `scanlines` | 0.25 | 0-1 |
| | `glow` | 0.4 | 0-1 |
| | `corners` (darkness) | 0.35 | 0-1 |
| `glow`: light around bright glyphs | `strength` | 1 | 0 and up |
| | `radius` | 5 | 0-63 font pixels |
| `wave`: rows sway sideways, animated | `amplitude` | 2 | up to 64 font pixels |
| | `waveLength` | 48 | font pixels, not 0 |
| | `speed` | 0.5 | waves per second |
| `dissolve`: breaks up into font pixels | `progress` | 0 | 0 (untouched) to 1 (gone) |
| | `edge` (how much of it burns) | 0.15 | 0-1 |
| | `edgeColor` | `'#ffb333'` | a hex colour |

`wave` and `dissolve` work in whole font pixels, so text stays sharp. `glow` lights only bright pixels: a dark panel has no
halo. Animate a setting with the animator:

```ts
const burn = renderer.addEffect(dissolve, { layer: window1 });
animations.play({ duration: 600, onUpdate: (progress) => burn.set({ progress }) });
```

**Rules and limits**

- Effects see only the UI, never the game's picture. They can paint over the game: black at half alpha darkens both alike.
- They never change hit testing: clicks land on the undistorted cells, also in a dissolved window.
- An effect goes away with its layer. A layer that is not in the stack throws an `Error`.
- An unknown setting, a different kind of value than the default, or a number that is not finite throws and changes nothing.
- Effects survive a lost context.
- An animated effect draws every frame while it is visible and enabled; other effects cost nothing while the screen is still.
  Reduced motion doesn't stop them: set `effectsEnabled = false` for that.
- A layer or rectangle larger than the GPU's largest texture is drawn without its effects.

#### Writing an effect

```ts
interface EffectDef {
  name: string                  // for error messages
  glsl: string                  // must define: vec4 effect(vec2 pos)
  params?: EffectParams         // the settings and their defaults
  margin?: number | ((params: EffectParams) => number)   // font pixels drawn outside a layer; default 0, at most 64
  animated?: boolean            // draw every frame; default false
}
function defineEffect(def: EffectDef): EffectDef   // checks it and gives it back
```

```ts
const pulse = defineEffect({
  name: 'pulse',
  params: { tint: '#ff3030', speed: 1 },
  animated: true,
  glsl: `
    vec4 effect(vec2 pos) {
      vec4 c = picture(pos);
      float k = 0.5 + 0.5 * sin(6.2831853 * u_time * speed);
      return mix(c, premultiply(tint) * c.a, k * 0.5);
    }`,
});
renderer.addEffect(pulse, { layer: window1 }, { speed: 2 });
```

`effect` gives the colour of one device pixel, in GLSL ES 3.00. `pos` is in font pixels from the target's top left, y down, with
fractions; `floor(pos)` is one font pixel. **Colours are premultiplied**, both what `picture` gives and what `effect` returns:
red at half alpha is `vec4(0.5, 0.0, 0.0, 0.5)`.

| Available | What it is |
| --- | --- |
| `vec4 picture(vec2 pos)` | The picture so far; see-through outside it. |
| `uvec4 cellAt(vec2 pos)` | The layer's cell there, as in Cell format. All 0 outside, and on rectangles and the screen. |
| `vec4 over(vec4 top, vec4 bottom)` | One colour over another. |
| `vec4 screen(vec4 a, vec4 b)` | Adds light without going over 1. |
| `float random(vec2 p)` | 0 to 1, fixed for each font pixel. |
| `vec4 halo(vec2 pos, float radius)` | The blurred light of the bright pixels around. Reads 32 pixels. |
| `vec4 unpackColour(uint c)` | A colour word of a cell as straight alpha. |
| `vec4 premultiply(vec4 c)` | Straight alpha to premultiplied. |
| `vec2 u_size` | The target's size in font pixels. |
| `float u_scale` | Device pixels per font pixel. |
| `float u_time` | Seconds since the effect was first drawn. |

- Each setting is a uniform of its own name: a number is a `float`, a colour a `vec4` with straight alpha, an array a `vec2` to
  `vec4`. Names are letters and digits, start in lower case, and can't be one of the functions above, `effect`, `main`,
  `glyphColour` or `gridColour`; `defineEffect` throws for those.
- `margin` gives an effect room to draw outside its layer. Margins of effects on one layer add up. It does nothing on other
  targets: a rectangle's effect stops at its edge.
- A screen effect also covers the strip beside the grid, where `pos` is negative or beyond `u_size`.
- A GLSL error throws from `addEffect` with the effect's name; the line numbers are those of `glsl`. While the context is lost
  it is logged at the first draw instead, and the effect is skipped.

### 2.4 Animation

#### Frame scheduler

Everything shares one scheduler, `frames`, so that a page asks the browser for at most one frame at a time.

```ts
const frames: FrameScheduler
function createFrameScheduler(source?: FrameSource): FrameScheduler   // default source: requestAnimationFrame

type FrameTask = (time: number) => void
type FramePhase = 'update' | 'paint' | 'draw'
interface FrameSource { request(callback: (time: number) => void): number; cancel(handle: number): void }
```

| `FrameScheduler` member | What it does |
| --- | --- |
| `request(task, phase?)` | Runs `task` once in the next frame. Asking twice runs it once. Default phase: `'update'`. |
| `cancel(task)` | Drops it from every phase, also in the middle of a frame. |
| `flush(time?)` | Runs the frame now. Does nothing when called from a task. Default time: `performance.now()`. |

A frame runs `'update'` (move animations on), then `'paint'` (write cells), then `'draw'` (the GPU). A task requested for a later
phase runs in the same frame; one requested for the current or an earlier phase waits for the next.

```ts
const step = (time: number) => {
  layer.set({ offsetY: Math.sin(time / 200) * 4 });
  if (moving) frames.request(step);   // tasks run once, so an animation asks again
};
frames.request(step);
```

A task that throws does not stop the others; the first error is thrown again at the end of the frame. Pass your own
`FrameSource` to drive frames from a game loop or a test.

#### Animator

Timed changes. One animator ticks everything, in the `'update'` phase, and nothing runs while nothing is animating.

```ts
const animations: Animator                               // the shared one
function createAnimator(options?: AnimatorOptions): Animator

interface AnimatorOptions {
  scheduler?: FrameScheduler        // default: the shared `frames`
  reducedMotion?: boolean | null    // default null: follow the system
  motionQuery?: MotionQuery | null  // a stand-in for matchMedia(...), for tests; null: none
}
interface MotionQuery {
  readonly matches: boolean
  addEventListener(type: 'change', listener: () => void): void
  removeEventListener(type: 'change', listener: () => void): void
}
```

| `Animator` member | What it does |
| --- | --- |
| `play(options)` | Starts an animation and returns its handle. |
| `reducedMotion` | Whether timed animations are being skipped. |
| `setReducedMotion(value)` | `true` or `false` overrides the system; `null` follows it again. |
| `speed`, `setSpeed(speed)` | Default 1; 0.1 is slow motion; 0 pauses. Negative or non-finite throws a `RangeError`. |
| `destroy()` | Cancels everything and stops listening. Later `play` calls end at once. |

```ts
interface PlayOptions {
  duration?: number      // ms for one pass; default DEFAULT_DURATION (150)
  delay?: number         // ms before the first pass; default 0
  ease?: Easing          // default linear
  repeat?: number        // passes in total; default 1; Infinity loops
  alternate?: boolean    // every second pass runs backwards; default false
  target?: object        // with channel: replaces the running animation with the same pair
  channel?: string       // default 'default'; ignored without target
  onUpdate?(progress: number): void
  onEnd?(end: AnimationEnd): void
}
interface Animation {
  readonly progress: number                 // eased
  readonly done: boolean
  readonly finished: Promise<AnimationEnd>  // never rejects
  finish(): void                            // jump to the end
  cancel(): void                            // stop where it is; onUpdate is not called
}
type AnimationEnd = 'finished' | 'cancelled' | 'replaced'
```

`finished` means it reached its end (by itself or through `finish`), `cancelled` that it was stopped, and `replaced` that
another `play` took its `target` and `channel`. The DOM has a global type also called `Animation`, so import this one by name.

- `play` calls `onUpdate` with the first value before it returns. `onUpdate` is then called only when the value changes.
- **`onEnd` can run before `play` returns**, with a duration of 0 or under reduced motion. Don't use the handle inside it
  without checking that you have it.
- A repeating animation with `alternate` and an even (or infinite) `repeat` ends at 0; every other one ends at 1.
- One frame advances an animation by at most `MAX_FRAME_DELTA` (100 ms), so a hitch or a hidden tab delays it instead of
  skipping it.
- An animation started from `onUpdate` or `onEnd` begins in the next frame.
- A callback that throws cancels its own animation only; the error is thrown again after the others have run.
- A negative or non-finite `duration` or `delay`, a `repeat` that is not a whole number of at least 1 or `Infinity`, and a
  loop with a duration of 0 throw a `RangeError` and change nothing.

#### Changing cells

An animation never writes cells in a buffer that something else draws. Store a value in `onUpdate`, request a `'paint'`
and let the owner of the buffer draw: update, paint and draw all happen in the same frame.

```ts
const screen = createBuffer(30, 4);
const line = 'The door creaks open.';
let shown = 0;
const paint = () => {
  screen.clear();
  screen.text(1, 1, revealText(line, shown), { fg: '#ffffff' });
};
const typing = animations.play({
  duration: typeDuration(line),       // 30 characters a second
  onUpdate(p) {
    shown = Math.round(p * line.length);
    frames.request(paint, 'paint');
  },
});
typing.finish();                      // a "skip" button: the whole line at once
```

Wrap long text before revealing it, or words jump to the next line as they are typed. A glyph sequence works the same way:

```ts
const spinner = ['|', '/', '-', '\\'];
let glyph = spinner[0];
const paint = () => screen.put(0, 0, glyph, { fg: '#ffff55' });
animations.play({
  duration: 400,
  repeat: Infinity,
  onUpdate(p) {
    glyph = frameAt(spinner, p);
    frames.request(paint, 'paint');
  },
});
```

#### Moving and fading layers

```ts
function moveLayer(layer: Layer, to: { x?: number; y?: number }, options?: MoveOptions): Animation
function fadeLayer(layer: Layer, opacity: number, options?: LayerMotionOptions): Animation

interface LayerMotionOptions {
  duration?: number; delay?: number; ease?: Easing
  onEnd?(end: AnimationEnd): void
  animator?: Animator               // default: `animations`
}
interface MoveOptions extends LayerMotionOptions { glide?: boolean }   // default false
```

- `moveLayer` takes whole cells (floored); an omitted axis keeps where the layer is, or is already heading. A new move
  replaces the running one and carries on from what is on screen. A non-finite destination throws a `RangeError`.
- By default the layer steps **cell by cell** (ease `linear`), and clicks follow each step.
- With `glide: true` it moves smoothly (ease `easeOut`) using `offsetX` and `offsetY`. Its `x` and `y` are the destination
  from the start, so **clicks land at the destination**.
- `fadeLayer` clamps the opacity to 0-1. Pass `ease: steps(4)` for a stepped fade. A layer above opacity 0 still takes
  clicks while it fades.
- **An outside write wins.** If other code changes the value being animated (a drag starts, say), the animation is
  cancelled and writes nothing more. A cancelled glide leaves no offset behind.
- Moving, fading and opening can run together on one layer; two moves can't.

#### Opening and closing windows

```ts
function openLayer(stack: LayerStack, layer: Layer, options?: FrameOptions): Animation
function closeLayer(stack: LayerStack, layer: Layer, options?: FrameOptions): Animation

interface FrameOptions {
  border?: BorderStyle     // default 'single'
  fg?: Color               // default DEFAULT_FG
  bg?: Color               // default transparent
  duration?: number        // for the whole way; default 150
  ease?: Easing            // default linear
  onEnd?(end: AnimationEnd): void
  animator?: Animator      // default: `animations`
}
```

```ts
const window = stack.add(buffer, { x: 4, y: 2 });   // lay out the buffer first: the frame takes its size
openLayer(stack, window);
closeLayer(stack, window, {
  onEnd: (end) => {
    if (end !== 'replaced') stack.remove(window);   // reopened in the meantime: keep it
  },
});
```

`openLayer` hides the layer, grows an empty frame from its middle in whole cells, in a temporary layer of its own, then
shows the layer. `closeLayer` hides it at once and shrinks the frame. The window's buffer is never read or written.

- The frame blocks clicks while opening and lets them through while closing. It is drawn in front of other layers with the
  same `order`.
- **Calling one while the other runs reverses it** from the current size, taking only that share of the duration. The first
  ends with `'replaced'`. Calling the same one again carries on with the new options.
- **`closeLayer` never removes the layer.** The owner does, in `onEnd` or straight after the call.
- `cancel()` on an open shows the layer. Setting `visible: true` during either, or removing the layer while it opens,
  cancels the animation.
- `openLayer` throws if the layer is not in the stack. Closing a hidden layer shows no frame.

#### Easing and value helpers

```ts
type Easing = (t: number) => number           // must give 0 at 0 and 1 at 1
const linear, easeIn, easeOut, easeInOut: Easing
function steps(count: number): Easing         // `count` equal jumps; a whole number of at least 1

function lerp(a: number, b: number, t: number): number       // not clamped
function mixColor(a: Color, b: Color, t: number): number     // premultiplied, so fading from transparent stays clean
function frameAt<T>(frames: readonly T[], progress: number): T   // throws on an empty list
function revealText(text: string, count: number): string     // the first `count` characters; line breaks are not counted
function typeDuration(text: string, charsPerSecond?: number): number   // ms; default TYPE_SPEED (30)
```

#### Reduced motion

The system's `prefers-reduced-motion` setting is followed: timed animations jump to their end and loops hold still at 0.
`setReducedMotion` overrides it, also while things are running. `delay` and `duration` are skipped under it, so **don't use
animations as timers**.

`setSpeed(0)` on the shared `animations` also freezes windows that are opening. To pause only your own animations, make your
own animator with `createAnimator`.

### 2.5 Input and pass-through

`createTui` and `<TuiRoot>` listen to the mouse, touch and keyboard by themselves. What the UI doesn't use reaches the page as ordinary
browser events.

**What the game must do: nothing**, if it listens on its own element, or on `document` or `window` without `capture`. Its element must be
under the canvas, and not in an iframe: an iframe swallows every event before anyone sees it.

**Who gets the mouse**

| Where or when | Who |
| --- | --- |
| A transparent cell, a gap in a row or column, a `passThrough` control | The game. |
| A gap inside a control that covers its rectangle, such as a panel | The UI. |
| The strip beside the cells, when the canvas isn't a whole number of cells wide | The game. |
| Your own HTML on top of the canvas | Your HTML. |
| A drag | The side it started on, wherever it goes, until the button is up. |
| Anywhere on the canvas while a modal is open (section 3), also the strip | The UI. |

A press on the UI brings the window under it to the front, also when it lands on a disabled control. It doesn't give the window the keyboard.

A click, a double click and a context menu go with the press before them. Ctrl+wheel over the UI still zooms the page. Events the page
makes itself (`isTrusted` false) are never taken.

**Who gets the keyboard.** The game, until a modal opens, a control with `focusOnPress` is clicked or the host calls `focus`. Clicking a
button runs it and leaves the keys with the game. While the UI has the keyboard:

- The focused control is asked first, then the controls around it.
- Tab and Shift+Tab go through the controls in reading order and start again at the end. An arrow goes to the nearest control that way and
  stops at the edge. The game sees neither.
- Escape dismisses the modal. Without one it gives the keyboard back, as does a click outside the UI.
- Then shortcuts are tried. What is left goes to the game, unless a modal is open: that blocks every key, but leaves the browser's own, such as F5.
- Keys typed into your own `<input>`, `<textarea>`, `<select>` or editable element are always yours, also over an open menu.
- While a text field of the UI is typed in, the game gets no key at all, also none that the field has no use for. A shortcut that types a
  character, such as `'i'` or `'Alt+i'`, doesn't run then; `'Ctrl+S'` does. The key with which you open a field isn't typed into it.

**Held keys.** When the UI takes the keyboard, the game gets a `keyup` for each key it holds, so it stops walking. A key held at that moment, or
when the UI gives the keyboard back, does nothing more until it is pressed again. The page's focused element is blurred, so that Enter can't press an
HTML button behind a menu.

```ts
function createInput(options: InputOptions): Input   // createTui calls it; for your own renderer, layers and createUi
interface InputOptions { renderer: Pick<Renderer, 'canvas' | 'grid' | 'clientToCell' | 'cellToClient'>; layers: LayerStack; ui: Ui; scheduler?: FrameScheduler }
type Side = 'ui' | 'outside'
type Direction = 'up' | 'down' | 'left' | 'right'
```

| `Input` member | What it does |
| --- | --- |
| `hovered`, `focused` | A `UiNode` or null. `hovered` is the innermost one, which can be a container. |
| `modal` | The control that has taken over the screen, or null. |
| `hasKeyboard` | Something is focused or a modal is open. |
| `focus(node)` | Gives a control the keyboard; `null` gives it to the game. False, changing nothing, when it is hidden, disabled, not focusable, outside the open modal or not drawn yet, or for `null` under a modal. |
| `reveal(node, area)` | While `node` is focused: what is around it scrolls to `area`, in the node's own cells. For a control with a cursor of its own. |
| `moveFocus(to)` | A `Direction`, `'next'` or `'previous'`. True if the focus moved. Also enters the UI while the game has the keyboard, for a gamepad for example. |
| `openField(node, options)` | For a control that takes text: see "Typing text" in section 3. |
| `shortcut(keys, run, options?)` | Runs something on a key; returns a function that takes it away. See below. |
| `subscribe(fn)` | Called when one of the four values above changed. Returns an unsubscribe function. |
| `ownerAt(clientX, clientY)` | The `Side` a point belongs to. |
| `owns(event)` | Whether the UI takes an event. For a `window` listener with `capture` that runs before the library's. |
| `destroy()` | Stops listening. Safe to call twice. `createTui` does it for you. |

A control reaches the members of `UiInput`, all but the last three, as `c.ui?.input`.

A new control is drawn one frame after it is added. To focus it sooner, call `ui.flush()` first.

**Shortcuts** are `'Escape'`, `'i'`, `'Ctrl+S'`, `'Shift+Tab'`, `'Space'`, `'Ctrl++'` or `'code:KeyW'`, which goes by the place on the keyboard. The names are those
of `event.key` and `event.code`; anything else throws an `Error`. They also run while the game has the keyboard, once per press, the newest first. `run` returns
`false` to leave the key to others. With a modal open only those with `{ whileModal: true }` run.

**For games that need more**

- The game can get a second leave event (`pointerout`, `mouseout`, `pointerleave`, `mouseleave`): the library sends one when the pointer
  stops right after reaching the UI, where the browser says nothing until the next move.
- The first move after the pointer leaves the UI is lost to the game.
- A game that gets its keys from you, not from the browser: use one `keydown` and one `keyup` listener on `document`. They only get what the UI
  didn't use.
- A finger that comes down on the UI sends the game no events at all. With another finger on the game, `event.touches` still lists both, and an
  event about both fingers at once does reach the game: go by the `identifier` of the touches that you saw start.
- While the game has the pointer locked, the UI gets no mouse events, unless a modal is open.
- Put `touch-action: none` on the game's element, or the browser takes a finger that starts there to scroll the page.
- The cursor over the UI is the canvas's: `.atomic-tui-canvas { cursor: ... }`.

## 3. Controls

A control is a plain definition, a `ControlDef`. `createNode` makes one of it, a `UiNode`, and nodes form a tree under `ui.root`. The UI
lays the tree out, paints it into layers and repaints what changed, at most once per frame. The React components in section 4 make
the same nodes.

### createTui

```ts
function createTui(options: TuiOptions): Tui
interface TuiOptions {
  container: HTMLElement              // needs a size of its own
  atlas?: GlyphAtlas                  // default: a new one
  theme?: Theme                       // default defaultTheme
  scale?: number                      // the preferred text scale; default 2
  minCols?: number; minRows?: number  // the smallest grid you can work with
  effects?: readonly EffectUse[]      // over the whole screen
  animator?: Animator                 // default: the shared `animations`
  scheduler?: FrameScheduler          // default: the shared `frames`
}
interface Tui {
  readonly atlas: GlyphAtlas; readonly layers: LayerStack; readonly renderer: Renderer; readonly ui: Ui
  readonly input: Input               // 2.5
  setScale(scale: number, minCols?: number, minRows?: number): void   // replaces all three
  setEffects(effects: readonly EffectUse[]): void
  destroy(): void                     // the input, the UI and the renderer; the atlas and the animator are yours
}
function chooseScale(choice: ScaleChoice): number   // the rule below, on its own
interface ScaleChoice { scale: number; minCols?: number; minRows?: number; deviceWidth: number; deviceHeight: number; dpr: number }
```

**Minimum grid.** While `minCols` x `minRows` cells don't fit, the text scale drops in whole steps, down to 1, and comes back when the
window grows. With no minimum the scale never changes. What doesn't fit is cut off.

### createUi

`createTui` calls this. Call it yourself to put controls on a renderer and layer stack you already have.

```ts
function createUi(options: UiOptions): Ui
interface UiOptions { renderer: UiRenderer; layers: LayerStack; theme?: Theme; scheduler?: FrameScheduler; animator?: Animator }
type UiRenderer = Pick<Renderer, 'grid' | 'onGridChange' | 'addEffect'>
```

| `Ui` member | What it does |
| --- | --- |
| `root` | The node to put yours in: a full-screen stack. |
| `grid`, `layers`, `animator`, `theme` | What it works with. |
| `input` | The mouse and keyboard, a `UiInput` (2.5). Set by `createInput`; null without it. |
| `setTheme(theme)` | Repaints everything with it. |
| `nodeAt(layer, x, y)` | The control at a cell of that layer's buffer, or null. Skips `passThrough` controls, returns disabled ones. |
| `focusables(within?)` | The shown, enabled controls that take the keyboard, in tree order, also those scrolled out of sight. |
| `raise(node)` | Puts the floating control around `node` in front of the others of its order. |
| `beforeUpdate(fn)`, `afterUpdate(fn)` | Called before layout, and after everything is drawn. Both return an unsubscribe function. |
| `requestUpdate()` | Lays out in the next frame. Changes to nodes do this by themselves. |
| `flush()` | Lays out and paints now. |
| `destroy()` | Removes its layers and lets every control clean up. Safe to call twice. |

An error thrown by a control's function doesn't stop the others: the rest is drawn, and the first error is thrown at the end of the
frame.

### UiNode

```ts
function createNode<P, S, St>(def: ControlDef<P, S, St>, props: NodeProps<P, St>): UiNode
interface UiNode {
  readonly def: ControlDef
  readonly view: ControlView              // one object for the node's whole life
  readonly props: Readonly<CommonProps>   // with the definition's defaults filled in
  readonly parent: UiNode | null
  readonly children: readonly UiNode[]
  readonly rect: CellRect                 // where layout put it on the grid, not clipped
  readonly clip: CellRect                 // the part that can be seen
  readonly layer: Layer | null
  readonly shown: boolean
  readonly disabled: boolean              // its own or inherited
  readonly passThrough: boolean           // its own or inherited
  update(props: object): void             // replaces all props
  setChildren(children: readonly UiNode[]): void
}
```

`children` holds those given to it and its own parts (below); `setChildren` replaces only the first. It takes a child away from its old parent, and
throws for a duplicate, for a node placed inside itself and for a part of a control. `rect`, `clip`,
`layer` and `shown` are those of the last pass. While `moveLayer` moves a layer, `rect` stays where layout put it.

### Common props

Every control takes these, next to the layout props in 3.1.

| Prop | Meaning |
| --- | --- |
| `hidden` | Takes no space and isn't drawn. Keeps its state. |
| `disabled` | Also disables everything inside it. |
| `passThrough` | It and everything inside it ignore the mouse. Clicks reach the control it is drawn over. |
| `layer` | `true`: draw in a layer of its own. A number also sets the order. |
| `effects` | Shader effects, `EffectUse[]`. Gives it its own layer. |
| `style` | Overrides parts of its look, for this control only. Create the object outside render: a new one repaints. |

```ts
type EffectUse = EffectDef | { effect: EffectDef; params?: EffectParams; enabled?: boolean }
```

A setting left out of `params` goes back to its default. An invalid layout prop throws an `Error` from `createNode` or `update`.

### Writing a control

```ts
function defineControl<P, S = undefined, St = object>(def: ControlDef<P, S, St>): ControlDef<P, S, St>   // returns def
```

`P` are its props, `S` its state and `St` its style. All fields but `name` are optional.

| Field | Meaning |
| --- | --- |
| `name` | Also the key in `theme.controls`. |
| `layer` | The control floats: own layer at this order, placed on the whole screen. |
| `covers` | Default true: its whole rectangle belongs to the UI. False: only the cells drawn in it do. |
| `defaults` | Used for common props the user leaves out. |
| `init(props)` | The first state. Called once per node. |
| `style(theme)` | The control's look from the theme. Its result is merged with `theme.controls[name]`, then the `style` prop. |
| `visible(c)` | Default true. False acts like `hidden`: for a closed window that stays mounted. |
| `measure(c, maxCols)` | Its natural size, edges included; finite. `maxCols` can be `Infinity`. For a container, the larger of this and its content is used. |
| `content(c)` | Makes it a container; returns a `ContentLayout` (3.1). Must not read `c.cols`, `c.rows` or `c.content`. |
| `parts(c)` | Nodes the control makes itself (below). |
| `lead` | As a part: before the children of its owner, not after them. |
| `claim` | In a row or column that is too small for all, a higher one gets its room first. Default 0, and then in order. |
| `keep` | With a negative `claim`: how many cells of what it wants it gets before those with claim 0. |
| `behind` | As a floating part of a floating control: just behind its owner, at the same order. |
| `placeFloat(c, size, screen)` | Only for floating controls: another place than `at`, `x` and `y` give, or null (3.1). |
| `paint(c, painter)` | Draws from (0, 0), clipped to its rectangle, before its children. |
| `focusable(c)` | Whether it takes the keyboard. |
| `inert(c)` | True: nothing in it takes the keyboard now. For a window that is closing. |
| `mounted(c)` | Joined the tree. The returned function runs when it leaves. |
| `changed(c, previous)` | A prop other than a handler changed. `previous` are the props before. |
| `layerAdded(c, layer)` | Its own layer has just been added, sized and drawn. The place to call `openLayer`. |
| `onPointer`, `onWheel`, `onKey`, `onFocus`, `onBlur`, `onReveal`, `modal`, `focusOnPress` | Input, below. |

Each `c` is the node's `ControlView`:

| `ControlView` member | Meaning |
| --- | --- |
| `node`, `ui`, `layer` | `ui` is null while not in a tree, `layer` until first drawn. |
| `props`, `state`, `style`, `theme` | The current ones. |
| `cols`, `rows` | Its own size from the last layout. |
| `content` | Where its children went: `{ rect, size, scroll }`. |
| `hovered`, `pressed`, `focused` | False while disabled. |
| `disabled` | Its own or inherited. |
| `setState(change)` | Merges into the state, lays out and repaints. |
| `repaint()` | Only repaints. |

Rules:

- `paint`, `measure`, `content`, `visible`, `style` and `placeFloat` only read. They never call `setState`. Nor does `parts`, which can create and update
  its own nodes.
- Colours, frames and glyphs come from `c.style`, never as literals. Don't pass a see-through background to the painter: it erases the
  panel behind.
- Props named like `onChange` are handlers. A new one never causes a repaint. Always call them through `c.props`.
- State is replaced, never changed in place.
- When `c.theme.animations` is false, pass `duration: 0` to every animation and start no loop. Use `c.ui.animator`.

A whole control:

```ts
import { changeValue, currentValue, defineControl, isActivateKey, measureText } from 'atomic-tui';
import type { Color, ControlView, Glyph } from 'atomic-tui';

interface ToggleProps {
  label: string;
  value?: boolean;                       // the host holds the value
  defaultValue?: boolean;                // or the control does
  onChange?: (value: boolean) => void;
}
interface ToggleStyle {
  text: Color; mark: Color; hoverBg: Color; focusText: Color; disabledText: Color; onGlyph: Glyph; offGlyph: Glyph;
}

const toggle = defineControl<ToggleProps, { value: boolean }, ToggleStyle>({
  name: 'toggle',
  init: (props) => ({ value: props.defaultValue ?? false }),
  style: ({ colors, glyphs }) => ({
    text: colors.text, mark: colors.accent, hoverBg: colors.hover, focusText: colors.accent, disabledText: colors.disabled,
    onGlyph: glyphs.tick, offGlyph: glyphs.bullet,
  }),
  measure: (c) => ({ cols: measureText(c.props.label).cols + 2, rows: 1 }),
  focusable: () => true,
  onPointer(c, event) {
    if (event.type === 'down') return event.button === 0;   // hold the press
    if (event.type === 'click') flipToggle(c);
  },
  onKey(c, event) {
    if (!isActivateKey(event)) return false;
    flipToggle(c);
    return true;
  },
  paint(c, painter) {
    const { style } = c;
    const text = c.disabled ? style.disabledText : c.focused ? style.focusText : style.text;
    painter.fill(0, 0, c.cols, 1, ' ', { bg: c.hovered ? style.hoverBg : undefined });
    painter.put(0, 0, currentValue(c) ? style.onGlyph : style.offGlyph, { fg: c.disabled ? text : style.mark });
    painter.text(2, 0, c.props.label, { fg: text });
  },
});
const flipToggle = (c: ControlView<ToggleProps, { value: boolean }, ToggleStyle>) => changeValue(c, !currentValue(c));
```

**`value` or `defaultValue`.** With `value` the host holds the value: the control only calls `onChange`, and shows the new value once the
host passes it back. Without it the control keeps the value in its state, starting at `defaultValue`.

```ts
function currentValue<V>(c): V              // props.value, or state.value when that is undefined
function changeValue<V>(c, value: V): void  // stores it if the control holds it, then calls onChange; the same value does nothing
```

**Parts.** A control can make nodes itself, such as the list of a dropdown or the buttons of a dialog. `parts` is called on every layout, after
`changed`, and must return the same nodes for the same things. `keepParts` does that:

```ts
function part<P, S, St>(key: string, def: ControlDef<P, S, St>, props: NodeProps<P, St>): PartSpec   // { key, def, props }
function keepParts(owner: UiNode, specs: readonly PartSpec[]): UiNode[]

const field = defineControl<{ items: readonly ListItem[] }, { open: boolean }>({
  name: 'field',
  init: () => ({ open: false }),
  parts: (c) => keepParts(c.node, c.state.open ? [part('list', popupList, { items: c.props.items, anchor: c.node })] : []),
  // ...
});
```

- A part whose key and definition are the same as last time is updated; one whose key is no longer listed goes, with its state. A key used twice throws.
- Parts are laid out like other children, in the control's `content` or, without that, over it. A floating part is placed on the screen.
- A floating part moves to the front with its owner, and is never behind it, except with `behind`.
- After an error in `parts` the control keeps the old ones.

### Input of a control

| Field | Meaning |
| --- | --- |
| `onPointer(c, event)` | Mouse, pen and touch. |
| `onWheel(c, event)` | `event.cols` and `event.rows` are whole cells to scroll; positive is right and down. |
| `onKey(c, event)` | A key went down while it, or a control inside it, is focused. A modal gets keys also with nothing focused. `'native'`: used, as `true`, but the browser still does what it does with the key, such as typing it into a hidden field. |
| `onFocus(c, byPress)`, `onBlur(c)` | It got or lost the keyboard. `byPress`: by a press on it or in it, whose `'down'` comes next. |
| `onReveal(c, area)` | A control inside, but not in a floating control inside, got the focus other than by a press, or called `reveal`. Scroll so that `area`, in this control's own cells, can be seen. The innermost control is asked at once, each one around it a frame later. |
| `modal(c)` | Not null: it has taken over the screen. |
| `focusOnPress` | A press focuses it even when the game has the keyboard. For text fields. |

`onPointer`, `onWheel` and `onKey` are called for the innermost control, then for those around it, until one returns `true` (or `'native'`). Disabled controls are
skipped, and a press that starts on one does nothing.

```ts
interface Modifiers { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }   // part of all three events
interface UiPointerEvent extends Modifiers {
  type: 'enter' | 'leave' | 'move' | 'down' | 'up' | 'click' | 'cancel'
  x: number; y: number        // the cell inside the control handling it
  col: number; row: number    // the cell on the grid
  button: number              // 0 left, 1 middle, 2 right; -1 without a press
  clicks: number              // 2 on the second quick click; 0 except for down, up and click
  kind: PointerKind           // 'mouse' | 'pen' | 'touch'
  target: UiNode              // the innermost control
}
interface UiWheelEvent extends Modifiers { x: number; y: number; col: number; row: number; cols: number; rows: number; target: UiNode }
interface UiKeyEvent extends Modifiers { key: string; code: string; repeat: boolean }
function isActivateKey(event: UiKeyEvent): boolean   // Enter or Space, not a repeat, without ctrl, alt or meta
```

- **A press.** Return `true` from `'down'` to hold it; without that nothing follows. The holder alone then gets every `'move'`, also outside itself and the
  grid, then `'up'`, and `'click'` if it was released on it. `'cancel'` comes instead of `'up'` when it is hidden, removed or disabled, a modal opens that
  it isn't in, or the browser ends the press. `c.pressed` is true meanwhile.
- **Hover.** `'enter'` and `'leave'` go to each control the pointer enters or leaves and don't travel outwards. A control is hovered while one inside it is. During a
  press, nothing outside the holder is hovered. Touch never hovers.
- `'move'` comes once per cell.
- **Focus.** Where `focusable` is true, a press focuses the control only if the UI already has the keyboard, or with `focusOnPress`.
- An error in a handler is reported after the rest is done, so no control stays pressed.

**Modals.** `modal` is asked after every update, so nothing has to be opened or closed by a call, and removing the control ends it. It needs its own layer.

```ts
interface ModalOptions {
  dismissOnOutside?: boolean                       // a press outside it; default false
  dismissOnEscape?: boolean                        // default true
  onDismiss?(reason: 'outside' | 'escape'): void   // close it here; nothing closes by itself
  initialFocus?: UiNode | null                     // default: the first focusable control in it
}
const menu = defineControl<{ open: boolean; onClose(): void }>({
  name: 'menu',
  layer: LAYER_ORDER.dialog,
  visible: (c) => c.props.open,
  content: () => ({ direction: 'column' }),
  modal: (c) => (c.props.open ? { dismissOnOutside: true, onDismiss: () => c.props.onClose() } : null),
});
```

While it is open, everything outside it is blocked, and the game sees neither clicks nor keys. It takes the focus and gives it back when it closes. With
several open, the front one counts. With a closing animation, let `modal` go by `open`, not by whether it can still be seen.

**Typing text.** The text controls below should do for most. A control of your own that takes text lets the browser type into a hidden
field, so that paste, accents and input methods work:

```ts
input.openField(node: UiNode, options: FieldOptions): DomField | null   // from `onFocus`; null when `node` isn't focused
interface FieldOptions {
  multiline: boolean                          // a <textarea>, not an <input>
  password: boolean
  onChange(): void                            // the user changed the value, the selection or `composing`
  onHistory?(step: 'undo' | 'redo'): void     // asked for from the browser's menu; without it the browser does it
}
interface DomField {
  readonly value: string
  readonly selectionStart: number; readonly selectionEnd: number   // as in the DOM, in UTF-16 units
  readonly selectionDirection: 'forward' | 'backward' | 'none'
  readonly composing: boolean                 // an input method is at work: set neither the value nor the selection
  setValue(value: string): void               // neither of these calls `onChange`
  setSelection(start: number, end: number, direction?: 'forward' | 'backward' | 'none'): void
  place(col: number, row: number): void       // the caret's cell on the grid, for the window of an input method
  focus(): void                               // take the browser's focus back, if something on the page has it
  reopen(): void                              // focus it anew: raises a phone's keyboard, and ends a composition
  close(): void
}
```

Return `'native'` from `onKey` for each key the field must get, and draw `value` and the selection yourself. The field closes by itself when the control
loses the focus, also by being hidden, disabled or removed. The browser's own undo goes on into other fields of the page, so handle Ctrl+Z yourself.

### Layers of controls

```ts
const LAYER_ORDER = { base: 0, window: 100, dialog: 200, popup: 250, tooltip: 300 }
```

- Controls are drawn in the layer of the control around them. A definition with `layer`, the `layer` prop and `effects` give one its
  own. Its order is the prop if that is a number, else the definition's, else that of the layer around it.
- A control with its own layer isn't clipped by its parent, and is drawn in front of everything in its parent's layer.
- Among floating controls of one order, the last one shown is in front. `ui.raise` changes that, taking the layers and
  floating controls inside along.
- A control at `LAYER_ORDER.popup` or above goes as soon as a control around it starts to close (its `inert` is true), without waiting for the animation.
- Layers inside a floating control follow its own layer: when that moves, fades, hides or shows, so do they. Set on an inner layer
  itself, a value holds until the outer one next changes.
- The UI owns the buffers of its layers and clears them: don't write cells there.
- It sets a layer's position only when the layout changes, so `moveLayer` isn't undone by a repaint. Of a control's own
  layer it never sets the offsets, `opacity` or `visible`, except for layers that follow another.

### `row`, `column`, `stack`, `spacer`

```ts
interface GroupProps {
  gap?: number; padding?: number      // cells; padding is on all four sides
  align?: Align                       // across the direction; default 'start'
  justify?: 'start' | 'center' | 'end'   // along it, when there is room left
}
```

`row` puts its children side by side, `column` below each other. `stack` lays them over each other and takes only `padding`. `spacer`
fills the space that is left; give it a `height` in a row that fits its content. None of them draws anything, and clicks go
through their gaps.

### `text`, `label`

```ts
interface TextProps { text: RichText; wrap?: boolean; align?: 'left' | 'center' | 'right' }   // default: wrap, left
interface LabelProps { text: RichText; align?: 'left' | 'center' | 'right' }
interface TextStyle { text: Color; background: Color }   // of both; default: the theme's text colour, no background
```

`text` wraps between words where the space is too narrow. With `wrap: false` long lines are cut off. `label` is always one row and ends in `…`
where it is cut, or when the text has more lines.

### Coloured text

```ts
type RichText = string | readonly (string | TextSpan)[]
interface TextSpan { text: string; fg?: Color; bg?: Color }
type TextLine = readonly TextSpan[]     // one line: no line breaks, no empty spans

['HP ', { text: 'low', fg: '#e04830' }]
```

For your own controls:

| Function | What it does |
| --- | --- |
| `wrapText(text, cols, { wrap?, maxRows? })` | The `TextLine[]`. With more lines than `maxRows`, the last one ends in `…`. `cols` can be `Infinity`; below 1 gives `[]`. |
| `measureRich(text, maxCols?, wrap?)` | `{ cols, rows }` of the wrapped text. |
| `lineCols(line)` | The cells in a line. |
| `truncateLine(line, cols)` | The line, or what fits before a `…`. |
| `paintLine(painter, x, y, line, style?)` | Paints one line; `style` is for spans without their own colours. Returns the cells used. |
| `toSpans(text)`, `plainText(text)`, `sameRich(a, b)` | As a list of spans; without colours; whether two are written the same. |

Lines break at spaces, which are dropped there; spaces at the start of a paragraph stay. A word longer than a line is cut. `\n`, `\r\n` and `\r` start a
new line and a tab counts as a space.

### `windowControl`

A framed window over the screen, with its children in a column. In React `<Window>`. It is centred unless placed with `at`, `x` and `y`.

| Prop | Meaning |
| --- | --- |
| `title` | `RichText`; its first line. |
| `open` | Default true. Closed, it keeps its state and place. |
| `onClose()` | Shows the close button. The window doesn't close itself: set `open` to false. |
| `draggable` | By its top line. Default true. |
| `resizable` | By its bottom-right corner, which is then drawn in the accent colour. Default false. |
| `onMove(x, y)`, `onResize(cols, rows)` | Once, at the end of a drag that changed something, also one that was cancelled. |
| `gap`, `padding`, `align` | As in a column; `align` is `'stretch'` by default. |

- It can be resized down to `minWidth` x `minHeight`, by default `RESIZE_MIN` (16 x 5) and never below 8 x 3, and up to `maxWidth`, `maxHeight` and the screen.
- It keeps the user's place and size until you change `at`, `x` or `y`; a new `width` or `height` resets only the size. Passing back what `onMove`
  reported changes nothing.
- A moved window no longer follows its anchor when the screen changes, but stays on it.
- It takes no keys: Escape gives the keyboard back to the game.
- It opens with an empty frame that grows for about 150 ms, and closes the other way. `animations: false` in the theme turns that off. A window inside
  another one goes when the outer one has finished closing.

`WindowStyle`, with the theme's values: `frame` (`frames.window`), `border`, `title`, `background` (`surface`), `close` (`text`), `closeHover` (`accent`),
`closeHoverBg` (`hover`), `closeGlyph` (`'×'`), `grip` (`accent`), `gripHover` (`textStrong`).

### `panel`

A frame around a column of controls, in the flow. In React `<Panel>`. Props: `title`, `fill` (default true), `gap`, `padding` and `align` (default `'stretch'`).
With `fill: false` only the frame and title are drawn: the inside shows what is behind and lets the mouse through.

`PanelStyle`: `frame` (`frames.group`), `border`, `title`, `background` (`surface`). A transparent `background` shows what is behind the lines too.

### `scrollBox`

A column that scrolls up and down, with a bar in its last column, which is always kept free. In React `<Scroll>`.

| Prop | Meaning |
| --- | --- |
| `offset` | In rows. The host holds it: pass back what `onChange` gives. |
| `defaultOffset` | Or the control does, starting here. Default 0. |
| `onChange(offset)` | The user scrolled. |
| `stickToEnd` | Stay at the end while it is there. Ignored with `offset`. |
| `gap` | Rows between the children. |

- Its height is `'fill'` by default. It needs a limited one, or it has nothing to scroll.
- The wheel, the bar and, when focused, the arrows, Page Up, Page Down, Home and End scroll it. With a control inside focused, the arrows move the
  focus and it scrolls along; the other keys still scroll. At an end the wheel goes on to what is around it. It takes the focus
  only when there is something to scroll, and scrolls to a control inside that gets the focus.
- A control inside it with its own layer (`layer` or `effects`) isn't clipped.

`scrollBoxTo(c, offset)` scrolls from code: `c` is the node's `view`, and `Infinity` is the end, also of children added just now. It returns whether anything changed.

`ScrollStyle` is a `ScrollbarStyle` with `focusThumb` (`accent`), the thumb while focused.

### `button`

A filled block, one row high. In React `<Button>`, with the label as its children.

| Prop | Meaning |
| --- | --- |
| `label` | `RichText`; its first line. |
| `onClick()` | A click with the left button, or Enter or Space while focused. |
| `shortcut` | Keys that press it from anywhere, as in `input.shortcut` (2.5). Not while it is hidden, disabled, in a closing window or outside the open modal. An invalid one throws. |

A click doesn't take the keyboard from the game. `ButtonStyle`: `text`, `background` (`surfaceRaised`), `hoverBg` (`hover`), `pressedBg` (`pressed`),
`focusText` (`accentText`), `focusBg` (`accent`), `disabledText` (`disabled`).

The shortcut is registered when the button joins the tree, so with `createUi` of your own, call `createInput` before the first frame.

### `list`

```ts
interface ListItem {
  id: string
  label?: RichText                 // its first line
  hint?: string                    // at the right, such as 'Ctrl+S'; it registers no shortcut
  glyph?: Glyph                    // before the label
  disabled?: boolean
  separator?: boolean              // a line; never selected
  items?: readonly ListItem[]      // a submenu in a `menu`; a list only shows the ► mark
}
```

Rows to choose from, by mouse and keyboard. In React `<List>`. It is as high as its items; given less, it scrolls.

| Prop | Meaning |
| --- | --- |
| `items` | The `ListItem[]`. Ids must differ. |
| `value`, `defaultValue` | The id of the selected item, held by the host or by the control. A `value` of null is none. |
| `onChange(id)` | The selection moved. |
| `onActivate(id, item)` | Enter, Space or a double click. |
| `onHover(id)` | The pointer moved over an item that can be selected. |
| `onScroll(offset)` | The user scrolled with the wheel or the bar. |
| `hoverSelects` | The pointer moves the selection, and the focus if the UI has the keyboard. |
| `activateOnClick` | One click activates. |
| `wrap` | Up and Down go round at the ends. |

- Keys: Up and Down (at an end they go on to the next control, unless `wrap`), Page Up, Page Down, Home, End.
- Getting the focus with nothing selected, it selects the item under the pointer, else the first.
- A new `value` is scrolled to. Equal new `items` on every render don't scroll it.
- `listSelected(node)` gives the selected `ListItem` or null, `listOffset(node)` the first row shown.

`ListStyle` is a `ScrollbarStyle` with `text`, `hint` (`textDim`), `disabledText`, `separator` (`border`), `background` (transparent), `selectedText`
(`accentText`), `selectedBg` (`accent`), `inactiveBg` (`pressed`, the selected item while not focused), `hoverBg` and `focusThumb` (`accent`).

### `menu`

A popup list with submenus. In React `<Menu>`.

```tsx
const opener = useRef<UiNode>(null);
<Button ref={opener} onClick={() => setOpen(true)}>File</Button>
<Menu open={open} anchor={opener} items={items} onSelect={(id) => run(id)} onClose={() => setOpen(false)} />
```

| Prop | Meaning |
| --- | --- |
| `open` | Required. |
| `items` | `ListItem[]`; one with `items` opens a submenu. Make ids unique in the whole menu. |
| `anchor` | What it opens next to, a `PopupAnchor` (below). Without one, or while that isn't shown, `at`, `x` and `y` place it, else it is centred. |
| `side`, `align` | As in `placePopup`. Default `'below'` and `'start'`. |
| `onSelect(id, item)` | An item without `items` was chosen, at any level. `onClose` follows. |
| `onClose()` | Close it: set `open` to false. |

- While open it is a modal. A press outside all its levels only closes it: neither the game nor another control gets it.
- Mouse: hovering opens a submenu. Keys: Right, Enter and Space open one and go into it, Left and Escape go back one level, and Escape at the top closes the
  menu. The focus stays in a level at its ends.
- It opens at the top level each time, with no animation. An item whose `items` is empty does nothing.
- Submenus take the look and the `layer` of the menu; their lists that of `list`.

`MenuStyle`: `frame` (`frames.window`), `border`, `background` (`surface`).

### `tabs`, `tab`

```tsx
<Tabs defaultValue="bag" width={30} height={12}>
  <Tab id="bag" label="Bag"><List items={items} /></Tab>
  <Tab id="map" label="Map" padding={1}><Text>Nothing yet.</Text></Tab>
</Tabs>
```

A row of headers over one page at a time. `tabs` takes `value` or `defaultValue`, an id, and `onChange(id)`; its children are `tab` nodes. A `tab` takes `id`,
`label` (`RichText`), `gap` and `padding`, and is a column. A page that isn't shown keeps its state.

- Without a value, or with one that no tab has, the first enabled tab is shown. A `disabled` tab can't be chosen, a `hidden` one has no header.
- Without a size it is as big as the page shown, so give it a `width` and `height` to keep it still.
- Keys while the headers are focused: Left and Right choose, and at an end go on to the next control. Down goes into the page, and Up from its topmost
  control goes back.
- `selectedTab(node)` gives the id of the page shown, or null.

`TabsStyle`: `text` (`textDim`), `selectedText` (`title`), `selectedBg` (`surfaceRaised`), `focusText` (`accentText`), `focusBg` (`accent`), `hoverBg` (`hover`),
`disabledText` (`disabled`), `line` (`border`).

### `dialogControl`

A window that takes over the screen until it is closed. In React `<Dialog>`. It takes the props of `windowControl` and these:

| Prop | Meaning |
| --- | --- |
| `message` | `RichText` above the children. It wraps, and scrolls (wheel, bar, Page Up and Page Down) when the screen is too small for it. |
| `buttons` | `DialogButton[]`, `{ id, label, disabled? }`: a row below the children, at the right. Too wide for one row, they go below each other. |
| `onSelect(id)` | One of `buttons` was pressed. The dialog doesn't close itself. |
| `closeOnOutside` | A press outside calls `onClose`. Default false: it does nothing. |
| `dim` | The dark sheet over everything behind it. Default true. |

- It is 24 to 50 cells wide unless you set `minWidth` and `maxWidth`, and `gap` is 1 by default.
- Escape calls `onClose`. Without `onClose` the dialog stays open.
- The first control in it gets the focus: the children's, then `buttons`. Put the safe button first.
- Once `open` is false it takes no more input, and the game gets its clicks and keys while the dialog closes.

`DialogStyle` is a `WindowStyle` with `frame` (`frames.dialog`) and `sheet` (black at 60 %).

### `bar`

A value as a part of a maximum. In React `<Bar>`.

| Prop | Meaning |
| --- | --- |
| `value`, `max` | `max` is 100 by default. A value outside 0 to `max` fills none or all of it. |
| `direction` | `'right'` (default) or `'up'`. |
| `label` | `RichText`, its first line: before the bar, or above one that goes up. |
| `showValue` | Default true: `75/100` after the bar, or below it. |
| `format(value, max)` | Another text for the value. |
| `thickness` | Rows of a bar to the right, columns of one that goes up. Default 1. |
| `warnBelow`, `dangerBelow` | From 0 to 1: at or below that part of `max` the colour is `warning` or `danger`. Off by default. |

```tsx
<Bar label="HP" value={hp} max={maxHp} width={30} style={{ fill: '#c03020' }} dangerBelow={0.2} />
```

- By itself the bar is 10 cells long, or 8 high. With `width` or `height`, it gets what the texts leave.
- It moves in half cells. It never looks empty while something is left, nor full while something is missing.
- After a loss the fill drops at once. The lost part stays for 500 ms in the `trail` colour, then drains in 300 ms; another hit starts the wait again. A
  gain slides up in 150 ms. The text always shows the new value at once.
- Another `max` doesn't animate, nor does anything with `animations: false` or reduced motion.
- Room is kept for the text of `max`, so the bar stays in place as digits drop.

`BarStyle`: `fill` (`good`), `trail` (`textStrong`), `track` (`hover`, the empty part), `warning`, `danger`, `text`, `label` (`textDim`), `halfAcross` ▌ and
`halfUp` ▄.

### `icon`

`icon` is an `IconSpec`: a string, with line breaks for more rows, or a `GlyphArt`. In React `<Icon>`. A control can't look art up by its name, so
register it on the atlas and pass the object:

```tsx
const atlas = createGlyphAtlas();                     // outside render
const gem = atlas.registerArt('gem', gemImage);
<TuiRoot atlas={atlas}><Icon icon={gem} /></TuiRoot>
```

`IconStyle`: `color` (`text`; full-colour art keeps its own) and `background` (transparent; then only the drawn cells belong to the UI).

### `itemGrid`

```ts
interface Item {
  id: string
  icon: IconSpec
  color?: Color
  count?: number          // in the corner, unless it is 1; `+` when it doesn't fit
  tooltip?: RichText
  disabled?: boolean
}
interface SlotRef { grid: string; index: number }   // `grid` is the `name` of the grid
```

Slots with items to select, use and drag. In React `<ItemGrid>`. The grid never changes the items: the host does.

| Prop | Meaning |
| --- | --- |
| `columns`, `rows` | How many slots. |
| `items` | `(Item \| null \| undefined)[]`, row by row. |
| `name` | For `SlotRef`. Default `''`; give each grid its own when items move between them. |
| `slotCols`, `slotRows` | The inside of a slot, in cells. Default 4 and 2. There is one empty cell between slots, and it belongs to the game. |
| `disabledSlots` | The indexes of slots that can't be used. |
| `selected`, `defaultSelected` | The index of the selected slot, held by the host or by the control. A `selected` of null is none. |
| `onSelect(index)` | Another slot was selected, by a click, Enter or Space. |
| `onActivate(index, item)` | A double click, Enter or Space on an item. |
| `onContext(slot, item, area)` | The right button, the menu key or Shift+F10. `item` can be null. `area` is the slot in grid cells, for a menu's `anchor`. |
| `onMove(from, to)` | An item was dropped on another slot. Without it, nothing can be dragged out of this grid. |
| `canDrop(from, toIndex, item)` | False: this grid doesn't take the item there. Asked again while the pointer moves, so keep it quick. |

```tsx
const move = (from: SlotRef, to: SlotRef) => setItems((old) => swap(old, from, to));   // your own: swap, merge or refuse
<ItemGrid name="bag" columns={5} rows={3} items={items.bag} onMove={move} />
<ItemGrid name="hotbar" columns={8} rows={1} items={items.hotbar} onMove={move} />
```

- **Dragging** is for the mouse and touch. The icon follows the pointer in front of everything, and the slot it would land in is marked. Only the
  `onMove` of the grid it came **from** is called, once.
- **Letting go does nothing** over a gap, its own slot (a click, if the pointer never left it), a disabled slot, item or grid, a slot for which `canDrop` is false, anything else of the UI or the game,
  outside the page, and outside the open modal. A window in front of a grid blocks it. Nothing is ever thrown away.
- Escape ends a drag. So does a change of the item's `id` in its slot, or its grid going away, being disabled or closing with its window. A drag doesn't scroll what it is over.
- **Keys**, once it is focused: arrows move a cursor, and at an edge go on to the next control. A `scrollBox` around it follows the cursor.
  A click doesn't take the keyboard from the game.
- An item's `tooltip` shows after 400 ms under the pointer or at the cursor, in the style of `tooltip`.

`ItemGridStyle`: `tile` (`hover`), `hoverTile` and `dropTile` (`pressed`), `selectedTile` (`accent`), `disabledTile` (`surfaceRaised`), `icon` (`text`), `selectedIcon`
(`accentText`), `disabledIcon` (`disabled`), `count` (`textStrong`), `mark` (`accent`, beside the cursor and the slot to drop in), `selectedMark` (`textStrong`), `markLeft` ▌
and `markRight` ▐.

### `tooltip`

Wraps what it explains. In React `<Tooltip>`. Layout props go on the tooltip, not on what is in it.

```tsx
<Tooltip text="Opens the map"><Button onClick={openMap}>Map</Button></Tooltip>
```

| Prop | Meaning |
| --- | --- |
| `text` | `RichText`. Nothing shows when it is empty. |
| `delay` | In ms. Default 400. |
| `wrapAt` | The longest line, in cells. Default 30. |

- It shows while the pointer or the focus is on something inside, also on a disabled control, but not for what is in a window inside. A finger shows none.
- It goes above, or below when there is more room, and never takes a click. It is gone while what it explains is scrolled out of sight.

`TooltipStyle`: `text`, `background` (`surfaceRaised`), `border` and `frame` (`'single'`).

### `textField`, `textArea`

One line of text, and several. In React `<TextField>` and `<TextArea>`.

```tsx
<TextField placeholder="Your name" value={name} onChange={setName} onSubmit={save} maxLength={20} />
<TextArea defaultValue={notes} onChange={keepNotes} width="fill" height={6} />
```

| Prop | Meaning |
| --- | --- |
| `value` | The text, held by the host. It must be updated in `onChange`; when it isn't, the edit is undone. It may be changed there, for example to upper case: the caret keeps its place. |
| `defaultValue` | Or the control holds it, starting here. |
| `placeholder` | Shown while it is empty. |
| `maxLength` | In characters. What is typed or pasted beyond it is cut. A longer text from the host stays, but can only get shorter. |
| `onChange(value)` | Every edit, also while an input method is composing. Line breaks are always `\n`, and accents one character (NFC). |
| `onSubmit(value)` | Enter, or Ctrl+Enter or Cmd+Enter in a text area. Without it a text field leaves Enter to what is around it. |
| `password` | Only `textField`: dots, and nothing can be copied. |

- A click focuses it, also while the game has the keyboard. Drag, a double click (a word), a triple click (all) and Shift+click select.
- The browser does the editing: paste, copy, cut, Ctrl+Left and Right, accents and input methods. Undo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) is the
  control's own, and forgets everything when the focus leaves.
- In a text area Up, Down, Page Up, Page Down, Home and End go by the rows as they are drawn. Up on the first row and Down on the last one move the focus. Enter is a new
  line; Tab moves on and can't be typed. The wheel and the bar scroll it, and typing goes back to the caret.
- The natural size is 20 x 1 and 30 x 4. A text area keeps its last two columns for the bar and the caret.
- **Only characters the font has can be shown.** Others, such as Chinese or an emoji, show as `�`, unless you add glyphs (2.2); the text itself is right.
  Right-to-left text is shown in the order it is stored.
- Every edit works through the whole text. Set a `maxLength` where someone could paste a book: from about 50,000 characters typing gets slow.
- On a phone, a tap raises the keyboard. It may cover the field; moving it out of the way is up to you.

`FieldStyle`: `text`, `background` (`surfaceRaised`), `focusBackground` (`hover`), `placeholder` (`textDim`), `disabledText`, `selectionText` (`accentText`),
`selectionBackground` (`accent`), `caretText` (`surface`), `caretBackground` (`textStrong`). `TextAreaStyle` adds a `ScrollbarStyle`.

### `checkbox`

`[✓] Sound`. In React `<Checkbox>`, with the label as its children.

| Prop | Meaning |
| --- | --- |
| `label` | `RichText`; its first line. |
| `value`, `defaultValue` | Whether it is ticked, held by the host or by the control. |
| `onChange(value)` | A click, or Enter or Space while focused. |

`CheckboxStyle`: `text`, `mark` (`accent`), `bracket` (`textDim`), `hoverBackground` (`hover`), `focusText` (`accent`), `disabledText`, `tick` (a glyph).

### `radioGroup`

`(•) Easy  ( ) Hard`. In React `<RadioGroup>`.

| Prop | Meaning |
| --- | --- |
| `items` | `ListItem[]`; `id`, `label` and `disabled` are used. |
| `value`, `defaultValue` | The id of the chosen one, `''` for none, held by the host or by the control. |
| `direction` | `'column'` (default) or `'row'`. A row that is too wide goes on below. |
| `onChange(id)` | Another one was chosen. |

It is one stop for Tab. The arrows along it change the choice, and at its ends go on to the next control. `RadioGroupStyle` is that of a checkbox, with `bullet` for `tick`.

### `slider`

`├──────■───┤ 70`. In React `<Slider>`.

| Prop | Meaning |
| --- | --- |
| `value`, `defaultValue` | A number, held by the host or by the control. Default: `min`. |
| `min`, `max`, `step` | Default 0, 100 and 1. The steps begin at `min`, and `max` can always be chosen. |
| `showValue` | Default true. |
| `format(value)` | The text of the value. Default `String`. |
| `onChange(value)` | Every change, also during a drag. |
| `onCommit(value)` | Once when a drag or click that changed it ends, also when the drag is cut off, and after each key that did. For what is slow, such as saving. |

A press on the knob keeps the exact value. Left and Right go a step, Page Up and Page Down a tenth, Home and End to the ends. The wheel doesn't change it. `SliderStyle`: `line` (`border`), `knob` (`accent`),
`focusLine` (`textDim`), `text`, `hoverBackground` (`hover`), `disabled`, and the glyphs `left`, `track`, `right` and `knobGlyph`.

### `dropdown`

A choice from a list that opens from it. In React `<Dropdown>`.

| Prop | Meaning |
| --- | --- |
| `items` | `ListItem[]`; `hint` and nested `items` do nothing here. |
| `value`, `defaultValue` | The id of the chosen one, `''` for none, held by the host or by the control. |
| `placeholder` | Shown when nothing is chosen. |
| `maxRows` | The most items shown at once; the rest scrolls. Default 8. |
| `onChange(id)` | Another one was chosen. |

A click, Enter or Space opens it. While it is open it is a modal. Escape or a press outside closes it, as does anything that hides or disables the dropdown. `DropdownStyle`:
`text`, `background` (`surfaceRaised`), `hover`, `focusText` (`accent`), `placeholder` (`textDim`), `disabledText`, `arrow` (a glyph). What opens has the styles
`list` and `popupPanel` of the theme; `PopupPanelStyle` is `frame`, `border` and `background`.

### `colorPicker`

`██ #ffb000 ▼`, with a colour square, a hue strip and a hex field that open from it. In React `<ColorPicker>`.

| Prop | Meaning |
| --- | --- |
| `value`, `defaultValue` | `'#rrggbb'` or `'#rgb'`, held by the host or by the control. Default `'#ffffff'`; anything else counts as black. There is no alpha. |
| `onChange(hex)` | Every change, also during a drag; always `'#rrggbb'` in lower case. |

Drag in the square and the strip, or use the arrows there. Enter closes it. The hex field takes a colour as soon as what is typed is one. `ColorPickerStyle` is that of a dropdown
without `placeholder`.

### Popups

To place a popup of your own from `placeFloat`:

```ts
function placePopup(anchor: CellRect, size: Extent, screen: Extent, options?: PopupOptions): PopupPlacement
interface PopupOptions {
  side?: 'below' | 'above' | 'right' | 'left'   // default 'below'
  align?: 'start' | 'center' | 'end'            // along the anchor; default 'start'
  gap?: number                                  // cells between them
  shift?: number                                // cells along the anchor
}
interface PopupPlacement { x: number; y: number; cols: number; rows: number; side: PopupSide }
type PopupAnchor = UiNode | CellRect | { x: number; y: number } | { readonly current: UiNode | null }
function anchorRect(anchor: PopupAnchor): CellRect | null   // null for a control that isn't shown and an empty ref

placeFloat(c, size, screen) {
  const rect = anchorRect(c.props.anchor);
  return rect && placePopup(rect, size, screen);
}
```

Without room on its side it goes to the opposite one, if there is more there. Above or below, it then gets lower to fit, down to `MIN_POPUP_ROWS` (3). It
always stays on the screen. A popup below a point starts at that cell. It goes by where layout put the anchor, not by `moveLayer`.

### Message log

```ts
const log = createLog();                   // { capacity }: default LOG_CAPACITY, 500
log.add('You hit.');
log.add(['You find ', { text: '12 gold', fg: '#ffb000' }], { color: '#787878' });
```

| `MessageLog` member | What it does |
| --- | --- |
| `entries` | `{ id, text }[]`, oldest first; a new array after every change. An `id` is never used again. |
| `capacity` | How many are kept; the oldest go first. |
| `add(text, { color? })` | Adds a message and returns its entry. `color` is for text without a colour of its own. An invalid colour throws. |
| `clear()` | Removes all. |
| `subscribe(fn)` | Called after each `add` and `clear`. Returns an unsubscribe function. |

The `messageLog` control shows one, in React `<Log log={log} />`. It fills the space it gets.

- A short log fills from the top. A longer one follows the newest message until the user scrolls up; then the view holds still until it is scrolled to the end again.
- A new message is bright and fades to its normal colour in `LOG_FADE_MS` (500), at once with `animations: false`. Messages from before it was shown don't.
- It scrolls as `scrollBox` does. It takes the mouse over its whole rectangle, even where empty; `passThrough` turns that off, with the wheel.

`MessageLogStyle` is a `ScrollbarStyle` with `text`, `fresh` (`textStrong`, a new message), `background` (transparent) and `focusThumb` (`accent`).

### Parts for your own controls

**Frame.** `paintFrame(painter, cols, rows, options)` draws `┌─ Inventory ───[×]┐` and the rest of the frame.

```ts
interface PaintFrameOptions {
  frame: BorderStyle; border: Color; background: Color
  fill?: boolean                        // default true; false leaves the inside alone
  heading?: RichText; title?: Color     // the text of the title and its colour
  closeButton?: boolean; closeHot?: boolean
  close?: Color; closeHover?: Color; closeHoverBg?: Color; closeGlyph?: Glyph
}
function frameHeadingCols(heading: RichText | undefined, closeButton: boolean): number   // the width at which the title is whole
function closeButtonAt(x: number, y: number, cols: number): boolean
```

**Open and close.** For a floating control with an `open` prop. Its state needs `shown`.

```ts
init: (props) => openState(props),                          // { shown }
visible: openVisible,
changed: (c, previous) => openChanged(c, previous, look),   // look: { frame, border, background }
layerAdded: (c) => openLayerAdded(c, look),
```

`isOpen(props)` is `open`, true when left out. Use it in `modal`: `shown` stays true while the control closes.

**Scrollbar.** All take `ScrollMetrics`, `{ total, view, offset }` in rows, and count `row` from the top of the bar.

| Function | What it does |
| --- | --- |
| `scrollbarStyle(theme)` | The `ScrollbarStyle`: `trackGlyph`, `thumbGlyph`, `upGlyph`, `downGlyph`, `track` (`border`), `thumb` and `arrow` (`textDim`). |
| `paintScrollbar(painter, x, y, rows, m, style)` | Draws it, one column wide, with arrows from 3 rows on. |
| `scrollbarGrab(row, rows, m)` | How far down the thumb a press is, or null beside it. |
| `scrollbarTarget(row, rows, m)` | The offset after a press on an arrow or the track. |
| `scrollbarDrag(row, rows, m, grab)` | The offset while the thumb is dragged. |
| `scrollKey(key, m)` | The offset after a key, or null for one that doesn't scroll. |
| `maxOffset(m)`, `thumbOf(total, view, offset, trackRows)` | The largest offset; where the thumb is on its track. |

### `draw`

```ts
interface DrawProps { draw(painter: CellPainter, c: ControlView): void }
```

Your own picture. It has no size of its own: set `width` and `height`. A new `draw` function repaints, so an inline one repaints on
every render.

### 3.1 Layout

```ts
type Size = number | `${number}%` | 'fill' | 'fit'
type Anchor = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'
type Align = 'start' | 'center' | 'end' | 'stretch'
interface Extent { cols: number; rows: number }
```

| Prop | Meaning |
| --- | --- |
| `width`, `height` | A `Size`; default `'fit'`. |
| `minWidth`, `maxWidth`, `minHeight`, `maxHeight` | Limits in cells. |
| `at`, `x`, `y` | Out of the flow, at an edge or corner. |
| `alignSelf` | Overrides the parent's `align` for this one. |

- **Sizes** are a number of cells, `'50%'` of the parent's inside, `'fill'`, or `'fit'` for the size of the content. `fill` children of a row or
  column share what is left, with odd cells going to the first ones. In a parent that fits its content, `fill` and percentages count
  as `fit` when the parent's own size is worked out.
- **`at`, `x` or `y`** take a control out of the flow and place it in its parent's inside. `x` and `y` count **inwards** from the anchored
  edge: `at="bottom-right" x={2}` is 2 cells from the right. From the centre they go right and down. Without `at`, the anchor is
  `top-left`. Placed controls don't make their parent bigger.
- **Floating** controls (a definition with `layer`) are placed on the whole screen wherever they are in the tree, centred by default, and
  always moved back on screen. One bigger than the screen starts at its top left.
- Floating controls at `LAYER_ORDER.popup` or above are placed after all others, so they can go by where a control in a window is.
- Children of a control **without a `content`** lie over it, from its top left, as in a `stack`.
- A floating control's **`placeFloat(c, size, screen)`** can return a `FloatPlacement`, `{ x, y, cols?, rows? }`, in grid cells. `size` is the
  size just worked out; `c.cols` and `c.rows` are still from the last layout. Another size lays its inside out again and isn't checked
  against `minWidth` and the like. The place is still moved back on screen.
- `fit` never goes past the space that is left, so a frame stays whole and its content is cut off. A number can go past it.

A container's `content` returns:

```ts
interface ContentLayout {
  direction: 'row' | 'column' | 'stack'
  gap?: number
  insets?: Partial<Insets>              // { top, right, bottom, left }: the room for a frame or padding
  align?: Align; justify?: 'start' | 'center' | 'end'
  scroll?: { x?: number; y?: number }   // an axis scrolls when its key is set
  hidden?: boolean                      // lay the children out but show none
  stacks?: boolean                      // a row that is too wide becomes a column
}
interface ContentBox { rect: CellRect; size: Extent; scroll: { x: number; y: number } }   // c.content
```

A scroll offset is limited to what there is, so `Infinity` means the end; `c.content.scroll` is the offset in use.

## 4. React layer

```tsx
import { Column, Row, Spacer, Text, TuiRoot } from 'atomic-tui/react';

<TuiRoot theme={theme} minCols={80} minRows={25}>
  <Column at="top-right" align="end">
    <Text>Dungeon 3</Text>
    <Text style={{ text: '#ff4040' }}>{`HP ${hp}`}</Text>
  </Column>
</TuiRoot>
```

These are ordinary React components: context, state, keys, Suspense and StrictMode work as usual.

### TuiRoot

| Prop | Meaning |
| --- | --- |
| `theme` | Default `defaultTheme`. |
| `scale`, `minCols`, `minRows` | As in `createTui`. |
| `effects` | Over the whole screen. |
| `atlas`, `animator` | Default: a new atlas, the shared animator. Another one starts the UI anew; the controls keep their state. |
| `ref` | Gives the `Tui`, or null before it exists. |

It covers the element it is in, which needs a size and a `position`, and lets the mouse through to what is below (2.5). Without WebGL2 it
throws to the nearest error boundary.

### Components

`Row`, `Column`, `Stack`, `Spacer`, `Text`, `Label`, `Draw`, `Window`, `Panel`, `Scroll`, `Log`, `Button`, `List`, `Menu`, `Tabs`, `Tab`, `Dialog`,
`Bar`, `Icon`, `ItemGrid`, `Tooltip`, `TextField`, `TextArea`, `Checkbox`, `RadioGroup`, `Slider`, `Dropdown` and `ColorPicker` take the props of the controls in section 3, plus `ref`, which gives the `UiNode`.
Their props types, such as `WindowProps`, are exported here too, with `SpanProps`, `TuiRootProps` and `ControlProps`.

```tsx
<Window title="Inventory" open={open} onClose={() => setOpen(false)} resizable width={30} height={12}>
  <Scroll>
    <Text>HP <Span fg="#e04830">low</Span></Text>
  </Scroll>
</Window>
```

- **Text must be inside `<Text>`, `<Label>`, `<Button>` or `<Checkbox>`.** Their children are joined into `text`; anything but strings, numbers and `<Span>` is left out, with an
  error in the console. Other text is not shown, with one warning.
- **`<Span fg bg>` colours a part.** Spans can be nested. Write them directly inside the text, or in fragments and arrays: one that your own
  component returns isn't found.
- A `Menu`'s `anchor` can be the ref of another component.
- A list given as `title`, `text` or `items` repaints on every render unless it is made outside it. `<Span>` children don't.
- HTML elements inside the tree are never shown. Controls inside them still are.
- Children placed straight in `<TuiRoot>` lie over each other unless they have an `at`. Use a `Column` or `Row`.
- The hidden elements the components render are not an API.

### controlComponent

```ts
function controlComponent(def: ControlDef<P, S, St>): FunctionComponent<ControlProps<P, St>>
function controlComponent(def: ControlDef<P, S, St>, options: { textProp: K; rich?: boolean }): FunctionComponent<...>   // prop K becomes optional
```

Makes a component of your own control. With `textProp`, its children become that prop; without it, they are controls inside it. With `rich` the prop
can be a `RichText`, and `<Span>` children keep their colours; otherwise they become plain text.

```tsx
const Toggle = controlComponent(toggle, { textProp: 'label' });
<Toggle defaultValue onChange={setSound}>Sound</Toggle>
```

### Hooks

Only inside `<TuiRoot>`; they throw elsewhere.

| Hook | Gives |
| --- | --- |
| `useTui()` | The `Tui`. |
| `useTheme()` | The theme given to `<TuiRoot>`. |
| `useGrid()` | The `GridMetrics` of the screen. Renders again when it changes, one frame after the resize. |
| `useInput()` | The `Input` (2.5). Doesn't render again by itself; use its `subscribe` for that. |
| `useShortcut(keys, run, options?)` | A shortcut (2.5) while mounted. `options`: `{ whileModal?: boolean; enabled?: boolean }`. An inline `run` is fine. |

To focus a control, give it a `ref`:

```tsx
const name = useRef<UiNode>(null);
const input = useInput();
useShortcut('n', () => input.focus(name.current));
<NameField ref={name} />
```

### 4.1 Theme

```ts
const defaultTheme: Theme
function createTheme(input?: ThemeInput, base?: Theme): Theme   // base: default defaultTheme
interface ThemeInput {
  colors?: { [role]?: Color }; frames?: Partial<ThemeFrames>; glyphs?: Partial<ThemeGlyphs>
  controls?: { [name: string]: object | undefined }
  animations?: boolean
}
```

```ts
const theme = createTheme({
  colors: { accent: '#55ff55' },
  frames: { window: 'double' },
  controls: { text: { background: '#0c0c0e' } },   // every `text` control
});
```

**Create themes outside render**: a new theme repaints everything. An invalid colour or frame throws. A `Theme` is read-only, its colours
are packed numbers.

| `colors` | Default | Use | `colors` | Default | Use |
| --- | --- | --- | --- | --- | --- |
| `text` | `#c0c0c0` | | `accent` | `#ffb000` | |
| `textDim` | `#787878` | | `accentText` | `#0c0c0e` | text on `accent` |
| `textStrong` | `#ffffff` | | `hover` | `#2c2c32` | background |
| `surface` | `#0c0c0e` | panels | `pressed` | `#44444c` | background |
| `surfaceRaised` | `#1a1a1e` | fields and headers on a panel | `disabled` | `#505054` | text |
| `border` | `#5a5a60` | | `good` | `#6abf40` | |
| `title` | `#ffb000` | | `warning` | `#e8a020` | |
| `danger` | `#e04830` | | `info` | `#4a9fd8` | |

| Key | Values |
| --- | --- |
| `frames` | `window`, `dialog`, `group`: a `BorderStyle`, all `'single'`. |
| `glyphs` | `tick` ✓, `cross` x, `bullet` •, `up` ▲, `down` ▼, `left` ◄, `right` ►, `barFull` █, `barEmpty` (a space), `scrollTrack` ░, `scrollThumb` █ |
| `controls` | Style overrides by control name: `text`, `label`, `window`, `panel`, `scroll`, `log`, `button`, `list`, `menu`, `tabs`, `dialog`, `bar`, `icon`, `itemGrid`, `tooltip` (section 3) or your own. Default none. |
| `animations` | Default true. False: controls change at once and nothing loops. |

A control's look comes from the theme's colours, frames and glyphs, then `theme.controls[name]`, then its own `style` prop. The later one
wins, key by key.
