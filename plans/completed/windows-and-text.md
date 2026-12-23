## Feature: Windows and text
## Complexity: Complex
## Recommended Model: opus

## Description
Draggable windows and in-flow framed panels, wrapped and coloured text, labels, a vertical scrolling container and a message
log. The text, scrollbar, frame and open/close helpers made here are reused by the later control plans.

## Decided
- Coloured text is written with span tags in React (`<Text>HP <Span fg="#e04830">low</Span></Text>`) and as a list of spans
  in the core.
- The message log is a log object: `const log = createLog(); log.add('You hit.'); <Log log={log} />`. It caps its own size.
- New log messages appear at once, bright, then fade to their normal colour over about half a second.
- A window's title is at the left and its 3-cell close button at the right: `┌─ Inventory ────[×]┐`.
- Windows can be dragged. Resizing with the mouse is opt-in per window (`resizable`), by dragging the bottom-right corner,
  with a minimum size.
- Windows open with an empty frame growing in whole cells for about 150 ms, then the contents; closing reverses it. One theme
  switch turns this off.
- Dark, neutral theme with an amber accent, single-line frames, per-control `style` overrides.

## Affected Files
New, in `src/core/` (each with a `*.test.ts` beside it, except `controls/openClose.ts`, tested through `window.test.ts`):
- `text/rich.ts`: span types and comparison
- `text/wrap.ts`: wrapping, measuring, truncating, painting a line
- `text/log.ts`: `createLog`
- `controls/frame.ts`: `paintFrame`
- `controls/openClose.ts`: open and close animation for floating controls
- `controls/scrollbar.ts`: scrollbar maths and painting
- `controls/window.ts`, `controls/panel.ts`, `controls/scroll.ts`, `controls/messageLog.ts`

New: `src/react/richChildren.ts`, `richChildren.test.tsx`, `demo/WindowsDemo.tsx`.

Changed (built by earlier plans):
- `src/core/controls/text.ts`, `text.test.ts`: wrapping, spans, alignment, `label`
- `src/core/ui/layout.ts`, `layout.test.ts`: `placeFloat`
- `src/core/ui/control.ts`, `node.ts`: the `placeFloat` hook
- `src/core/ui/ui.ts`, `ui.test.ts`: `raise` does nothing when already in front
- `src/core/input/controller.ts`, `controller.test.ts`: a press raises the window
- `src/core/theme/theme.ts`: `ControlStyles` entries
- `src/core/index.ts`, `src/react/index.ts`, `src/react/controls.ts`
- `src/react/controlComponent.tsx`, `controlComponent.test.tsx`: span children
- `demo/App.tsx`, `DOCUMENTATION.md`

## Run Order
Built 9th, after 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects, 7 react-layer,
8 input. Then **9 windows-and-text**, 10 menus-and-buttons, 11 hud-pieces, 12 form-inputs, 13 demo-host, one after another.
If the built names differ from the earlier plans, use the built ones.

## Implementation Steps
Nothing in `src/core/` may import React. Each step includes its test file; the cases are under **Tests**. Controls follow the
rules in `plans/react-layer.md` step 4: `paint`, `measure`, `content`, `visible`, `style` and `placeFloat` only read; colours,
frames and glyphs come from `c.style`; handlers are method syntax.

### 1. `src/core/text/rich.ts`
```ts
export interface TextSpan { readonly text: string; readonly fg?: Color; readonly bg?: Color }
export type RichText = string | readonly (string | TextSpan)[]
export type TextLine = readonly TextSpan[]            // one line: no line breaks, no empty spans
export function toSpans(text: RichText): TextSpan[]   // a string, alone or in the list, becomes { text }; empty ones are dropped
export function plainText(text: RichText): string     // all text joined
export function sameRich(a: RichText, b: RichText): boolean
```
`sameRich`: true if `a === b`; false if exactly one is a string; two strings by `===`; two lists by equal length and, item by
item, the same kind with equal `text`, `fg` and `bg`.

### 2. `src/core/text/wrap.ts`
```ts
export interface WrapOptions { wrap?: boolean; maxRows?: number }   // wrap default true
export function wrapText(text: RichText, cols: number, options?: WrapOptions): TextLine[]
export function lineCols(line: TextLine): number
export function measureRich(text: RichText, maxCols?: number, wrap?: boolean): { cols: number; rows: number }
export function truncateLine(line: TextLine, cols: number): TextLine
export function paintLine(painter: CellPainter, x: number, y: number, line: RichText, base?: CellStyle): number
```
A *cell* is one code point after `normalize('NFC')` of its span's text (the rule of `toGlyphIds`, so counts match
`measureText`), with its span's `fg` and `bg`.

`wrapText`:
1. If `cols < 1`, or `maxRows` is below 1, return `[]`. `cols` can be `Infinity`; otherwise floor it.
2. Flatten the spans to cells. `\r\n`, `\r` and `\n` end a paragraph and are not cells. A tab becomes a space. No text gives one
   empty paragraph.
3. With `wrap` false, each paragraph is one line, however long.
4. Otherwise, per paragraph, repeat: if the rest is at most `cols` cells, it is the last line, kept as it is (trailing spaces
   too). Else find the last index `k <= cols` where cell `k` is a space and some cell before `k` isn't one. Found: the line is
   the cells before `k` with trailing spaces removed; continue after all spaces from `k`, and stop if nothing is left. Not
   found: the line is the first `cols` cells (a long word is cut); continue at `cols`. Leading spaces of a paragraph stay.
5. Join neighbouring cells with equal `fg` and `bg` into spans. An empty line is `[]`.
6. With `maxRows` and more lines than that: keep the first `maxRows` and replace the last kept one with
   `truncateLine([...last, { text: '…', fg: fg of its last span }], cols)`.

- `lineCols`: the number of cells.
- `measureRich`: `maxCols` default `Infinity`, `wrap` default true. `{ cols: longest line, rows: line count }` of `wrapText`.
- `truncateLine`: if `lineCols(line) <= cols`, the line itself. If `cols < 1`, `[]`. Else the first `cols - 1` cells and `…` with
  the colours of the last kept cell.
- `paintLine`: paints one line (usually one of `wrapText`'s; a string or list without line breaks also works). For each span of
  `toSpans(line)`, `painter.text(x + used, y, span.text, { ...base, fg: span.fg ?? base?.fg, bg: span.bg ?? base?.bg })`,
  leaving a key out when the value is undefined. Returns the cells used.

### 3. `src/core/controls/text.ts`
Change `text` and add `label`.
```ts
export interface TextProps { text: RichText; wrap?: boolean; align?: 'left' | 'center' | 'right' }  // wrap true, align 'left'
export interface TextStyle { text: Color; background: Color }          // theme text; TRANSPARENT
export const text: ControlDef<TextProps, undefined, TextStyle>         // name 'text'
export interface LabelProps { text: RichText; align?: 'left' | 'center' | 'right' }
export const label: ControlDef<LabelProps, undefined, TextStyle>       // name 'label'
```
- Both `covers: false`.
- **Important:** pass `bg` to the painter only when `toColor(style.background)` has a non-zero alpha. An explicit transparent
  background would punch a hole in a window behind the text.
- `text.measure(c, maxCols)`: `measureRich(c.props.text, maxCols, c.props.wrap ?? true)`.
- `text.paint`: `wrapText(text, c.cols, { wrap })`; line `i` on row `i` at x = 0, `floor((c.cols - w) / 2)` or `c.cols - w` for the
  alignment (`w = lineCols`, x never below 0), with `paintLine(..., { fg: style.text })`.
- `label.measure`: `{ cols: Math.min(maxCols, measureRich(text, Infinity, false).cols), rows: 1 }`.
- `label.paint`: `lines = wrapText(text, Infinity)`; take the first, adding a `…` span if there are more lines; then
  `truncateLine(line, c.cols)`; align and paint on row 0.

### 4. `src/core/controls/frame.ts`
```ts
export interface PaintFrameOptions {
  frame: BorderStyle
  border: Color                 // line colour
  background: Color             // behind the line cells, and the inside when fill is true
  fill?: boolean                // default true
  heading?: RichText            // the title text
  title?: Color                 // title colour; default border
  closeButton?: boolean         // default false
  close?: Color; closeHover?: Color; closeHoverBg?: Color
  closeGlyph?: Glyph            // default '×'
  closeHot?: boolean            // pointer over the close button
}
export function paintFrame(painter: CellPainter, cols: number, rows: number, options: PaintFrameOptions): void
export function frameHeadingCols(heading: RichText | undefined, closeButton: boolean): number
export function closeButtonAt(x: number, y: number, cols: number): boolean
```
- `paintFrame`: `painter.box(0, 0, cols, rows, { border: frame, fg: border, bg: background, fill: fill ? ' ' : undefined })`. Pass
  no `fill` key at all when `fill` is false, so the inside stays unpainted and not solid.
- Close button (when `closeButton` and `cols >= 5`): `[`, `closeGlyph`, `]` at x = `cols - 4`, `cols - 3`, `cols - 2` on row 0, in
  `close ?? border`; when `closeHot`, in `closeHover ?? close ?? border` on `closeHoverBg ?? background`.
- Heading: its first line, truncated to `n = cols - (closeButton ? 8 : 5)` cells; nothing if `n < 1`. Paint a space at x = 2,
  the line from x = 3 with `fg: title ?? border`, `bg: background`, then a space after it. Spans with their own `fg` keep it.
- `frameHeadingCols`: the width at which the heading is whole: `w + (closeButton ? 8 : 5)` with `w` the cells of its first line;
  with no heading (or `w` 0), `closeButton ? 6 : 2`.
- `closeButtonAt`: `y === 0 && x >= cols - 4 && x <= cols - 2 && cols >= 5`.

Result at 20 columns: `┌─ Inventory ────[×]┐`.

### 5. `src/core/controls/openClose.ts`
The react-layer plan's open/close recipe, for any floating control with an `open` prop (default true).
```ts
export interface OpenProps { open?: boolean }
export interface OpenState { shown: boolean }
export interface FrameLook { frame: BorderStyle; border: Color; background: Color }
export function isOpen(props: OpenProps): boolean                       // props.open ?? true
export function openState(props: OpenProps): OpenState                  // { shown: isOpen(props) }
export function openVisible(c: ControlView<OpenProps, OpenState>): boolean      // c.state.shown
export function openChanged(c: ControlView<OpenProps, OpenState>, previous: Readonly<OpenProps>, look: FrameLook): void
export function openLayerAdded(c: ControlView<OpenProps, OpenState>, look: FrameLook): void
```
- Options for both directions: `{ border: look.frame, fg: look.border, bg: look.background, animator: c.ui.animator,
  duration: c.theme.animations ? undefined : 0 }`.
- `openChanged`: return if `isOpen(previous) === isOpen(c.props)`. Now open: `c.setState({ shown: true })`; if `c.layer && c.ui`,
  `openLayer(c.ui.layers, c.layer, options)`. Now closed: without `c.layer` or `c.ui`, `c.setState({ shown: false })`; else
  `closeLayer(c.ui.layers, c.layer, { ...options, onEnd })` where `onEnd(end)` sets `shown: false` if `end === 'finished'`, or
  `end === 'cancelled' && !isOpen(c.props)`. On `'replaced'` it does nothing.
- `openLayerAdded`: if `c.layer && c.ui`, `openLayer(...)`.

### 6. `src/core/ui/layout.ts`, `control.ts`, `node.ts`: `placeFloat`
In `layout.ts`:
```ts
export interface FloatPlacement { x: number; y: number; cols?: number; rows?: number }
// added to LayoutBox:
  placeFloat?(size: Extent, screen: Extent): FloatPlacement | null
```
Replace the body of the loop over `floats` at the end of `layoutTree` with:
```ts
const { box, shown } = floats[i]!
const p = box.layoutProps
assign(box, 'cols', resolve(box, 'cols', cols, cols, false))
assign(box, 'rows', resolve(box, 'rows', rows, rows, false))
const w = work(box)
const placed = box.placeFloat?.({ cols: w.cols, rows: w.rows }, { cols, rows }) ?? null
if (placed) {
  const wantCols = placed.cols === undefined ? w.cols : whole(placed.cols)
  const wantRows = placed.rows === undefined ? undefined : whole(placed.rows)
  if (wantCols !== w.cols || (wantRows !== undefined && wantRows !== w.rows)) {
    // Lay the whole subtree out again. Widths first: heights of wrapped text depend on them.
    assign(box, 'cols', wantCols)
    assign(box, 'rows', wantRows ?? resolve(box, 'rows', rows, rows, false))
  }
}
const at = p.at ?? (isPlaced(p) ? 'top-left' : 'center')
const pos = placed ?? anchorPosition(at, Math.floor(p.x ?? 0), Math.floor(p.y ?? 0), w, screen)
put(box, Math.max(0, Math.min(Math.floor(pos.x), cols - w.cols)), Math.max(0, Math.min(Math.floor(pos.y), rows - w.rows)), screen, shown)
```
`assign` only overwrites sizes, so calling it twice is safe; floating boxes inside are queued later, by `put`. A returned size is
used as it is (no `min`/`max` clamp): the hook clamps it. The position is still kept on screen.

In `control.ts`, on `ControlDef`:
```ts
  placeFloat?(c: ControlView<P, S, St>, size: Extent, screen: Extent): FloatPlacement | null
```
Document: only for floating controls (`layer` set); `size` is the size just worked out (`c.cols` and `c.rows` are still from the
last layout); null means the normal anchor position.

In `node.ts`, `NodeImpl.placeFloat(size, screen)` returns `this.def.placeFloat?.(this.view, size, screen) ?? null`. An error is
caught the same way as in `measure` (counts as null, rethrown at the end of the pass). Export `FloatPlacement`.

### 7. `src/core/ui/ui.ts` and `src/core/input/controller.ts`: raising
- `ui.ts`: `raise(node)` does nothing (no layout mark) when there is no floating node around `node` or it is already last in
  `tops`.
- `controller.ts`, pointer `'down'`: after step 1 (the modal check) and before the disabled check, `if (hit?.node)
  ui.raise(hit.node)`. So a press on a button, or even a disabled control, in a back window brings the window forward.

### 8. `src/core/controls/scrollbar.ts`
```ts
export interface ScrollMetrics { total: number; view: number; offset: number }     // rows
export interface ScrollbarStyle {
  trackGlyph: Glyph; thumbGlyph: Glyph; upGlyph: Glyph; downGlyph: Glyph
  track: Color; thumb: Color; arrow: Color
}
export function scrollbarStyle(theme: Theme): ScrollbarStyle
export function maxOffset(m: ScrollMetrics): number                              // max(0, total - view)
export function thumbOf(total: number, view: number, offset: number, trackRows: number): { start: number; size: number }
export function paintScrollbar(painter: CellPainter, x: number, y: number, rows: number, m: ScrollMetrics, style: ScrollbarStyle): void
export function scrollbarGrab(row: number, rows: number, m: ScrollMetrics): number | null
export function scrollbarTarget(row: number, rows: number, m: ScrollMetrics): number
export function scrollbarDrag(row: number, rows: number, m: ScrollMetrics, grab: number): number
export function scrollKey(key: string, m: ScrollMetrics): number | null
```
- `scrollbarStyle`: theme glyphs `scrollTrack`, `scrollThumb`, `up`, `down`; `track` = `colors.border`, `thumb` = `colors.textDim`,
  `arrow` = `colors.textDim`.
- A bar of `rows >= 3` has an arrow at each end and a track of `rows - 2` from row 1; shorter bars are all track from row 0.
  `row` below is counted from the bar's top.
- `thumbOf`: `trackRows <= 0` gives `{ 0, 0 }`. `total <= view` gives `{ 0, trackRows }`. Else `size = max(1, floor(trackRows * view /
  total))`, `o` = offset clamped to `0..total - view`, `start = round(o / (total - view) * (trackRows - size))`; then, when
  `trackRows - size >= 2`, force `start >= 1` if `o > 0` and `start <= trackRows - size - 1` if `o < total - view`.
- `paintScrollbar`: does nothing if `rows < 1`. Arrows in `arrow`, the track in `track`, the thumb over it in `thumb`. No `bg`.
- `scrollbarGrab`: if the row is on the thumb, its distance from the thumb's first row; else null.
- `scrollbarTarget` (a press), clamped to `0..maxOffset`: up arrow `offset - 1`; down arrow `offset + 1`; track above the thumb
  `offset - max(1, view - 1)`; below `+`; on the thumb `offset`.
- `scrollbarDrag`: `free = trackRows - size`; if `free <= 0` return `offset`. Else `round(clamp(row - trackTop - grab, 0, free) /
  free * maxOffset)`.
- `scrollKey`: `ArrowUp` -1, `ArrowDown` +1, `PageUp` / `PageDown` by `max(1, view - 1)`, `Home` 0, `End` max; clamped. Other keys null.

### 9. `src/core/controls/window.ts`
```ts
export interface WindowProps {
  title?: RichText
  open?: boolean                 // default true
  onClose?(): void               // given: the close button shows. The window doesn't close itself; set open={false}
  draggable?: boolean            // default true
  resizable?: boolean            // default false
  onMove?(x: number, y: number): void            // after a drag
  onResize?(cols: number, rows: number): void    // after a resize
  gap?: number; padding?: number; align?: Align  // align default 'stretch'
}
export interface WindowState {
  shown: boolean
  pos: { x: number; y: number } | null
  size: { cols: number; rows: number } | null
  drag: { kind: 'move' | 'size'; col: number; row: number; x: number; y: number; cols: number; rows: number } | null
  onCloseButton: boolean         // the current press began on the close button
  closeHot: boolean; gripHot: boolean
}
export interface WindowStyle {
  frame: BorderStyle; border: Color; title: Color; background: Color
  close: Color; closeHover: Color; closeHoverBg: Color; closeGlyph: Glyph
  grip: Color; gripHover: Color
}
export const RESIZE_MIN = { cols: 16, rows: 5 }
export const windowControl: ControlDef<WindowProps, WindowState, WindowStyle>   // name 'window'
```
- Style from the theme: `frame` = `frames.window`, `border`, `title`, `background` = `colors.surface`, `close` = `colors.text`,
  `closeHover` = `colors.accent`, `closeHoverBg` = `colors.hover`, `closeGlyph` `'×'`, `grip` = `colors.accent`, `gripHover` =
  `colors.textStrong`. The look passed to openClose is `{ frame, border, background }`.
- `layer: LAYER_ORDER.window`; `covers` stays true; not focusable; no `modal`.
- `init`: `openState(props)` with `pos`, `size`, `drag` null and the flags false. `visible: openVisible`.
- `measure`: `{ cols: frameHeadingCols(title, !!onClose), rows: 2 }`.
- `content`: `{ direction: 'column', gap, align: align ?? 'stretch', insets: 1 + (padding ?? 0) on all four sides }`.
- `paint`: `paintFrame(painter, c.cols, c.rows, { ...c.style, heading: title, closeButton: !!onClose, closeHot })`; if
  `resizable`, `painter.put(c.cols - 1, c.rows - 1, null, { fg: gripHot ? gripHover : grip })` to recolour the corner.
- `placeFloat(c, size, screen)`: null if `state.pos` is null. Else `{ ...pos }`, and with `state.size`: `cols =
  max(minCols, min(size.cols, screen.cols))`, rows the same, where `minCols = max(8, props.minWidth ?? RESIZE_MIN.cols)` and
  `minRows = max(3, props.minHeight ?? RESIZE_MIN.rows)`.
- `changed(c, previous)`: `openChanged(c, previous, look)`. If `at`, `x` or `y` differ: `setState({ pos: null, size: null })`. Else if
  `width` or `height` differ: `setState({ size: null })`. So the host can take the window back.
- `layerAdded`: `openLayerAdded(c, look)`.
- `onPointer(c, e)`; "grip" is `resizable && e.y === c.rows - 1 && e.x >= c.cols - 2`:
  - `'down'`: return false unless `button === 0`. Clear `onCloseButton`. Then, first match: `onClose` and `closeButtonAt` →
    `onCloseButton: true`, return true. Grip → `drag: { kind: 'size', col: e.col, row: e.row, x, y, cols, rows }` from
    `c.node.rect`, and `pos: { x, y }`, return true. `draggable !== false` and `e.y === 0` → the same with `kind: 'move'`, true.
    Otherwise false.
  - `'move'` with a drag, using **grid** cells: `dc = e.col - drag.col`, `dr` likewise, `screen = c.ui.grid`. Move: `x =
    clamp(drag.x + dc, 0, max(0, screen.cols - drag.cols))`, `y` likewise, `setState({ pos })`. Size: `cols = clamp(drag.cols + dc,
    minCols, max(minCols, min(props.maxWidth ?? Infinity, screen.cols - drag.x)))`, rows likewise, `setState({ size })`. Return true.
  - `'move'` without a drag: `closeHot = !!onClose && e.target === c.node && closeButtonAt(...)`, `gripHot = e.target === c.node &&
    grip`; set only if changed; return false.
  - `'leave'`: both hot flags false.
  - `'up'`, `'cancel'`: if there is a drag: on `'up'`, call `onMove(x, y)` or `onResize(cols, rows)` if the value differs from the
    start; then `drag: null`. Don't clear `onCloseButton` here: `'click'` comes after `'up'`.
  - `'click'`: if `onCloseButton && closeButtonAt(e.x, e.y, c.cols)`, call `props.onClose?.()`.

Plan 10's Dialog reuses it: `defineControl({ ...windowControl, name: 'dialog', layer: LAYER_ORDER.dialog, modal(c) { ... } })`, with
`DialogProps extends WindowProps`, and a `modal` that depends on `isOpen(c.props)`, not on `state.shown`.

### 10. `src/core/controls/panel.ts`
```ts
export interface PanelProps { title?: RichText; fill?: boolean; gap?: number; padding?: number; align?: Align }  // fill true, align 'stretch'
export interface PanelStyle { frame: BorderStyle; border: Color; title: Color; background: Color }
export const panel: ControlDef<PanelProps, undefined, PanelStyle>   // name 'panel'
```
- In the flow: no `layer`. Style: `frames.group`, `colors.border`, `colors.title`, `colors.surface`.
- **`covers: false`.** With `fill` true every cell is painted, so the whole panel belongs to the UI. With `fill={false}` only the
  frame and title cells are painted: the inside shows the game and passes clicks, hover and wheel to it.
- `measure`: `{ cols: frameHeadingCols(title, false), rows: 2 }`. `content`: as the window's.
- `paint`: `paintFrame(painter, c.cols, c.rows, { ...c.style, heading: title, fill: c.props.fill ?? true })`. The line cells always get
  `background`, so they cover what is behind; a transparent `style.background` makes them see-through between the strokes.

### 11. `src/core/controls/scroll.ts`
```ts
export interface ScrollProps {
  offset?: number                // the host holds it
  defaultOffset?: number
  onChange?(offset: number): void
  stickToEnd?: boolean           // stay at the end while it is there; ignored when offset is given
  gap?: number
}
export interface ScrollState { offset: number; stick: boolean; grab: number | null }
export interface ScrollStyle extends ScrollbarStyle { focusThumb: Color }   // colors.accent
export const scrollBox: ControlDef<ScrollProps, ScrollState, ScrollStyle>   // name 'scroll'
export function scrollBoxTo(c: ControlView<ScrollProps, ScrollState, ScrollStyle>, offset: number): boolean
```
- `defaults: { height: 'fill' }`; `covers` true (the wheel works over its gaps).
- `init`: `offset = defaultOffset ?? 0`, `stick = !!stickToEnd`, `grab: null`.
- `content`: `{ direction: 'column', gap, align: 'stretch', insets: { right: 1 }, scroll: { y: offset ?? (state.stick ? Infinity :
  state.offset) } }`, where `offset` is the prop. The right column is always reserved for the bar.
- Metrics, from the last layout: `total = c.content.size.rows`, `view = c.content.rect.rows`, `offset = c.content.scroll.y`. With
  `c.content` null there is nothing to scroll.
- `paint`: when `total > view`, `paintScrollbar(painter, c.cols - 1, 0, c.rows, metrics, style)`, with `thumb` replaced by
  `focusThumb` when `c.focused`.
- `scrollBoxTo`: `next = clamp(floor(offset), 0, maxOffset)`; `stick = !!stickToEnd && next >= maxOffset`. If `next` equals the current
  offset and `stick` is unchanged, return false. Else `setState({ offset: next, stick })`, call `onChange(next)` if the offset
  changed, return true.
- `focusable`: `total > view`.
- `onWheel`: false if `e.rows === 0`; else `scrollBoxTo(c, current + e.rows)` (false at an end, so an outer scroller gets it).
- `onPointer`: `'down'` with button 0, `e.x === c.cols - 1` and `total > view`: `grab = scrollbarGrab(e.y, c.rows, m)`; store it; if
  null, `scrollBoxTo(c, scrollbarTarget(e.y, c.rows, m))`; return true. `'move'` with a grab: `scrollBoxTo(c, scrollbarDrag(...))`, true.
  `'up'`, `'cancel'`: `grab: null`.
- `onKey`: with no ctrl, alt, meta or shift, `n = scrollKey(e.key, m)`; return `n === null ? false : scrollBoxTo(c, n)`. At an end it
  returns false, so arrows move on to the next control.
- `onReveal(c, area)`: if `area.y < 0`, `scrollBoxTo(c, current + area.y)`; else if `area.y + area.rows > view`, `scrollBoxTo(c, current +
  min(area.y, area.y + area.rows - view))`.

### 12. `src/core/text/log.ts`
```ts
export const LOG_CAPACITY = 500
export interface LogEntry { readonly id: number; readonly text: RichText }     // ids rise by 1 from 1, never reused
export interface MessageLog {
  readonly entries: readonly LogEntry[]     // oldest first; a new array after every change
  readonly capacity: number
  add(text: RichText, options?: { color?: Color }): LogEntry   // color: for spans without their own fg
  clear(): void
  subscribe(listener: () => void): () => void   // called after each add and clear; unsubscribing twice is safe
}
export function createLog(options?: { capacity?: number }): MessageLog
```
`capacity` default 500; throw a `RangeError` unless it is an integer of at least 1. `add` appends and drops the oldest beyond the
capacity, then calls the listeners. A list given to `add` is copied. With `color`,
`text` is stored as spans, each with `fg: span.fg ?? color`. `clear` on an empty log calls no one.

### 13. `src/core/controls/messageLog.ts`
```ts
export const LOG_FADE_MS = 500
export interface MessageLogProps { log: MessageLog }
export interface MessageLogStyle extends ScrollbarStyle { text: Color; fresh: Color; background: Color; focusThumb: Color }
export const messageLog: ControlDef<MessageLogProps, MessageLogState, MessageLogStyle>   // name 'log'
// pure, exported for tests only:
export interface LogAnchor { id: number; line: number }
export function logTop(rows: readonly { id: number; line: number }[], anchor: LogAnchor | null, view: number): number
```
- Style: `text` = `colors.text`, `fresh` = `colors.textStrong`, `background` TRANSPARENT (painted only if its alpha is non-zero),
  `focusThumb` = `colors.accent`, plus `scrollbarStyle(theme)`.
- `defaults: { width: 'fill', height: 'fill' }`; `covers` true. `measure`: `{ cols: Math.min(maxCols, 30), rows: 5 }` (only used in
  a parent that fits its content).
- `MessageLogState`: `{ anchor: LogAnchor | null; grab: number | null; live: Live }`, where `live` is one mutable object made in
  `init`: `lastId` (the newest id at init, so existing entries never flash), `fades: Map<number, number>` (id → progress),
  `running: Set<Animation>` (animator's `Animation`, imported by name), `unsubscribe`, and a `WeakMap<LogEntry, { width, lines }>`
  wrap cache.
- **Rows:** wrap every entry at `max(1, c.cols - 1)` (the right column is the bar's), through the cache; the flat list is one
  `{ id, line, spans }` per wrapped line.
- `logTop`: `end = max(0, rows.length - view)`. Null anchor: `end`. Else the index of the row with the anchor's id and line (a line
  past the entry's last means its last); if the id is gone (trimmed or cleared), 0; limited to `end`.
- `paint`: rows `top .. top + view - 1` from row 0 (so a short log fills from the top). Each with `paintLine`, base `fg: text`.
  A row whose entry is in `fades` with progress `p`: every span's colour is `mixColor(from, to, p)`, where `to = span.fg ??
  style.text`, and `from` is `style.fresh` for a span without `fg`, else `mixColor(span.fg, '#ffffff', 0.6)`. Scrollbar in the
  right column when `rows.length > view`.
- **Following:** a null anchor stays at the newest. Scrolling to `top < end` stores the anchor of that row; scrolling to the end
  stores null. While anchored, new and trimmed entries don't move what is shown.
- **New entries:** `mounted` subscribes to `props.log` (and returns a cleanup that unsubscribes and cancels `running`). On a
  change: ids above `lastId` are new; set `lastId`. If there are new ones and `c.theme.animations`, play **one** animation for the
  batch: `c.ui.animator.play({ duration: LOG_FADE_MS, onUpdate: p => { set each id to p; c.repaint() }, onEnd: () => { delete
  them; drop it from running; c.repaint() } })`. `onEnd` can run before `play` returns (reduced motion), so add to `running` only
  if `!animation.done`. Then `c.repaint()`.
- `changed`: a different `log`: unsubscribe, cancel `running`, clear `fades`, set `lastId` to the new log's newest, `anchor: null`,
  subscribe.
- `focusable`, `onWheel`, `onPointer` (bar at `e.x === c.cols - 1`) and `onKey`: as `scrollBox`, with `total = rows.length`, `view =
  c.rows`, `offset = logTop(...)`, and the anchor rule above in place of `scrollBoxTo`.

### 14. `src/core/theme/theme.ts`, `src/core/index.ts`
`ControlStyles` gains `text?`, `label?`, `window?`, `panel?`, `scroll?`, `log?`, each `Partial<...Style>` (type-only imports), and
drop the eslint-disable for the empty interface. Export from the core index everything declared in steps 1-5 and 8-13, plus
`FloatPlacement`; not `logTop`/`LogAnchor`.

### 15. `src/react/richChildren.ts`, `controlComponent.tsx`
```ts
export interface SpanProps { fg?: Color; bg?: Color; children?: ReactNode }
export function Span(props: SpanProps): null                                   // only read by its parent, never draws
export function textFromChildren(children: ReactNode): { text: RichText; hasSpan: boolean; skipped: boolean }
```
`textFromChildren` walks the children: strings and numbers are text in the current colours; `null`, `undefined` and booleans are
skipped; arrays and fragments are walked; an element whose `type === Span` is walked with its `fg`/`bg` (a nested span overrides
only what it sets); any other element or value sets `skipped`. With no `Span`, `text` is one joined string. With one, it is a list
of `TextSpan`, neighbours with equal colours joined.

In `controlComponent.tsx` the options become `{ textProp: K; rich?: boolean }` (`rich` default false). When the text prop is
undefined:
1. `const got = textFromChildren(children)`. If `skipped`, one `console.error` (as before; the text says only text and `<Span>`
   may be inside).
2. If `hasSpan` and not `rich`: use `plainText(got.text)` and `console.error` once that this control takes plain text.
3. Keep the value stable, so an unchanged list doesn't repaint on each render: `const [kept, setKept] = useState(value)`; if
   `!sameRich(kept, value)` call `setKept(value)`; use `sameRich(kept, value) ? kept : value`. Call the hook unconditionally.
Spans must be written directly inside the text (or in fragments and arrays), not produced by a host's own component; say so in
the docs. Existing `textProp` users are unaffected.

### 16. `src/react/controls.ts`, `index.ts`
```ts
export const Text = controlComponent(text, { textProp: 'text', rich: true })
export const Label = controlComponent(label, { textProp: 'text', rich: true })
export const Window = controlComponent(windowControl)
export const Panel = controlComponent(panel)
export const Scroll = controlComponent(scrollBox)
export const Log = controlComponent(messageLog)
```
Export them, `Span` and `SpanProps` from the React index.

### 17. `demo/WindowsDemo.tsx`, `demo/App.tsx`
Shown with `?windows`, over a stand-in game background that logs its clicks:
- two overlapping draggable windows with `onClose`, plus HTML buttons to reopen them; one `resizable` with `minWidth={20}`,
  holding long wrapped text with coloured spans in a `<Scroll>` and a footer label under it;
- a third window with `draggable={false}` and toggles taller than the screen in a `<Scroll>`;
- a `<Panel fill={false}>` framing part of the background, and a filled one with a truncated `<Label>`;
- a `<Window>` with a `<Log>`; HTML buttons: add one message, add twenty, add one every second, clear;
- HTML switch for `theme.animations`.

### 18. `DOCUMENTATION.md`
See below.

## Public API / Documentation Changes
- **3 Controls:** `placeFloat` in the `ControlDef` table; `windowControl`, `panel`, `label`, `scrollBox`, `scrollBoxTo`, `messageLog`
  with every prop and style key; `paintFrame`, the open/close helpers, the scrollbar helpers.
- **3 Text:** `RichText`, `TextSpan`, `TextLine`, the wrapping rules and helpers; `text` now wraps by default.
- **3 Message log:** `createLog` and every member, following and the fade.
- **3.1 Layout:** floating placement and `placeFloat`.
- **2.5 Input:** a press raises the window under it.
- **4 React layer:** `Window`, `Panel`, `Label`, `Scroll`, `Log`, `Span` and its limit, `rich` on `controlComponent`.
- **4.1 Theme:** the new `controls` entries with defaults.

## Compatibility
Nothing outside the repo uses the library yet. `text` now wraps where the space is too narrow (before, it was cut off), and
`TextProps.text` widens from `string` to `RichText`.

## Tests
- **`rich.test.ts`:** `toSpans`, `plainText`, each branch of `sameRich`.
- **`wrap.test.ts`:** word breaks; a space exactly at `cols`; a long word cut; leading indent kept, also before a long word; no
  extra line for trailing spaces; `\r\n` and empty lines; `wrap: false`; `cols` 0 and `Infinity`; colours across a break;
  `'e\u0301'` is one cell; `maxRows` adds `…` with and without room; `truncateLine` at 0, 1 and exact fit; `paintLine` keeps the
  stored background when none is given.
- **`text.test.ts`:** wraps in a narrow column and the column grows in rows; alignment; a span's colour; text over a filled parent
  keeps the parent's background; `label` truncates, also multi-line.
- **`log.test.ts`:** order, ids, `color` (a span's own `fg` wins), capacity trimming, bad capacity, `clear`, notifications, a new array per change.
- **`frame.test.ts`:** the 20-column title row exactly; truncated heading with and without the button; very narrow; `fill: false`
  leaves the inside not solid; `closeButtonAt` edges.
- **`scrollbar.test.ts`:** `thumbOf` at both ends, one row off each end, tiny tracks; press on each part; drag to both ends; keys.
- **`layout.test.ts`:** `placeFloat` null keeps the anchor; a returned position is kept on screen; a returned wider size rewraps
  a child and changes its height; returned rows go to a `fill` child.
- **`ui.test.ts`:** raising the front window marks nothing.
- **`controller.test.ts`:** a press on a child of a back window raises it; also a disabled child; outside a modal it doesn't.
- **`window.test.ts`** (`testControl`, and `createUi` for two windows): picture with and without `title`/`onClose`; close by click,
  not by press on the title released over `×`; drag moves and stops at the edges, `onMove` once; resize respects minimum, maximum
  and screen, content fills the new size, `onResize`; `draggable={false}`; `x` change takes it back; `open` false then true with
  frames, reversing half-way, animations off; reopened window keeps its dragged place.
- **`panel.test.ts`:** filled covers; `fill: false` gives `nodeAt` null inside and the panel on the frame.
- **`scroll.test.ts`:** bar only on overflow; wheel to both ends returns false there; thumb drag; keys; `stickToEnd` follows, stops
  after scrolling up and resumes; `offset` held by the host; `onReveal` above and below.
- **`messageLog.test.ts`:** follows; anchored view holds through adds and trimming; `logTop` cases; rewrap on resize; a new entry
  is bright and reaches its colour after 500 ms with a fake frame source; no fade with animations off or for old entries; no
  subscription left after removal; changing `log`.
- **`richChildren.test.tsx`, `controlComponent.test.tsx`:** nested spans, fragments, numbers, a foreign element, no span gives a
  string, a re-render with equal spans doesn't change the node's prop, spans on a plain-text control.

## Edge Cases & Notes
- **Needed by later plans:** `RichText`, `wrapText`, `measureRich`, `truncateLine`, `paintLine`, `paintFrame`, the scrollbar helpers,
  the openClose helpers, `windowControl` and `placeFloat`. A list (plan 10) or text area (plan 12) draws its own rows with these.
- A control with its own layer (`layer` or `effects`) inside a `Scroll` is not clipped by it.
- A `Scroll` needs a limited height. In a window with something below it, keep its default `height: 'fill'`.
- A dragged window keeps its absolute cell when the screen resizes (pushed back on screen), no longer following its anchor.
- Windows have no keyboard close, drag or resize. A plain window doesn't take Escape, which gives the keyboard back to the game.
  Dialogs close on Escape through `modal`.
- A press raises a window but never gives it the keyboard.
- A `Log` over the game takes the mouse over its whole rectangle, even where empty; `passThrough` turns that off (and the wheel).
- Defaults chosen here, easy to change: the resize corner is drawn amber and is 2 cells wide to hit; default minimum 16 x 5; a
  short log fills from the top; log capacity 500.
- **Local model:** steps 1, 2, 8 and 12 are self-contained enough to hand over. Steps 6, 7, 9, 11, 13 and 15 are not.

## Testing Notes
Run `npm run dev` and open `?windows`:
1. Drag each window by its title, into every screen edge. Click a back window: it comes forward, also when you click a toggle in it.
2. Close with `[×]` and reopen. It reopens where you left it.
3. Resize the resizable one smaller and larger: text rewraps, the footer stays at the bottom, it stops at the minimum. Is the
   corner easy enough to find and grab?
4. Wheel over the text, drag the thumb, click the arrows and the track.
5. Add messages; watch the fade. Scroll up, add more: the view holds. Scroll to the bottom: it follows again.
6. Click inside the see-through panel: the background gets the click. On its frame it doesn't.
7. Turn animations off: windows and messages appear at once.
