## Feature: React layer and theme
## Complexity: Complex
## Recommended Model: opus

## Description
The control tree that every later control is built on: controls as plain definitions, layout in rows, columns and anchors,
repainting into layers, and one theme. On top of it, a thin React layer (`<TuiRoot>`, `<Column>`, `<Text>`) that works with
ordinary React components, not a custom renderer.

## Decided
- Hosts lay things out with rows, columns and screen anchors (`<Column at="bottom-left" width={30}>`). Sizes are cells, a
  percentage, fill, or fit the content.
- The default theme is dark and neutral: near-black panels, light grey text, single-line frames, amber accent.
- Text stays at 2x and drops to 1x only when the host's minimum grid doesn't fit. With no minimum set, extra content is
  cut off.
- One theme, plus per-control style overrides (`<Window style={{ border: '#ff4040' }}>`) that affect that control only.
- Built-in controls animate by default; one switch in the theme turns that off.

Technical decisions:
- **Ordinary components that register with the core.** `react-reconciler` is tied to one React minor (0.34 needs React
  `^19.3.0`; our peer range is `^19.0.0`), would be a runtime dependency, and host contexts wouldn't cross into its root.
- **Control logic lives in the core** as a `ControlDef`. React only wraps it, so controls work without React and are tested in
  Node by reading the buffer back as text.
- **Order comes from hidden marker elements.** Each component renders one empty `<div>` inside a hidden tree. Effects can't give
  the order: moving a keyed item runs no effects at all. React DOM keeps the elements in order for us.
- The whole visible tree is laid out again after any change, and each changed layer is repainted whole. A full screen is
  about 3,500 cells, so finer tracking isn't worth it yet.

## Affected Files
New, in `src/core/`:
- `theme/theme.ts`: theme types, the default theme, `createTheme`
- `ui/layout.ts`: pure layout
- `ui/control.ts`: `ControlDef`, `ControlView`, common props, value helpers
- `ui/node.ts`: `UiNode`, `createNode`, the interaction setter
- `ui/passThrough.ts`: a painter that draws click-through cells
- `ui/effectList.ts`: keeps a list of effects in step with a prop
- `ui/ui.ts`: `createUi`: the paint pass, layers, `nodeAt`, `focusables`
- `ui/minGrid.ts`: the minimum-grid rule
- `ui/tui.ts`: `createTui`, which assembles everything
- `ui/testControl.ts`: test helper, not exported
- `controls/containers.ts`, `controls/text.ts`, `controls/draw.ts`: the first controls
- a `*.test.ts` beside each, except `testControl.ts`

New, in `src/react/`: `markers.ts`, `context.ts`, `controlComponent.tsx`, `controls.ts`, `hooks.ts`, `TuiRoot.tsx`, `markers.test.ts`,
`controlComponent.test.tsx`, `TuiRoot.test.tsx`.

New, in `demo/`: `controls/toggle.ts`, `controls/toggle.test.ts`, `ReactDemo.tsx`.

Changed: `src/core/index.ts`, `src/react/index.ts`, `demo/App.tsx`, `package.json` and lock file, `vitest.config.ts`, `tsconfig.build.json`,
`DOCUMENTATION.md`.

## Run Order
Built 7th: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects,
**7 react-layer**, 8 input. The control plans (windows and text, menus and buttons, HUD pieces, form inputs) come after 8.

It uses, unchanged (if the built names differ, use the built ones):
- `buffer/buffer.ts`: `createBuffer`, `TextBuffer`, `CellPainter`, `CellStyle`; `buffer/color.ts`: `Color`, `toColor`;
  `buffer/box.ts`: `BorderStyle`; `buffer/layers.ts`: `createLayerStack`, `Layer`, `LayerStack`; `glyphs/codepoints.ts`: `Glyph`, `measureText`.
- `glyphs/atlas.ts`: `createGlyphAtlas`, `GlyphAtlas`. `frame.ts`: `frames`, `FrameScheduler` with the `"paint"` phase.
- `render/renderer.ts`: `createRenderer`, `Renderer`; `render/geometry.ts`: `computeGrid`, `deviceScale`, `DEFAULT_SCALE`, `GridMetrics`.
- `animation/animator.ts`: `animations`, `Animator`.
- `effects/effect.ts`: `EffectDef`, `EffectParams`; `effects/attachments.ts`: `EffectHandle`, `CellRect`.

**What this plan leaves for the input plan:** see "For the input plan" under Edge Cases & Notes. Nothing here listens to the
mouse or keyboard, so controls can be drawn hovered or focused but not used until then.

## Implementation Steps

Nothing in `src/core/` may import React. Each step includes its test file; the cases are under **Tests**.

### 1. Test setup
- `package.json`: dev dependency `happy-dom ^21`. (jsdom 31 refuses Node 24.11.)
- `vitest.config.ts`: `include` becomes `["src/**/*.test.{ts,tsx}", "demo/**/*.test.ts", "scripts/**/*.test.ts"]`. The environment stays
  `node`. Add the two `resolve.alias` entries from `vite.config.ts` (`atomic-tui`, `atomic-tui/react`), so demo tests resolve. React test files start with `// @vitest-environment happy-dom`.
- `tsconfig.build.json`: `exclude` becomes `["src/**/*.test.ts", "src/**/*.test.tsx", "src/core/ui/testControl.ts"]`.

### 2. `src/core/theme/theme.ts`

```ts
export interface ThemeColors {
  text: number; textDim: number; textStrong: number
  surface: number; surfaceRaised: number     // panels; fields and headers on a panel
  border: number; title: number
  accent: number; accentText: number         // accentText is drawn on accent
  hover: number; pressed: number             // backgrounds
  disabled: number                           // text
  good: number; warning: number; danger: number; info: number
}
export interface ThemeFrames { window: BorderStyle; dialog: BorderStyle; group: BorderStyle }
export interface ThemeGlyphs {
  tick: Glyph; cross: Glyph; bullet: Glyph
  up: Glyph; down: Glyph; left: Glyph; right: Glyph
  barFull: Glyph; barEmpty: Glyph; scrollTrack: Glyph; scrollThumb: Glyph
}
/** Style overrides for one kind of control. Each control plan adds its own optional entry. */
export interface ControlStyles {}
export interface Theme {
  readonly colors: Readonly<ThemeColors>
  readonly frames: Readonly<ThemeFrames>
  readonly glyphs: Readonly<ThemeGlyphs>
  readonly controls: ControlStyles & { readonly [name: string]: object | undefined }
  readonly animations: boolean
}
export interface ThemeInput {
  colors?: { [K in keyof ThemeColors]?: Color }
  frames?: Partial<ThemeFrames>
  glyphs?: Partial<ThemeGlyphs>
  controls?: Theme['controls']
  animations?: boolean
}
export const defaultTheme: Theme
export function createTheme(input?: ThemeInput, base?: Theme): Theme   // base default: defaultTheme
export function mergeDefined<T extends object>(base: T, ...changes: (Partial<T> | undefined)[]): T
```

- `mergeDefined`: a new object; later ones win; keys whose value is `undefined` are skipped. Internal, not exported from the index.
- `createTheme`: merge each group over `base` with `mergeDefined`. Colours go through `toColor`, so an invalid one throws here.
  `controls` merges per control name: `{ ...base.controls[name], ...input.controls[name] }`. The result is frozen one level deep.
- The empty `ControlStyles` needs an eslint-disable for `no-empty-object-type`, with a comment saying later plans fill it.

Default colours:

| Role | Value | Role | Value |
|---|---|---|---|
| text | `#c0c0c0` | accent | `#ffb000` |
| textDim | `#787878` | accentText | `#0c0c0e` |
| textStrong | `#ffffff` | hover | `#2c2c32` |
| surface | `#0c0c0e` | pressed | `#44444c` |
| surfaceRaised | `#1a1a1e` | disabled | `#505054` |
| border | `#5a5a60` | good | `#6abf40` |
| title | `#ffb000` | warning | `#e8a020` |
| danger | `#e04830` | info | `#4a9fd8` |

Frames: `single` for all three. Glyphs, in the order of the interface: `✓ x • ▲ ▼ ◄ ► █ ░ ░ █`. `animations: true`.

### 3. `src/core/ui/layout.ts`

Pure. This code was compiled and run while planning; use it as it stands.

```ts
import type { CellRect } from '../effects/attachments'   // { readonly x, y, cols, rows }

export type Size = number | `${number}%` | 'fill' | 'fit'
export type Anchor = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'
export type Align = 'start' | 'center' | 'end' | 'stretch'
export interface Extent { cols: number; rows: number }
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface LayoutProps {
  width?: Size; height?: Size
  minWidth?: number; maxWidth?: number; minHeight?: number; maxHeight?: number
  at?: Anchor; x?: number; y?: number
  alignSelf?: Align
}
export interface ContentLayout {
  direction: 'row' | 'column' | 'stack'
  gap?: number
  insets?: Partial<Insets>
  align?: Align
  justify?: 'start' | 'center' | 'end'
  scroll?: { x?: number; y?: number }
  hidden?: boolean
}
export interface ContentBox { rect: CellRect; size: Extent; scroll: { x: number; y: number } }
export interface LayoutBox {
  readonly layoutProps: LayoutProps
  readonly floating: boolean
  readonly ownLayer: boolean
  readonly boxes: readonly LayoutBox[]
  measureOwn(maxCols: number): Extent | null
  contentLayout(): ContentLayout | null
  place(rect: CellRect, clip: CellRect, content: ContentBox | null, shown: boolean): void
}
export interface Track { size: number | null; min: number; max: number }

export function intersect(a: CellRect, b: CellRect): CellRect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x, y,
    cols: Math.max(0, Math.min(a.x + a.cols, b.x + b.cols) - x),
    rows: Math.max(0, Math.min(a.y + a.rows, b.y + b.rows) - y),
  }
}

export function distribute(tracks: readonly Track[], available: number): number[] {
  const sizes = tracks.map((t) => t.size ?? 0)
  let open = tracks.flatMap((t, i) => (t.size === null ? [i] : []))
  let left = Math.max(0, available - sum(sizes))
  while (open.length > 0) {
    const share = Math.floor(left / open.length)
    const extra = left - share * open.length
    const want = open.map((_, n) => share + (n < extra ? 1 : 0))
    let bound: 'min' | 'max' = 'min'
    let fixed = open.filter((i, n) => want[n]! < tracks[i]!.min)
    if (fixed.length === 0) {
      bound = 'max'
      fixed = open.filter((i, n) => want[n]! > tracks[i]!.max)
    }
    if (fixed.length === 0) {
      open.forEach((i, n) => { sizes[i] = want[n]! })
      break
    }
    for (const i of fixed) {
      sizes[i] = tracks[i]![bound]
      left = Math.max(0, left - sizes[i]!)
    }
    open = open.filter((i) => !fixed.includes(i))
  }
  return sizes
}

export function anchorPosition(at: Anchor, inX: number, inY: number, size: Extent, area: Extent): { x: number; y: number } {
  const freeX = area.cols - size.cols
  const freeY = area.rows - size.rows
  return {
    x: at.endsWith('left') ? inX : at.endsWith('right') ? freeX - inX : Math.floor(freeX / 2) + inX,
    y: at.startsWith('top') ? inY : at.startsWith('bottom') ? freeY - inY : Math.floor(freeY / 2) + inY,
  }
}

type Axis = 'cols' | 'rows'
interface Work { content: ContentLayout | null; insets: Insets; cols: number; rows: number }

const isPlaced = (p: LayoutProps) => p.at !== undefined || p.x !== undefined || p.y !== undefined
const whole = (n: number) => Math.max(0, Math.floor(n))
const minOf = (p: LayoutProps, axis: Axis) => whole((axis === 'cols' ? p.minWidth : p.minHeight) ?? 0)
const maxOf = (p: LayoutProps, axis: Axis) =>
  Math.max(minOf(p, axis), whole((axis === 'cols' ? p.maxWidth : p.maxHeight) ?? Infinity))
const sizeOf = (p: LayoutProps, axis: Axis): Size => (axis === 'cols' ? p.width : p.height) ?? 'fit'
const clampTo = (p: LayoutProps, axis: Axis, n: number) => Math.min(maxOf(p, axis), Math.max(minOf(p, axis), n))
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)
const biggest = (list: readonly number[]) => list.reduce((a, b) => Math.max(a, b), 0)

export function layoutTree(root: LayoutBox, cols: number, rows: number): void {
  const works = new Map<LayoutBox, Work>()
  const floats: { box: LayoutBox; shown: boolean }[] = []

  function work(box: LayoutBox): Work {
    let w = works.get(box)
    if (!w) {
      const content = box.contentLayout()
      w = { content, insets: { top: 0, right: 0, bottom: 0, left: 0, ...content?.insets }, cols: 0, rows: 0 }
      works.set(box, w)
    }
    return w
  }
  const edges = (w: Work, axis: Axis) =>
    axis === 'cols' ? w.insets.left + w.insets.right : w.insets.top + w.insets.bottom
  const flowOf = (box: LayoutBox) => box.boxes.filter((b) => !b.floating && !isPlaced(b.layoutProps))
  const gapsOf = (w: Work, count: number) => (w.content?.gap ?? 0) * Math.max(0, count - 1)
  const mainAxis = (w: Work): Axis | null =>
    w.content?.direction === 'row' ? 'cols' : w.content?.direction === 'column' ? 'rows' : null
  const scrolls = (w: Work, axis: Axis) =>
    (axis === 'cols' ? w.content?.scroll?.x : w.content?.scroll?.y) !== undefined

  // The size a box wants. Widths are asked before any width is set; rows only once every width is.
  function fit(box: LayoutBox, axis: Axis, available: number): number {
    const w = work(box)
    let size = box.measureOwn(axis === 'cols' ? available : w.cols)?.[axis] ?? 0
    if (w.content) {
      const flow = flowOf(box)
      const isMain = mainAxis(w) === axis
      const gaps = isMain ? gapsOf(w, flow.length) : 0
      let left = scrolls(w, axis) ? Infinity : Math.max(0, available - edges(w, axis) - gaps)
      const wanted = flow.map((child) => {
        const n = natural(child, axis, left)
        if (isMain) left = Math.max(0, left - n)
        return n
      })
      size = Math.max(size, edges(w, axis) + (isMain ? sum(wanted) + gaps : biggest(wanted)))
    }
    return size
  }
  function natural(box: LayoutBox, axis: Axis, available: number): number {
    const size = sizeOf(box.layoutProps, axis)
    const n = typeof size === 'number' ? whole(size) : Math.min(available, fit(box, axis, available))
    return clampTo(box.layoutProps, axis, n)
  }
  // `area` is what percentages and fill refer to; `limit` is the most a fit box may take.
  function resolve(box: LayoutBox, axis: Axis, area: number, limit: number, stretch: boolean): number {
    const size = sizeOf(box.layoutProps, axis)
    let n: number
    if (typeof size === 'number') n = whole(size)
    else if (size === 'fill' || (size === 'fit' && stretch)) n = area
    else if (size === 'fit') n = Math.min(limit, fit(box, axis, limit))
    else n = whole((area * parseFloat(size)) / 100)
    return clampTo(box.layoutProps, axis, n)
  }
  function assign(box: LayoutBox, axis: Axis, size: number): void {
    const w = work(box)
    w[axis] = size
    if (!w.content) return
    const area = Math.max(0, size - edges(w, axis))
    const flow = flowOf(box)
    if (mainAxis(w) === axis) {
      const gaps = gapsOf(w, flow.length)
      let left = scrolls(w, axis) ? Infinity : Math.max(0, area - gaps)
      const tracks = flow.map((child): Track => {
        const p = child.layoutProps
        if (sizeOf(p, axis) === 'fill') return { size: null, min: minOf(p, axis), max: maxOf(p, axis) }
        const n = resolve(child, axis, area, left, false)
        left = Math.max(0, left - n)
        return { size: n, min: 0, max: 0 }
      })
      distribute(tracks, area - gaps).forEach((n, i) => assign(flow[i]!, axis, n))
    } else {
      const limit = scrolls(w, axis) ? Infinity : area
      for (const child of flow) {
        const align = child.layoutProps.alignSelf ?? w.content.align ?? 'start'
        assign(child, axis, resolve(child, axis, area, limit, align === 'stretch'))
      }
    }
    for (const child of box.boxes) {
      if (!child.floating && isPlaced(child.layoutProps)) assign(child, axis, resolve(child, axis, area, area, false))
    }
  }

  function put(box: LayoutBox, x: number, y: number, outerClip: CellRect, shown: boolean): void {
    const w = work(box)
    const rect: CellRect = { x, y, cols: w.cols, rows: w.rows }
    const clip = box.ownLayer ? rect : intersect(outerClip, rect)
    if (!w.content) {
      box.place(rect, clip, null, shown)
      return
    }
    const { direction, gap = 0, justify = 'start', align: groupAlign = 'start' } = w.content
    const inner: CellRect = {
      x: x + w.insets.left, y: y + w.insets.top,
      cols: Math.max(0, w.cols - edges(w, 'cols')), rows: Math.max(0, w.rows - edges(w, 'rows')),
    }
    const main = mainAxis(w)
    const flow = flowOf(box)
    const extent = (axis: Axis) => {
      const sizes = flow.map((child) => work(child)[axis])
      return main === axis ? sum(sizes) + gapsOf(w, flow.length) : biggest(sizes)
    }
    const size: Extent = { cols: extent('cols'), rows: extent('rows') }
    const limit = (want: number | undefined, over: number) => Math.min(Math.max(0, over), whole(want ?? 0))
    const scroll = {
      x: limit(w.content.scroll?.x, size.cols - inner.cols),
      y: limit(w.content.scroll?.y, size.rows - inner.rows),
    }
    box.place(rect, clip, { rect: inner, size, scroll }, shown)

    const childClip = intersect(clip, inner)
    const childShown = shown && !w.content.hidden
    const free = main ? Math.max(0, inner[main] - size[main]) : 0
    let along = justify === 'end' ? free : justify === 'center' ? Math.floor(free / 2) : 0
    for (const child of flow) {
      const c = work(child)
      const align = child.layoutProps.alignSelf ?? groupAlign
      const across = (axis: Axis) => {
        const spare = Math.max(0, inner[axis] - c[axis])
        return align === 'end' ? spare : align === 'center' ? Math.floor(spare / 2) : 0
      }
      const dx = direction === 'row' ? along : across('cols')
      const dy = direction === 'column' ? along : across('rows')
      put(child, inner.x + dx - scroll.x, inner.y + dy - scroll.y, childClip, childShown)
      if (main) along += c[main] + gap
    }
    for (const child of box.boxes) {
      if (child.floating) floats.push({ box: child, shown: childShown })
      else if (isPlaced(child.layoutProps)) {
        const p = child.layoutProps
        const pos = anchorPosition(p.at ?? 'top-left', Math.floor(p.x ?? 0), Math.floor(p.y ?? 0), work(child), inner)
        put(child, inner.x + pos.x, inner.y + pos.y, childClip, childShown)
      }
    }
  }

  const screen: CellRect = { x: 0, y: 0, cols, rows }
  assign(root, 'cols', cols)
  assign(root, 'rows', rows)
  put(root, 0, 0, screen, true)
  // Floating boxes found inside a floating box join the end of the list while this runs.
  for (let i = 0; i < floats.length; i++) {
    const { box, shown } = floats[i]!
    const p = box.layoutProps
    assign(box, 'cols', resolve(box, 'cols', cols, cols, false))
    assign(box, 'rows', resolve(box, 'rows', rows, rows, false))
    const w = work(box)
    const at = p.at ?? (isPlaced(p) ? 'top-left' : 'center')
    const pos = anchorPosition(at, Math.floor(p.x ?? 0), Math.floor(p.y ?? 0), w, screen)
    put(box, Math.max(0, Math.min(pos.x, cols - w.cols)), Math.max(0, Math.min(pos.y, rows - w.rows)), screen, shown)
  }
}
```

Rules it implements, to document:
- **Sizes:** a number of cells; `'50%'` of the parent's inside; `'fill'`; `'fit'` (default). `fill` children of a row or column
  share what is left, with odd cells going to the first ones. In a parent that fits its content, `fill` and percentages count as `fit`
  when the parent's own size is worked out.
- **`at`, `x` or `y`** take a child out of the flow and place it in its parent's inside. `x` and `y` count **inwards** from the
  anchored edge, so `at="bottom-right" x={2}` is 2 cells from the right. From the centre they go right and down. With no `at`, the
  anchor is `top-left`. Placed children don't make their parent bigger.
- **Floating** controls (a definition with `layer`) are placed on the whole screen wherever they are in the tree, by default
  centred, and always moved back on screen. One bigger than the screen starts at its top left.
- `fit` never goes past the space that is left, so a frame stays whole and its content is cut off. A number can go past it.
- `stack` lays its children over each other.
- **Scrolling:** an axis scrolls when its key in `scroll` is set. The offset is limited to what there is, so `Infinity` means the end.

### 4. `src/core/ui/control.ts`

```ts
export type EffectUse = EffectDef | { effect: EffectDef; params?: EffectParams; enabled?: boolean }
export interface CommonProps extends LayoutProps {
  hidden?: boolean               // takes no space, not drawn; keeps its state
  disabled?: boolean             // also disables everything inside it
  passThrough?: boolean          // it and everything inside it ignore the mouse
  layer?: boolean | number       // draw in its own layer; a number sets the order
  effects?: readonly EffectUse[] // gives it its own layer
}
export type NodeProps<P, St> = P & CommonProps & { style?: Partial<St> }

export interface ControlView<P extends object = object, S = unknown, St extends object = object> {
  readonly node: UiNode
  readonly ui: Ui | null            // null while not in a tree
  readonly layer: Layer | null      // the layer it is drawn in; null until first drawn
  readonly props: Readonly<P>
  readonly state: S
  readonly style: Readonly<St>
  readonly theme: Theme
  readonly cols: number             // own size from the last layout
  readonly rows: number
  readonly content: ContentBox | null
  readonly hovered: boolean
  readonly pressed: boolean
  readonly focused: boolean
  readonly disabled: boolean        // its own or inherited; the three above are false when true
  setState(change: Partial<S>): void
  repaint(): void
}

export interface ControlDef<P extends object = object, S = unknown, St extends object = object> {
  readonly name: string
  readonly layer?: number
  readonly covers?: boolean
  readonly defaults?: CommonProps
  init?(props: Readonly<P>): S
  style?(theme: Theme): St
  visible?(c: ControlView<P, S, St>): boolean
  measure?(c: ControlView<P, S, St>, maxCols: number): Extent
  content?(c: ControlView<P, S, St>): ContentLayout
  paint?(c: ControlView<P, S, St>, painter: CellPainter): void
  focusable?(c: ControlView<P, S, St>): boolean
  mounted?(c: ControlView<P, S, St>): void | (() => void)
  changed?(c: ControlView<P, S, St>, previous: Readonly<P>): void
  layerAdded?(c: ControlView<P, S, St>, layer: Layer): void
}
export function defineControl<P extends object, S = undefined, St extends object = object>(
  def: ControlDef<P, S, St>): ControlDef<P, S, St>      // returns def

export interface ValueView<V> {
  readonly props: { readonly value?: V; readonly onChange?: (value: V) => void }
  readonly state: { readonly value: V }
  setState(change: { value: V }): void
}
export function currentValue<V>(c: ValueView<V>): V      // props.value unless undefined, else state.value
export function changeValue<V>(c: ValueView<V>, value: V): void
export const LAYER_ORDER = { base: 0, window: 100, dialog: 200, tooltip: 300 } as const
```

- Use method syntax (`paint?(c, painter): void`) in `ControlDef` and `ControlView`, not arrow properties. Otherwise a typed definition can't be
  passed as a plain `ControlDef`.
- `changeValue`: if `Object.is(currentValue(c), value)` do nothing. If `props.value` is undefined, `setState({ value })`. Then
  `props.onChange?.(value)`.

What each definition field means (document this table):

| Field | Meaning |
|---|---|
| `name` | Also the key in `theme.controls`. |
| `layer` | The control floats: own layer at this order, placed on the whole screen. |
| `covers` | Default true: its whole rectangle belongs to the UI. False: only the cells drawn in it do. |
| `defaults` | Used for common props the user leaves out. |
| `init` | The first state. Called once per node. |
| `style` | The control's look from the theme. Its result is merged with `theme.controls[name]`, then the `style` prop. |
| `visible` | Default true. False acts like `hidden`: for a closed window that stays mounted. |
| `measure` | Its natural size, edges included. `maxCols` can be `Infinity`. For a container, the larger of this and its content is used. |
| `content` | Makes it a container. Must not read `c.cols`, `c.rows` or `c.content`. |
| `paint` | Draws from (0, 0), clipped to its rectangle, before its children. |
| `mounted` | Joined the tree. The returned function runs when it leaves. |
| `changed` | A prop other than a handler changed. `previous` are the props before. |
| `layerAdded` | Its own layer has just been added, sized and drawn. The place to call `openLayer`. |

Rules every control follows:
- `paint`, `measure`, `content`, `visible` and `style` only read. They never call `setState`.
- Colours, frames and glyphs come from `c.style`, never as literals.
- Props named like `onChange` (`/^on[A-Z]/`) are handlers. A new one never causes a repaint. Always call them through `c.props`.
- State is replaced, never changed in place. `setState` lays out and repaints; `repaint()` only repaints.
- Every animation passes `duration: 0`, and starts no loop, when `c.theme.animations` is false.

### 5. `src/core/ui/node.ts`

```ts
export interface UiNode {
  readonly def: ControlDef
  readonly view: ControlView            // one object for the node's whole life; reads live values
  readonly props: Readonly<CommonProps> // with the definition's defaults filled in
  readonly parent: UiNode | null
  readonly children: readonly UiNode[]
  readonly rect: CellRect               // laid-out position on the grid, not clipped
  readonly clip: CellRect               // the part that can be seen
  readonly layer: Layer | null
  readonly shown: boolean
  readonly disabled: boolean            // own or inherited
  readonly passThrough: boolean         // own or inherited
  update(props: object): void           // replaces all props
  setChildren(children: readonly UiNode[]): void
}
export function createNode<P extends object, S, St extends object>(def: ControlDef<P, S, St>, props: NodeProps<P, St>): UiNode

// Internal, not exported from the index:
export interface Interaction { hovered: boolean; pressed: boolean; focused: boolean }
export function setInteraction(node: UiNode, change: Partial<Interaction>): void
export interface NodeHost { readonly ui: Ui; layoutChanged(): void; paintChanged(): void }
export class NodeImpl implements UiNode, LayoutBox { /* fields used by ui.ts */ }
```

- **`createNode`** has no side effects: React's StrictMode calls it twice and drops one result. State comes from `def.init`.
- **`update`:** compare old and new props over the keys of both with `Object.is`. Always store the new ones. If a key that is not a
  handler differs: remember the oldest unreported props as `pendingPrevious`, drop the cached style, mark the node dirty and call
  `host?.layoutChanged()`.
- **`setChildren`:** the same list does nothing. A child with another parent leaves that one first. Throw an `Error` for a
  duplicate, or for a child that is the node itself or one of its ancestors. Then `host?.layoutChanged()`.
- **`setState`:** shallow-merge. If nothing differs do nothing; otherwise store a new object, mark dirty, `host?.layoutChanged()`.
- **`repaint`:** mark dirty and `host?.paintChanged()`.
- **`setInteraction`:** the same through `paintChanged()`, only if a value differs.
- **`style`** is cached: `mergeDefined(def.style?.(theme) ?? {}, theme.controls[def.name], props.style)`. A theme change drops it.
- `theme` is `host.ui.theme`, or `defaultTheme` without a host.
- **As a `LayoutBox`:** `layoutProps` is `props`; `floating` is `def.layer !== undefined`; `ownLayer` is that, or `props.layer` being `true` or a
  number, or a non-empty `props.effects`; `boxes` are the children that are visible (not `hidden`, and `def.visible` not false; ask once per layout and
  keep the answer); `measureOwn` and `contentLayout` call the definition; `place` stores its arguments.
- A layer's **order** is the `layer` prop if it is a number, else `def.layer`, else the order of the layer around it.

### 6. `src/core/ui/passThrough.ts`

`export function passThroughPainter(painter: CellPainter): CellPainter`: forwards every member, adding `passThrough: true` to each style or options
argument (also when it was left out). `region` wraps the region it gets back. `cols` and `rows` are getters.

### 7. `src/core/ui/effectList.ts`

```ts
export interface ActiveEffect { readonly def: EffectDef; readonly handle: EffectHandle }
export function syncEffects(active: readonly ActiveEffect[], wanted: readonly EffectUse[],
  add: (def: EffectDef, params: EffectParams) => EffectHandle): ActiveEffect[]
```

- An `EffectUse` with an `effect` key is the long form; otherwise it is the definition itself, with no params and enabled.
- Full params are `mergeDefined(def.params ?? {}, use.params)`, so a param left out goes back to its default.
- If `wanted` has the same definitions in the same order: `handle.set(full params)`, `handle.enabled = use.enabled ?? true`, and return `active`.
- Otherwise remove every handle, then `add` all of `wanted` in order.

### 8. `src/core/ui/ui.ts`

```ts
export type UiRenderer = Pick<Renderer, 'grid' | 'onGridChange' | 'addEffect'>
export interface UiOptions {
  renderer: UiRenderer
  layers: LayerStack
  theme?: Theme                 // default defaultTheme
  scheduler?: FrameScheduler    // default frames
  animator?: Animator           // default animations
}
export interface Ui {
  readonly root: UiNode         // a full-screen stack that covers nothing
  readonly grid: GridMetrics
  readonly layers: LayerStack
  readonly animator: Animator
  readonly theme: Theme
  setTheme(theme: Theme): void
  nodeAt(layer: Layer, x: number, y: number): UiNode | null    // a cell inside that layer's buffer
  focusables(within?: UiNode): readonly UiNode[]
  raise(node: UiNode): void
  beforeUpdate(listener: () => void): () => void
  afterUpdate(listener: () => void): () => void
  requestUpdate(): void
  flush(): void
  destroy(): void
}
export function createUi(options: UiOptions): Ui
```

**The pass** (one function, requested with `scheduler.request(pass, 'paint')`). Return at once if destroyed or already running.
1. Call the `beforeUpdate` listeners. React brings the tree up to date here.
2. If neither layout nor paint is dirty, stop.
3. If layout is dirty:
   1. **Tree:** collect all nodes from the root, parents first, hidden ones included. For each that left: run its `mounted` cleanup, clear
      its interaction, host and layer. For each that joined: set its host and call `mounted`.
   2. **Changed:** for each node with `pendingPrevious`, clear it and call `changed`.
   3. Set layout clean. `setState` in the hooks above is thereby part of this pass.
   4. `layoutTree(root, grid.cols, grid.rows)`.
   5. **Paint lists:** walk the visible, shown nodes, parents first. Work out inherited `disabled` and `passThrough`. Give each
      node to the nearest layer owner, itself included. An entry is `{ node, rect, clip, content, disabled, passThrough }`.
   6. **Layers**, as below.
4. **Paint** each layer that has a dirty node, a list different from last time (compare every field by value), a new or resized
   buffer, or a changed theme: `buffer.clear()`, then for each entry whose clip isn't empty call `paint` with
   `buffer.region(clip).region(rect)`. Both are made relative: the first to the owner's `rect`, the second to the clip. Wrap it with
   `passThroughPainter` if the entry says so. Then mark the nodes clean.
5. Call `layerAdded` for owners whose layer was added in this pass.
6. Call the `afterUpdate` listeners.
7. If something became dirty during the pass, request another for the next frame.

An error in a hook, `paint`, `measure`, `content` or a listener is caught, the pass goes on (a failed `measure` counts as 0 x 0, a failed
`content` as none), and the first error is thrown at the end. One broken control never blanks the screen.

**Layers.**
- There is a layer for the root and for every shown owner. A node hidden by `hidden`, by `visible` or by its parent's
  `ContentLayout.hidden` has none.
- Add missing ones, remove those not needed, and `resize` a buffer whose size changed. Set `order` when it changed.
- **Position:** remember the `x` and `y` last written for each layer. Write only when the new laid-out position differs from
  **those**, never by comparing with `layer.x`; otherwise a repaint would undo a `moveLayer`.
- Never write `offsetX`, `offsetY`, `opacity` or `visible`.
- **Front to back:** keep a list `tops`: the root, then each floating node in the order it was first shown. `raise(node)` finds the
  floating node around it, moves it to the end, and marks layout dirty. A node that is no longer shown leaves the list, so a reopened window
  comes back in front. The wanted sequence is, for each top, its own layer and then the non-floating ones inside it, sorted by order
  (stable). If our layers in `layers.layers` are in another sequence, call `layers.raise` on each in the wanted sequence.
- **Effects:** when an owner's layer is new or its `effects` prop changed, call `syncEffects` with
  `(def, params) => renderer.addEffect(def, { layer }, params)`. When a layer is removed, just forget its handles.

**`nodeAt(layer, x, y)`:** null for a layer this UI doesn't own. Convert the cell to laid-out grid coordinates with the owner's
`rect`. Go through that layer's list from last to first, skipping entries with `passThrough` and those whose clip doesn't contain the cell.
Return the node if its definition `covers`, or if `layer.buffer.isSolid(x, y)`. Otherwise go on. Null at the end.

**`focusables(within = root)`:** the shown nodes at or below it that aren't disabled and whose `def.focusable?.(view)` is true, in tree order. A
node scrolled out of sight is included.

**The rest**
- `layoutChanged` and `paintChanged` set a flag and request the pass, unless it is running (step 7 covers that).
- `requestUpdate`: marks layout dirty and requests the pass.
- `flush`: runs the pass now.
- `renderer.onGridChange`: mark layout dirty and `flush()`, so the new size is drawn in the same frame. Read `renderer.grid`, not
  the listener's argument, which can be out of date when the scale changes during a resize.
- `setTheme`: the same object does nothing. Otherwise drop every cached style, mark everything dirty, request.
- `destroy` (safe to call twice): cancel the pass, drop the subscription, run every `mounted` cleanup, remove its layers. Later calls do
  nothing.
- `createUi` marks layout dirty and requests a pass.

### 9. `src/core/ui/minGrid.ts`

```ts
export interface ScaleChoice {
  scale: number                 // the preferred one
  minCols?: number; minRows?: number
  deviceWidth: number; deviceHeight: number; dpr: number
}
export function chooseScale(choice: ScaleChoice): number
```

- With no minimum, or a device size of 0, or `scale <= 1`: return `scale`.
- Try `scale`, then each whole number below it down to 1. Return the first where
  `computeGrid(deviceWidth, deviceHeight, deviceScale(s, dpr))` has at least `minCols` and `minRows` (an absent one is 0).
- If none fits, return 1.

### 10. `src/core/ui/tui.ts`

```ts
export interface TuiOptions {
  container: HTMLElement
  atlas?: GlyphAtlas            // default: a new one
  theme?: Theme
  scale?: number                // default DEFAULT_SCALE
  minCols?: number; minRows?: number
  effects?: readonly EffectUse[]     // over the whole screen
  animator?: Animator; scheduler?: FrameScheduler
}
export interface Tui {
  readonly atlas: GlyphAtlas; readonly layers: LayerStack; readonly renderer: Renderer; readonly ui: Ui
  setScale(scale: number, minCols?: number, minRows?: number): void   // replaces all three
  setEffects(effects: readonly EffectUse[]): void
  destroy(): void
}
export function createTui(options: TuiOptions): Tui
```

1. Make the atlas and layer stack, then the renderer.
2. **First** add the scale listener to `onGridChange`, and call it once. It runs `chooseScale` with `renderer.canvas.width`, `.height` and
   `window.devicePixelRatio`, and calls `renderer.setScale` only if the result differs from the scale in use. The result
   depends only on the window, so it can't loop.
3. Then `createUi`, so its listener runs after the scale is settled. Then the screen effects, through `syncEffects` with target `"screen"`.
4. If a step after the renderer throws, destroy the renderer and rethrow.
5. `destroy`: the UI, then the renderer. The atlas and the animator belong to the host.

### 11. `src/core/ui/testControl.ts` (test helper for this and every later control)

```ts
export interface TestControl {
  readonly ui: Ui; readonly node: UiNode; readonly layers: LayerStack
  text(): string                 // the node's layer buffer as text
  cell(x: number, y: number): Cell | null
  frame(time?: number): void     // runs one scheduler frame
  resize(cols: number, rows: number): void
}
export function testControl<P extends object, S, St extends object>(def: ControlDef<P, S, St>, props: NodeProps<P, St>,
  options?: { cols?: number; rows?: number; theme?: Theme; children?: readonly UiNode[] }): TestControl   // 20 x 5
```
A real `createUi` over a fake renderer (`grid`, `onGridChange`, and an `addEffect` that records) and `createFrameScheduler` with a manual source.
The animator is made with that scheduler and `motionQuery: null`. It adds the node to the root and runs one frame.

### 12. `src/core/controls/containers.ts`, `text.ts`, `draw.ts`

```ts
export interface GroupProps { gap?: number; padding?: number; align?: Align; justify?: 'start' | 'center' | 'end' }
export const row: ControlDef<GroupProps>; export const column: ControlDef<GroupProps>
export const stack: ControlDef<{ padding?: number }>
export const spacer: ControlDef                 // defaults: width 'fill', height 'fill'

export interface TextProps { text: string }
export interface TextStyle { text: Color; background: Color }   // theme text; TRANSPARENT
export const text: ControlDef<TextProps, undefined, TextStyle>

export interface DrawProps { draw(painter: CellPainter, c: ControlView): void }
export const draw: ControlDef<DrawProps>        // size from width and height
```
- All of them have `covers: false`. `padding` becomes all four insets.
- `text` measures with `measureText` and draws with `painter.text`. Line breaks work. It does **not** wrap: "Windows and text" adds that to this
  same file.
- `draw` isn't a handler name, so a new function repaints. An inline one repaints on every render, which is what a host expects.

### 13. `demo/controls/toggle.ts`: the worked control

A complete control, kept in the demo as the example to copy. The form inputs plan ships the real checkbox. A library
control looks the same, but lives in `src/core/controls/`, uses relative imports and adds its style to `ControlStyles`.

```ts
import { changeValue, currentValue, defineControl, measureText } from 'atomic-tui'
import type { Color, ControlView, Glyph } from 'atomic-tui'

export interface ToggleProps {
  label: string
  value?: boolean                       // the host holds the value
  defaultValue?: boolean                // or the control does
  onChange?: (value: boolean) => void
}
export interface ToggleState { value: boolean }
export interface ToggleStyle {
  text: Color; mark: Color; hoverBg: Color; focusText: Color; disabledText: Color
  onGlyph: Glyph; offGlyph: Glyph
}
export type ToggleView = ControlView<ToggleProps, ToggleState, ToggleStyle>

export const toggle = defineControl<ToggleProps, ToggleState, ToggleStyle>({
  name: 'toggle',
  init: (props) => ({ value: props.defaultValue ?? false }),
  style: ({ colors, glyphs }) => ({
    text: colors.text, mark: colors.accent, hoverBg: colors.hover, focusText: colors.accent, disabledText: colors.disabled,
    onGlyph: glyphs.tick, offGlyph: glyphs.bullet,
  }),
  measure: (c) => ({ cols: measureText(c.props.label).cols + 2, rows: 1 }),
  focusable: () => true,
  paint(c, painter) {
    const { style } = c
    const bg = c.hovered ? style.hoverBg : undefined
    const text = c.disabled ? style.disabledText : c.focused ? style.focusText : style.text
    painter.fill(0, 0, c.cols, 1, ' ', { bg })
    painter.put(0, 0, currentValue(c) ? style.onGlyph : style.offGlyph, { fg: c.disabled ? text : style.mark })
    painter.text(2, 0, c.props.label, { fg: text })
  },
  // The input plan adds the handlers: a click, Enter or Space calls flipToggle(c) and returns true.
})
export function flipToggle(c: ToggleView): void {
  changeValue(c, !currentValue(c))
}
```

Its React wrapper is one line, and its test reads the picture back:

```tsx
export const Toggle = controlComponent(toggle, { textProp: 'label' })   // <Toggle defaultValue>Sound</Toggle>
```
```ts
const t = testControl(toggle, { label: 'Sound', defaultValue: true })
expect(t.text().split('\n')[0]!.trimEnd()).toBe('✓ Sound')
flipToggle(t.node.view as ToggleView)
t.frame()
expect(t.text().split('\n')[0]!.trimEnd()).toBe('• Sound')
```

### 14. `src/react/markers.ts`

```ts
export interface MarkerTree { register(element: Element, node: UiNode): () => void; sync(): void; destroy(): void }
export function createMarkerTree(container: Element, root: UiNode, onChange: () => void): MarkerTree
```
- `register`: store the pair in a `Map`, mark dirty, call `onChange`. The returned function removes it and does the same. It must be harmless
  after `destroy`: React cleans up the root before its children.
- A `MutationObserver` (`childList`, `subtree`) on the container marks dirty and calls `onChange`. It catches keyed moves, which run no effects.
  Registering catches a hidden `<Activity>`, which changes no elements. **Both are needed** (checked while planning with React 19.3).
- `sync`: if `observer.takeRecords()` returned any, mark dirty. If clean, return. Otherwise walk the container's elements in order: a
  registered one is the next child of the nearest registered one around it, or of `root`; an unregistered one (the host's own `<div>`) is
  skipped but its children are walked. Then call `setChildren` on the root and every registered node.
- If the walk meets text that isn't only spaces, `console.warn` once: text must be inside `<Text>`.

### 15. `src/react/context.ts` and `hooks.ts`

```ts
export interface TuiHost { readonly tui: Tui; readonly markers: MarkerTree }
export const TuiContext: Context<TuiHost | null>      // internal
export function useTuiHost(): TuiHost                 // internal; throws an Error naming <TuiRoot> when null
export function useTui(): Tui
export function useTheme(): Theme
export function useGrid(): GridMetrics
```
- `useGrid`: `useSyncExternalStore(renderer.onGridChange, () => renderer.grid)` with stable callbacks. A component that picks its layout from it
  catches up one frame after the resize.
- `useTheme`: the theme given to `TuiRoot`, through a second internal context, so it re-renders with it.

### 16. `src/react/controlComponent.tsx`

```ts
export type ControlProps<P, St> = NodeProps<P, St> & { children?: ReactNode; ref?: Ref<UiNode> }
type OptionalKey<P, K extends keyof P> = Omit<P, K> & Partial<Pick<P, K>>
export function controlComponent<P extends object, S, St extends object>(
  def: ControlDef<P, S, St>): FunctionComponent<ControlProps<P, St>>
export function controlComponent<P extends object, S, St extends object, K extends keyof P & string>(
  def: ControlDef<P, S, St>, options: { textProp: K }): FunctionComponent<ControlProps<OptionalKey<P, K>, St>>
```
The component:
1. Take `children` and `ref` out of the props. With `textProp`, if that prop is undefined, set it to the children's text: strings and
   numbers joined, `null` and booleans skipped, anything else skipped with one `console.error`.
2. `const [node] = useState(() => createNode(def, props))`.
3. `useLayoutEffect(() => { node.update(props) })`, with no dependency list.
4. `useLayoutEffect(() => markers.register(marker.current!, node), [markers, node])`.
5. `useImperativeHandle(ref, () => node, [node])`.
6. Return `<div ref={marker}>{textProp ? null : children}</div>`. Set `displayName` to `def.name`.

### 17. `src/react/controls.ts`
`Row`, `Column`, `Stack`, `Spacer`, `Draw` with `controlComponent`, and `Text` with `textProp: 'text'`.

### 18. `src/react/TuiRoot.tsx`

```tsx
export interface TuiRootProps {
  theme?: Theme; atlas?: GlyphAtlas; scale?: number; minCols?: number; minRows?: number
  effects?: readonly EffectUse[]; animator?: Animator
  children?: ReactNode; ref?: Ref<Tui | null>
}
export function TuiRoot(props: TuiRootProps): ReactNode
```
- Renders an outer `<div className="atomic-tui">` with `position: absolute; inset: 0; pointer-events: none`, and in it
  `<div hidden ref={tree}>`. The children, inside the contexts, are rendered in that only once the host object exists. Without
  `pointer-events: none` the wrapper would keep the mouse from the game even though the canvas doesn't.
- A layout effect on `[atlas, animator]`: `createTui({ container: outer, ...current props })`, `createMarkerTree(tree, ui.root, ui.requestUpdate)`,
  `ui.beforeUpdate(markers.sync)`, then store both in state. Cleanup destroys the markers, then the `Tui`. The state update needs an
  eslint-disable for `react-hooks/set-state-in-effect`: the canvas can only be made once its container exists.
- StrictMode runs this twice before the second render, so only the second one is ever used.
- Later prop changes go through layout effects: `setTheme`, `setScale(scale, minCols, minRows)`, `setEffects`. Leaving `theme` out means
  `defaultTheme`.
- A missing WebGL2 throws in the effect and reaches the host's error boundary.

### 19. Exports
- `src/core/index.ts`: everything declared in steps 2-10 and 12 except what is marked internal, `NodeHost`, `NodeImpl`, `setInteraction`,
  `passThroughPainter`, `syncEffects`, `ActiveEffect`, `mergeDefined`, `ValueView`, and from `layout.ts` everything except its types `Size`,
  `Anchor`, `Align`, `Extent`, `Insets`, `LayoutProps`, `ContentLayout` and `ContentBox`, which are exported.
- `src/react/index.ts`: `TuiRoot`, `controlComponent`, the six controls, `useTui`, `useTheme`, `useGrid`, and their prop types.

### 20. `demo/ReactDemo.tsx`, `demo/App.tsx`
Shown with `?react`; the other pages stay. In `StrictMode`, over `RendererDemo`'s background:
- a `Column` at each corner and one in the middle, one with `width="50%"`, and a `Row` with a `Spacer` in it;
- a keyed list with buttons (plain HTML) to shuffle, insert and remove;
- the `Toggle`, normal, disabled and with a `style` override; HTML buttons call `flipToggle` and `setInteraction` (demo only);
- a `Text` with a wave effect, and a `Draw` with a small picture;
- a floating demo panel (`layer: LAYER_ORDER.window`) to open and close with `openLayer` and `closeLayer`, following the pattern under Notes;
- HTML controls for: a second theme, `theme.animations`, minimum grid 80 x 25 on or off, and the frame count.

### 21. `DOCUMENTATION.md`
See below.

## Public API / Documentation Changes
All new.
- **1. Overview:** the minimal mount becomes a `TuiRoot`, with `createTui` for hosts without React. Its container needs a size and a `position`.
- **3. Controls:** `ControlDef` and its field table, `ControlView`, the rules, `UiNode`, `createUi`, layers and `LAYER_ORDER`, `value` against `defaultValue`,
  the toggle as the full example, then `row`, `column`, `stack`, `spacer`, `text` and `draw`.
- **3.1 Layout** (new): the common props and the rules under step 3.
- **4. React layer:** `TuiRoot` and every prop, the components, `controlComponent`, the hooks, `ref`. State plainly: text must be inside `<Text>`; host elements
  inside the tree are never shown; children placed straight in `TuiRoot` lie over each other unless anchored; the marker elements are not an API.
- **4.1 Theme:** every key with its default, `createTheme`, the order theme → `theme.controls` → `style` prop, `animations`. Create themes outside render.

## Compatibility
None needed. Nothing uses the library yet. `createRenderer` still works alone.

## Tests
- **`theme.test.ts`:** overrides change only their own keys; `undefined` is ignored; an invalid colour throws; `controls` merge per name; a second theme over a base.
- **`layout.test.ts`** (a small fake `LayoutBox`):
  - `distribute`: 11 over three gives 4, 4, 3; minimums `[8, 0, 0]` and maximums `[-, -, 2]` in 12 give 8, 2, 2; no room gives zeros.
  - On 40 x 10: a 30-wide column at `bottom-left`, gap 1, with 45 characters of wrapping text and a `fill` bar: the column is at 0,6 and 30 x 4, the
    text 30 x 2, the bar at 0,9.
  - A full-width row, gap 1: 5, `fill`, `fill` with a maximum of 4, `25%`: widths 5, 18, 4, 10.
  - A fitting row with insets 1, gap 1, a `fill` child of natural width 6 and one of 4: 13 x 3.
  - Too tall: heights 7, 6, 1 in 10 rows give 7, 3, 0.
  - `scroll.y: Infinity` with 6 lines in a 3-line inside gives scroll 3, and the hidden lines have an empty clip.
  - All nine anchors with offsets; a floating box centred, pushed back on screen, and too big; one inside another; `justify`; `alignSelf`; hidden content.
- **`control.test.ts`:** `currentValue` and `changeValue` with and without `value`; the same value calls nothing.
- **`node.test.ts`:** a new handler doesn't mark dirty, another prop does; `changed` gets the oldest props of several updates; `setChildren` moves, and rejects duplicates and
  cycles; style order; hover is false when disabled.
- **`passThrough.test.ts`:** cells drawn through it, also through its regions, aren't solid.
- **`effectList.test.ts`:** same list sets params; a param left out returns to its default; a changed order removes and adds.
- **`ui.test.ts`:**
  - Several changes in one frame give one pass. Nothing changed: no pass, and the buffer version stays.
  - `mounted` once, its cleanup once; leaving and rejoining within one frame calls neither.
  - Drawing is clipped to the parent. Later siblings are on top. Only the changed layer is repainted.
  - A layer moved from outside stays there after a repaint, and moves again when the layout changes.
  - The UI never writes opacity, offsets or `visible`.
  - Two floating nodes: the later is in front; `raise` swaps them and takes inner layers along; reopening brings to the front.
  - `nodeAt`: deepest node, gaps in a `covers: false` container are null, a covering one catches gaps, `passThrough`, clip, a layer moved from outside, a foreign layer.
  - `focusables`: order, disabled by a parent, hidden, `within`.
  - A grid change paints before the listener returns. A theme change repaints everything.
  - A throwing `paint` leaves the others drawn, and the error comes out. `destroy` twice.
- **`minGrid.test.ts`:** no minimum gives 2; 80 x 25 at 1366x768 gives 1 and at 1920x1080 gives 2; nothing fits gives 1; scale 3 tries 2; size 0 gives the preferred.
- **`tui.test.ts`** (mock `createRenderer`): the scale is settled before the first layout; growing the window returns to 2; `destroy`.
- **`containers.test.ts`, `text.test.ts`, `draw.test.ts`, `demo/controls/toggle.test.ts`:** through `testControl`, comparing text; the toggle also hovered, disabled, with a `style` and
  held by the host.
- **`markers.test.ts`:** order and nesting, a host `<div>` between, keyed move without registering, removal, cleanup after `destroy`, the stray text warning.
- **`controlComponent.test.tsx`** (a `TuiContext` around `createUi` with a fake renderer): StrictMode gives each node once and in order; reorder, insert, remove; state survives a
  reorder and a hidden `<Activity>`; children become `text`; `ref`; a parent that doesn't re-render while its child list reorders.
- **`TuiRoot.test.tsx`** (mock `../core/ui/tui`): under StrictMode every `createTui` but the last is destroyed; prop changes reach the setters; unmounting destroys without errors.

## Edge Cases & Notes
**For the input plan (8th).** This tree is the only registry of controls. It gets:
- `ui.nodeAt(layer, x, y)`: walk `layers.layers` from the front, skip hidden layers and opacity 0, convert with `layer.x`/`layer.y`. A layer where it returns
  null but the cell is solid (a host's own layer, the open/close frame) still belongs to the UI.
- `ui.focusables(within)` in tree order, with `node.rect` for reading order and arrow keys. It lists nodes even while their layer is hidden by an opening animation.
- `setInteraction(node, { hovered, pressed, focused })` from `ui/node.ts`. Hover should be set on the whole chain or only the target: input decides.
- `node.disabled` and `node.passThrough`, both with inheritance. `nodeAt` already skips `passThrough` nodes, but returns disabled ones: they
  block the mouse and do nothing.
- `ui.afterUpdate(fn)`: check there that the focused node is still `shown` and enabled, and what is under a mouse that hasn't moved. What it changes is drawn in the next frame.
- It adds `onPointer`, `onWheel`, `onKey` and the like to `ControlDef`, **with method syntax**, and calls them as `node.def.onPointer?.(node.view, event)`,
  going up through `node.parent`. It adds `input` to `Tui` in `tui.ts`, so `TuiRoot` gets it without changes of its own.
- A node that leaves the tree has its interaction cleared by the pass.

**For the windows plan: opening and closing.** The control stays mounted; `open` is a prop and `shown` is state.
- `init`: `shown` is `props.open`. `visible: (c) => c.state.shown`.
- `changed`, when `open` became true: `setState({ shown: true })`; if `c.layer` still exists (it was closing), call `openLayer(c.ui.layers, c.layer, ...)` at once.
- `layerAdded`: call `openLayer`. By now the buffer is sized and drawn, and no frame has shown it.
- `changed`, when `open` became false: `closeLayer(...)` with `onEnd: (end) => { if (end === 'finished' || (end === 'cancelled' && !c.props.open)) c.setState({ shown: false }) }`.
  On `'replaced'` do nothing: it was reopened. If `c.layer` is null, just set `shown` to false.
- `closeLayer` leaves the layer hidden, and the UI removes it in the next pass. If that removal happened first the frame would still finish on its own.
- A host that unmounts `<Window>` instead of using `open` gets no closing animation.

**Other notes**
- A control given its own layer isn't clipped by its parent, and is drawn in front of everything in its parent's layer.
- The UI owns the buffers of its layers and clears them. Effects and animations must not write cells there.
- `node.rect` is where layout put it. During `moveLayer` the layer is elsewhere; `nodeAt` still gives the right node.
- When only the canvas size changes by a pixel and the grid doesn't, the minimum isn't checked again. It is at the next change.
- A wrapped text whose height depends on its width works, because all widths are settled before any height.
- Markers make later screen-reader support possible (roles on real elements), but nothing is exposed now.
- **Precedent:** dc-edit's editor-layout run fixed a tab that kept the arrow keys, and could not test it "since it needs a DOM". That is why control logic
  stays out of React here.
- **Local model:** steps 2, 6, 7 and 9 are self-contained enough to hand over. Steps 5, 8, 14 and 16-18 are not.

## Testing Notes
Open the demo with `?react`:
1. Do the colours feel right: near-black, grey text, amber? Every later control is drawn in them.
2. Resize the window slowly. Corner blocks stay in their corners, the 50% column follows, nothing flickers.
3. Turn the 80 x 25 minimum on and make the window smaller: the text drops to 1x at about 1440 x 800 CSS pixels, and comes back when you widen it.
4. Shuffle, insert and remove list items: the order on screen always matches.
5. Compare the plain toggle with the one that has a `style` override.
6. Open and close the panel quickly several times. It never gets stuck or lost.
7. Switch the theme, and turn its animations off: the panel then opens at once.
8. Leave it alone with the wave off: the frame count stops.
