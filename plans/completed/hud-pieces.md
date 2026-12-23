## Feature: Game HUD pieces
## Complexity: Complex
## Recommended Model: opus

## Description
Four generic controls for a heads-up display: `Bar`, `Icon`, `ItemGrid` and `Tooltip`. Items can be dragged within and between
grids, and a bar shows what it has just lost as a trail that drains away.

## Decided
- The empty part of a bar is a solid dim colour, not `░`.
- On a drop the fill jumps down and the lost part stays in a second colour, then drains after a moment. Gains slide up.
- Item grids are shaded tiles with a one-cell gap, the selected one amber. Slots are 4x2 cells inside by default; the host can
  change that.
- The player can drag items within and between grids. The icon follows the pointer, and the host gets `onMove(from, to)` and
  updates the items.
- Dark, neutral theme with amber accent; per-control `style` overrides. Built-in controls animate by default, with one theme switch.
- Clicking a HUD control runs it and the game keeps the keyboard.
- No extra hand-drawn glyphs: bars move in half-cell steps with the font's own `▌` and `▄`.

Technical decisions:
- A bar's value text sits beside the bar (above and below for an upward one), never on it: a cell holding a letter can't be half filled.
- An item grid is **one** focusable control with its own cursor, not one control per slot.
- The carried icon and the tooltip are **parts** (menus-and-buttons): floating, click-through controls a control makes itself.
- Controls never hold the items. A drop that is not valid does nothing and calls nothing; there is no "drag out to discard".
- Icons take a string or a `GlyphArt` object, not an art name: a control can't reach the glyph atlas.

## Affected Files
New in `src/core/controls/`:
- `icon.ts`: the `icon` control and the icon helpers
- `barCells.ts`: pure half-step maths and painting
- `bar.ts`: the `bar` control and its value animation
- `tooltip.ts`: the `tooltip` wrapper, its popup, and the helpers the grid uses
- `slots.ts`: pure slot geometry
- `itemDrag.ts`: drop targets, the drop highlight, the carried icon
- `itemGrid.ts`: the `itemGrid` control
- a `*.test.ts` beside each

Changed: `src/core/theme/theme.ts` (and `theme.test.ts`), `src/core/index.ts`, `src/react/controls.ts`, `src/react/index.ts`,
`demo/App.tsx`, `DOCUMENTATION.md`. New `demo/HudDemo.tsx`.

## Run Order
Built 11th: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects, 7 react-layer,
8 input, 9 windows-and-text, 10 menus-and-buttons, **11 hud-pieces**, 12 form-inputs, 13 demo-host.

It uses, from earlier plans (if the built names differ, use the built ones):
- react-layer: `defineControl`, `ControlView`, `createNode`, `UiNode`, `LAYER_ORDER`, `testControl`, `controlComponent`.
- input: `onPointer`, `onKey`, `onFocus`, `onBlur`, `focusable`, `isActivateKey`, `c.ui.input` (`focused`, `modal`, `subscribe`,
  `shortcut`); internal `input/hit.ts`: `hitUi`, `nodeOrigin`, `nodeArea`, `isWithin`.
- animation: `c.ui.animator`, `Animation`, `easeOut`, `lerp`, `DEFAULT_DURATION`.
- glyph-atlas: `GlyphArt`, `measureText` (text-buffer).

From plans 9 and 10, checked against those plans:
- windows-and-text: `type RichText = string | readonly (string | TextSpan)[]`; `TextSpan { text; fg?; bg? }`;
  `wrapText(text: RichText, cols: number): TextLine[]`; `measureRich(text: RichText): { cols; rows }`;
  `paintLine(painter, x, y, line: RichText, style?: CellStyle)`.
- windows-and-text: `ControlDef.placeFloat?(c, size: Extent, screen: Extent): { x; y; cols?; rows? } | null`, called by `layoutTree`
  for floating boxes, the result kept on screen.
- menus-and-buttons: `ControlDef.parts?(c): readonly UiNode[]`, added to `node.children`;
  `placePopup(anchor: CellRect, size: Extent, screen: Extent, options?: { side?: 'above' | 'below' | 'left' | 'right' }): { x; y }`
  in `ui/popup.ts`, flipping to stay on screen.

## Implementation Steps
Nothing here imports React. Each step includes its test file; the cases are under **Tests**. Colours, frames and glyphs always come
from `c.style`. `onX` props are called through `c.props`.

### 1. `src/core/theme/theme.ts`
- Change the default `glyphs.barEmpty` from `░` to `' '`. Update `theme.test.ts` if it asserts the old value.
- Add to `ControlStyles` (type-only imports from the control files): `bar?: Partial<BarStyle>`, `icon?: Partial<IconStyle>`,
  `itemGrid?: Partial<ItemGridStyle>`, `tooltip?: Partial<TooltipStyle>`.

### 2. `src/core/controls/icon.ts`
```ts
export type IconSpec = string | GlyphArt
export function iconLines(icon: IconSpec): readonly string[]   // string: split on /\r\n|\r|\n/; art: art.lines
export function iconSize(icon: IconSpec): Extent               // string: measureText(icon); art: { cols: art.cols, rows: art.rows }
export function paintIcon(painter: CellPainter, x: number, y: number, icon: IconSpec, style: CellStyle): void
                                                               // painter.text of each line at (x, y + i)
export interface IconProps { icon: IconSpec }
export interface IconStyle { color: Color; background: Color } // theme colors.text; TRANSPARENT
export const icon: ControlDef<IconProps, undefined, IconStyle>
```
`name: 'icon'`, `covers: false`, `measure` = `iconSize`. `paint`: if `background` is not `TRANSPARENT`, fill the whole rectangle
with spaces on it; then `paintIcon` at (0, 0) with `fg: color`. Full-colour tiles keep their own colours (the renderer does that).

### 3. `src/core/controls/barCells.ts` (pure)
```ts
export function fraction(value: number, max: number): number
export function barHalves(part: number, length: number): number
export interface BarColors { fill: Color; trail: Color; track: Color }
export function paintBarCells(painter: CellPainter, o: {
  x: number; y: number; length: number; thickness: number; direction: 'right' | 'up'
  fill: number; trail: number            // in half cells
  colors: BarColors; halfAcross: Glyph; halfUp: Glyph
}): void
```
- `fraction`: 0 if `value` is NaN or `max` is not finite or `max <= 0`; otherwise `value / max` clamped to 0-1.
- `barHalves`: with `length <= 0`, 0. `h = Math.round(part * 2 * length)`. If `part > 0` and `h === 0`, 1. If `part < 1` and
  `h === 2 * length`, `2 * length - 1`. So a bar never looks empty while something is left, or full while something is missing.
- `paintBarCells`: `t = max(fill, trail)`. The colour of half `k` is `fill` if `k < fill`, else `trail` if `k < t`, else `track`.
  Cell `i` (0 to `length - 1`) has halves `a = colour(2i)` and `b = colour(2i + 1)`.
  - `a === b`: a space with `bg: a`.
  - Otherwise, `'right'`: `halfAcross` with `fg: a, bg: b`. `'up'`: `halfUp` with `fg: a` (the lower half), `bg: b`.
  - `'right'`: cell `i` is at column `x + i`, repeated on rows `y .. y + thickness - 1`.
  - `'up'`: cell `i` is at row `y + length - 1 - i`, repeated on columns `x .. x + thickness - 1`.

### 4. `src/core/controls/bar.ts`
```ts
export interface BarProps {
  value: number
  max?: number                                  // default 100
  direction?: 'right' | 'up'                    // default 'right'
  label?: RichText                              // first line only
  showValue?: boolean                           // default true
  format?: (value: number, max: number) => string
  thickness?: number                            // rows across, columns upwards; default 1
  warnBelow?: number; dangerBelow?: number      // fractions 0-1; off by default
}
export interface BarState { fill: number; trail: number; target: number }   // fractions
export interface BarStyle extends BarColors {
  warning: Color; danger: Color; text: Color; label: Color; halfAcross: Glyph; halfUp: Glyph
}
export const BAR_LENGTH = 10, BAR_HEIGHT = 8, TRAIL_DELAY = 500, TRAIL_DRAIN = 300
export const bar: ControlDef<BarProps, BarState, BarStyle>
```
- Style: `fill` colors.good, `trail` colors.textStrong, `track` colors.hover, `warning`, `danger`, `text` colors.text,
  `label` colors.textDim, `halfAcross: '▌'`, `halfUp: '▄'`.
- `name: 'bar'`, `covers: false` (only drawn cells take clicks).
- **Value text:** default `` `${Math.ceil(Math.max(0, value))}/${Math.ceil(max)}` `` (or `format`). Its reserved width is the longer
  of the text for `value` and for `max`, so the bar doesn't move as digits drop. It is padded at the start. It always shows the
  current value at once, also while the bar is still moving. Values above `max` are shown as they are.
- **Across:** `[label] [bar] [value]`, one space between the parts that exist. `measure`: label width + `BAR_LENGTH` + value width +
  spaces, by `thickness` rows. The bar gets what `c.cols` leaves (0 or more). Text is on row `floor((thickness - 1) / 2)`.
- **Upwards:** label on the top row, value on the bottom row, both centred; the bar between them, `thickness` columns, centred.
  `measure`: `max(thickness, label width, value width)` by `BAR_HEIGHT` + one row for each of label and value.
- **Paint:** `f = barHalves(state.fill, length)`, `t = barHalves(state.trail, length)`. The fill colour is `danger` if `dangerBelow`
  is set and `state.target <= dangerBelow`, else `warning` likewise for `warnBelow`, else `fill`. Text has no background.
- **State:** `init` sets all three to `fraction(value, max)`.
- **Animation:** keep `{ slide?: Animation; drain?: Animation }` in a module `WeakMap<UiNode, ...>`. Both use `c.ui.animator` with
  `target: c.node` and channels `'fill'` and `'trail'`. `mounted` returns a function that cancels both.
- `changed(c, previous)`, with `f = fraction(value, max)`:
  1. If `max` differs from `previous.max` (default 100 for both), or `!c.theme.animations`, or `c.ui` is null: cancel both and set all
     three to `f`. A new maximum is not damage.
  2. Else if `f === state.target`: return.
  3. **Drop** (`f < state.target`): cancel the slide. `top = max(state.trail, state.fill)`. `setState({ target: f, fill: f, trail: top })`.
     Play the drain: `{ delay: TRAIL_DELAY, duration: TRAIL_DRAIN, ease: easeOut }`, `onUpdate(p)` sets
     `trail = max(lerp(top, c.state.target, p), c.state.fill)`. A further hit restarts the delay and keeps the old top.
  4. **Gain** (`f > state.target`): `from = state.fill`. If `f >= state.trail`, cancel the drain and set `trail = from`; otherwise leave
     it running (it now drains to the new value). `setState({ target: f })`, then play the slide
     `{ duration: DEFAULT_DURATION, ease: easeOut }`, `onUpdate(p)`: `v = lerp(from, f, p)`, set `fill = v`, `trail = max(c.state.trail, v)`.
- Reduced motion needs no code: the animator ends both at once.

### 5. `src/core/controls/tooltip.ts`
```ts
export interface TooltipStyle { text: Color; background: Color; border: Color; frame: BorderStyle }
export function tooltipStyle(theme: Theme): TooltipStyle   // colors.text, surfaceRaised, border, 'single'
export const TOOLTIP_DELAY = 400, TOOLTIP_WIDTH = 30
export interface TooltipPopupProps { text: RichText; anchor: CellRect; wrapAt?: number }
export const tooltipPopup: ControlDef<TooltipPopupProps, undefined, TooltipStyle>
export function createTooltipPopup(props: TooltipPopupProps, style: TooltipStyle): UiNode
export interface Delay { start(ms: number, run: () => void): void; cancel(): void }
export function createDelay(): Delay                       // one setTimeout; start cancels the previous one
export interface TooltipProps { text: RichText; delay?: number; wrapAt?: number }
export const tooltip: ControlDef<TooltipProps, { popup: UiNode | null }, TooltipStyle>
```
- **Popup:** `name: 'tooltipPopup'`, `layer: LAYER_ORDER.tooltip`, `defaults: { passThrough: true }`. Wrap width is
  `max(1, min(wrapAt ?? TOOLTIP_WIDTH, maxCols - 4))`. `measure`: longest wrapped line + 4 by lines + 2.
  `paint`: `box(0, 0, cols, rows, { border: frame, fg: border, bg: background, fill: ' ' })`, then `paintLine` for each line at
  (2, 1 + i) with `fg: text`; spans keep their own colours. `placeFloat`:
  `placePopup(props.anchor, size, screen, { side: 'above' })`.
- **`createTooltipPopup`:** `createNode(tooltipPopup, { ...props, passThrough: true, style })`.
- **Wrapper** (`name: 'tooltip'`, `covers: false`, style `tooltipStyle`): `content: () => ({ direction: 'stack' })`,
  `parts: (c) => (c.state.popup ? [c.state.popup] : [])`. Its children are the thing described. Layout props go on the wrapper.
- **When it shows:** two reasons, *hover* and *focus*, kept per node in a `WeakMap`.
  - `onPointer`: `'enter'` sets hover, `'leave'` clears it (both reach every node in the chain, so a child counts, also a disabled
    one). Never returns true.
  - Focus: `mounted` subscribes to `c.ui?.input`; focus is `focused !== null && isWithin(focused, c.node)`.
  - When either becomes true and neither was: `delay.start(props.delay ?? TOOLTIP_DELAY, show)`. When both are false: cancel and
    `setState({ popup: null })`.
  - `show`: nothing if `c.ui` is null or `text` is empty. Otherwise make the popup with `anchor: nodeArea(c.node)`, `c.style`.
- `changed`: if a popup is up and `text` or `wrapAt` changed, make a new one.
- `mounted` cleanup: cancel the delay, unsubscribe, clear the reasons.
- Touch never hovers, so a finger sees no tooltip.

### 6. `src/core/controls/slots.ts` (pure)
```ts
export const SLOT_GAP = 1
export interface SlotLayout { columns: number; rows: number; slotCols: number; slotRows: number }
export function gridSize(g: SlotLayout): Extent
export function slotRect(g: SlotLayout, index: number): CellRect
export function slotAt(g: SlotLayout, x: number, y: number): number | null
export function neighbour(g: SlotLayout, index: number, direction: Direction): number | null
```
- All four numbers are floored; the slot sizes are at least 1, the counts at least 0.
- `gridSize`: `columns * slotCols + max(0, columns - 1) * SLOT_GAP`, rows the same.
- `slotRect`: column `index % columns`, row `floor(index / columns)`; origin is that times `slotCols + 1` (or `slotRows + 1`).
- `slotAt`: null outside the grid and in a gap; otherwise `row * columns + column`.
- `neighbour`: the next slot that way, or null at the edge. No wrapping.

### 7. `src/core/controls/itemDrag.ts`
```ts
export interface SlotRef { grid: string; index: number }
export interface DropTarget { node: UiNode; index: number }
export function findDrop(c: ItemGridView, col: number, row: number, from: number, item: Item): DropTarget | null
export function setDropMark(node: UiNode, index: number | null): void   // WeakMap, then node.view.repaint()
export function dropMark(node: UiNode): number | null
export interface ItemGhostProps {
  icon: IconSpec; color: Color; count?: number; countColor: Color
  slotCols: number; slotRows: number; col: number; row: number       // the pointer's grid cell
}
export const itemGhost: ControlDef<ItemGhostProps>
export function paintItem(painter: CellPainter, cols: number, rows: number, icon: IconSpec, count: number | undefined,
  iconStyle: CellStyle, countStyle: CellStyle): void
```
Type-only imports from `itemGrid.ts`; recognise a grid by `node.def.name === 'itemGrid'`.
- **`findDrop`** returns null at the first failing check:
  1. `c.ui` exists. `hit = hitUi(c.ui.layers, c.ui, col, row)`; `hit.node` is an item grid. `hitUi` takes the frontmost thing, so a
     window, dialog sheet or bare solid cell in front of a grid blocks the drop. Click-through layers (the carried icon, tooltips) are
     ignored.
  2. The target isn't `disabled`. With `c.ui.input?.modal` set, the target is within it.
  3. `origin = nodeOrigin(target)`; `i = slotAt(target layout, col - origin.x, row - origin.y)` is not null (a gap is no slot).
  4. Slot `i` of the target isn't disabled (`isSlotDisabled`, step 8).
  5. It is not the source grid's own slot `from`.
  6. The target's `canDrop?.({ grid: source name, index: from }, i, item)` is not `false`.
- **`paintItem`:** the icon centred, `x = floor((cols - w) / 2)`, `y` the same (a larger icon is clipped by the painter). Then, if
  `count !== undefined && count !== 1`, the number right-aligned on the last row; `+` instead if it is longer than `cols`.
- **`itemGhost`:** `name: 'itemGhost'`, `layer: LAYER_ORDER.tooltip`, `covers: false`, `defaults: { passThrough: true }`.
  `measure`: `slotCols` by `slotRows`. `placeFloat`: `{ x: col - floor(size.cols / 2), y: row - floor(size.rows / 2) }`. `paint`:
  `paintItem` with no background, so only the icon and count are seen. It moves in whole cells, in its own layer, and is held on screen.

### 8. `src/core/controls/itemGrid.ts`
```ts
export interface Item {
  id: string; icon: IconSpec; color?: Color; count?: number; tooltip?: RichText; disabled?: boolean
}
export interface ItemGridProps {
  name?: string                       // which grid, in SlotRef; default ''
  columns: number; rows: number
  items: readonly (Item | null | undefined)[]     // row by row; extras ignored
  slotCols?: number; slotRows?: number            // default 4 and 2
  disabledSlots?: readonly number[]
  selected?: number | null; defaultSelected?: number | null
  onSelect?: (index: number) => void
  onActivate?: (index: number, item: Item) => void
  onContext?: (slot: SlotRef, item: Item | null, area: CellRect) => void   // area: the slot, in grid cells
  onMove?: (from: SlotRef, to: SlotRef) => void   // without it, nothing can be dragged out of this grid
  canDrop?: (from: SlotRef, toIndex: number, item: Item) => boolean
}
export function isSlotDisabled(props: ItemGridProps, index: number): boolean   // in disabledSlots, or its item is disabled
export interface ItemGridState {
  selected: number | null; cursor: number; hover: number | null
  press: { index: number; button: number; col: number; row: number; dragged: boolean } | null
  drag: { from: number; id: string; target: DropTarget | null; ghost: UiNode } | null
  tip: { index: number; popup: UiNode } | null
}
export interface ItemGridStyle {
  tile: Color; hoverTile: Color; selectedTile: Color; disabledTile: Color; dropTile: Color
  icon: Color; selectedIcon: Color; disabledIcon: Color; count: Color; mark: Color; selectedMark: Color
  markLeft: Glyph; markRight: Glyph
}
export type ItemGridView = ControlView<ItemGridProps, ItemGridState, ItemGridStyle>
export const itemGrid: ControlDef<ItemGridProps, ItemGridState, ItemGridStyle>
```
- Style: tile colors.hover, hover and drop colors.pressed, selected colors.accent, disabled colors.surfaceRaised; icon colors.text,
  selectedIcon colors.accentText, disabledIcon colors.disabled, count colors.textStrong, mark colors.accent, selectedMark
  colors.textStrong, `'▌'`, `'▐'`.
- `name: 'itemGrid'`, `covers: false` (the gaps let the game through), `focusable: () => true`, `measure` = `gridSize`.
- No `content`: plan 10's layout places the parts of a control without one.
- `parts`: `drag.ghost` and `tip.popup`, whichever exist.
- **Selection:** `props.selected` if not undefined, else `state.selected`. `select(i)`: if it differs, store it (when uncontrolled),
  then `onSelect(i)`.
- **Paint,** per slot: tile = disabled (or the whole grid disabled) → `disabledTile`; else selected → `selectedTile`; else drop mark →
  `dropTile`; else `state.hover === i` → `hoverTile`; else `tile`. Fill the slot with spaces on it, then `paintItem` in
  `painter.region(...slotRect)`. Icon colour: disabled, or the slot being dragged from → `disabledIcon`; else `item.color`; else
  `selectedIcon` on a selected slot, else `icon`. Count colour: `selectedIcon` on a selected slot, else `count`. Then, on the cursor
  slot while focused and on the drop-marked slot: `markLeft` in the slot's first column and `markRight` in its last, on every row.
- **`onPointer`** (`i = slotAt(event.x, event.y)`):
  - `'down'`: hide the tooltip. If `i` is null or the button is neither 0 nor 2: return false. Set
    `press = { index: i, button, col: event.col, row: event.row, dragged: false }` and `cursor: i`. Return true.
  - `'move'` with `event.button === -1` (no press), and `'enter'`: `hover = i`; update the tooltip (below).
  - `'leave'`: `hover = null`; hide the tooltip.
  - `'move'` while pressed: with no drag, start one if all hold: `press.button === 0`, `event.col/row` differs from the press cell,
    `onMove` is set, slot `press.index` has an item and isn't disabled. **Start:** set `press.dragged`; make the ghost with
    `createNode(itemGhost, { icon, color: item.color ?? style.icon, count, countColor: style.count, slotCols, slotRows, col, row,
    passThrough: true })`; register `c.ui.input?.shortcut('Escape', ..., { whileModal: true })`, which ends the drag and returns true.
    With a drag: `ghost.update(...)` with the new `col` and `row` (all props again); `target = findDrop(...)`; move the drop mark
    (clear the old node's, set the new one's); `setState` a new `drag`. The source can highlight another grid this way, since input
    hovers nothing outside the pressed control.
  - `'up'`: with a drag, `target = findDrop(...)` at `event.col/row` again. End the drag. If `target` is not null and
    `items[from]?.id` is still `drag.id`, call `onMove({ grid: name, index: from }, { grid: target's name, index: target.index })`.
    Only the **source** grid's `onMove` is called, once. The host moves, swaps or merges.
  - `'click'`: do nothing if `press` is null, `press.dragged`, `i !== press.index`, or the slot is disabled. Button 2:
    `onContext(ref, item ?? null, area)`. Button 0: `select(i)`; if `event.clicks === 2` and there is an item, `onActivate(i, item)`.
  - `'cancel'`: end the drag, `press = null`.
- **End the drag** (safe to call with none, and with `c.ui` null): clear the drop mark, unregister the Escape shortcut, set
  `drag: null`.
- **Where a release does nothing:** a gap, the source slot, a disabled slot or grid, `canDrop` false, any other control or window,
  empty screen or game, the leftover strip, off the browser window. The item stays, and no callback runs.
- **A game press never starts a drag.** A drag starts only after a `'down'` reached this grid, and input delivers no events of a
  press that began outside the UI. Add no other way to start one.
- **`onKey`:** `Escape` during a drag: end it, true. `ContextMenu`, or `F10` with shift: `onContext` for the cursor slot unless
  disabled, true. Arrows with no modifiers: `neighbour(cursor)`; null returns **false**, so focus moves on; otherwise set the cursor,
  update the tooltip, true. `isActivateKey`: unless the slot is disabled, `select(cursor)` and, with an item, `onActivate`; true.
  Everything else false.
- `onFocus`: `cursor = selected ?? cursor`, clamped to the slots; show its tooltip. `onBlur`: hide the tooltip.
- **Tooltip:** wanted slot = the hovered one, or the cursor while focused and not hovered; only if its item has `tooltip` and there
  is no drag. When the wanted slot changes: hide, cancel the delay and, if there is one, `delay.start(TOOLTIP_DELAY, show)`. `show`
  makes `createTooltipPopup({ text, anchor: slotRect moved by nodeOrigin(c.node) }, mergeDefined(tooltipStyle(c.theme), c.theme.controls.tooltip))`.
- `changed`: if a drag is on and `items[drag.from]?.id !== drag.id`, end it. If the tooltip's item or text changed, hide it. Clamp
  `cursor`.
- `mounted` cleanup: end the drag, cancel the delay.

### 9. `src/core/index.ts`
Export `icon`, `bar`, `tooltip`, `itemGrid` and the types `IconSpec`, `IconProps`, `IconStyle`, `BarProps`, `BarStyle`,
`TooltipProps`, `TooltipStyle`, `Item`, `SlotRef`, `ItemGridProps`, `ItemGridStyle`. Everything else is internal.

### 10. `src/react/controls.ts` and `src/react/index.ts`
`Bar`, `Icon`, `ItemGrid`, `Tooltip` = `controlComponent(def)`; export them with their prop types.

### 11. `demo/HudDemo.tsx` and `demo/App.tsx`
Shown with `?hud`, over the stand-in game `<div>` pattern of `InputDemo` (it logs what reaches it):
- top left: red HP and blue MP bars with `-7`, `-30`, `+15`, full and empty HTML buttons, a `max` toggle, and two upward bars;
- bottom: an 8×1 hotbar (`name="hotbar"`); in a window, a 5×3 inventory (`name="bag"`) with items that have counts, tooltips, one
  disabled item, one disabled slot, and a 4×2 art icon registered on the atlas; and a third grid whose `canDrop` accepts only one item;
- one `onMove` that swaps the two slots across grids, and a list of the last callbacks;
- a `Tooltip` round a `Button`, a button that opens a dialog containing a grid, and `useShortcut` for keys 1-8 selecting the hotbar.

### 12. `DOCUMENTATION.md`
See below.

## Public API / Documentation Changes
New: `bar`/`<Bar>`, `icon`/`<Icon>`, `itemGrid`/`<ItemGrid>`, `tooltip`/`<Tooltip>`, the types in step 9, and theme entries
`controls.bar`, `.icon`, `.itemGrid`, `.tooltip`. Changed: the default `glyphs.barEmpty` is a space.
- **3 Controls:** a subsection for each, with every prop, the style keys and an example. For bars: half-cell steps, the trail timings,
  that a changed `max` doesn't animate. For grids: items, `name` and `SlotRef`, the drag rules and every case where a release does
  nothing, keyboard keys, that dragging is mouse and touch only. For icons: registering art and passing the object.
- **4 React layer:** the four components.
- **4.1 Theme:** the new default and entries.

## Compatibility
None needed. A theme that relied on the default `barEmpty` being `░` now gets a space.

## Tests
Use `testControl`; `vi.useFakeTimers()` for delays. Two grids go side by side in a `row` as its children.
- **`icon.test.ts`:** size and drawing of a string, a two-line string and art; background only when set.
- **`barCells.test.ts`:** `fraction` with NaN, `max` 0, over and under; `barHalves` rounding, the sliver and nearly-full rules, length 0;
  whole, half, fill-to-trail and trail-to-track cells with their colours; upwards order; thickness 2.
- **`bar.test.ts`:** text and layout with and without label and value; width stays the same from 100 to 99; upwards. A drop: fill at once,
  trail held until 500 ms, gone by 800 ms. Two hits keep the first top. Gain slides. A heal during a drain never shows trail past the
  target. A changed `max`, `animations: false` and reduced motion jump. Thresholds change the colour. Removal cancels.
- **`slots.test.ts`:** sizes, rects, gaps give null, edges of `neighbour`, a single column.
- **`tooltip.test.ts`:** nothing before the delay; hover and leave; a disabled child; focus and blur; empty text; wrapping and size; the
  popup's cells aren't solid; cleanup leaves no timer.
- **`itemDrag.test.ts`:** `findDrop` for each of the six checks, a window in front, the ghost ignored; `paintItem` centring and counts.
- **`itemGrid.test.ts`:**
  - Drawing: tiles, gap, centred icon, count, selected, disabled, cursor marks.
  - Click selects, double click activates, right click gives the slot area; empty and disabled slots; controlled `selected`.
  - Drag to another slot and to another grid calls the source's `onMove` once with both refs, and selects nothing.
  - No call: back to the source, into a gap, outside every grid, a disabled slot, a disabled grid, `canDrop` false, Escape, cancel, the
    item replaced mid-drag, the source removed mid-drag (ghost and mark gone).
  - No `onMove`: no ghost. Moving and releasing over a grid with no `'down'` first does nothing.
  - The ghost's layer is in front, follows the pointer and is not solid.
  - Arrows move inside and leave at the edge; Enter and Space; the tooltip on hover and on cursor moves.

## Edge Cases & Notes
- **Two grids with the same `name`** (or none) look alike in `SlotRef`; a host that moves between grids must name them.
- **A game whose pointer is dragged over a grid** causes no hover, tooltip or highlight: input keeps the press with the game.
- **A drag over a scrolling container** does not scroll it. Slots scrolled out of sight can't be drop targets.
- **A dialog that opens mid-drag** cancels it (input sends `'cancel'`).
- **Keyboard-only players can't move items.** A host can offer it through `onContext` or `onActivate`.
- **A tooltip stays up after its button is clicked** until the pointer leaves or a modal opens.
- **`▌` and `▄` are about half a cell** in this font, not exactly; the half step can look a pixel uneven.
- **An icon wider than its slot** is clipped; a count can cover the corner of a large icon.
- **`canDrop` or `format` written inline** repaints on every host render. Harmless.
- **Later options, not built:** dropping outside to discard, splitting a stack, moving by keyboard.
- **Local model:** `barCells.ts` and `slots.ts` are self-contained enough to hand over. The rest is not.

## Testing Notes
Run `npm run dev` and open `?hud`:
1. Hit the HP bar once, then several times quickly: does the trail read well, and are its colour, delay and speed right?
2. Heal during a drain. Change `max`. Turn animations off.
3. Is the dim track colour visible enough, on a panel and over the game?
4. Drag within the inventory, to the hotbar and back. Is the carried icon easy to see, and the target clear?
5. Release on a gap, a disabled slot, the third grid with the wrong item, the window title and the game: nothing happens each time.
6. Drag from the game across the grids: nothing lights up.
7. Hold a movement key and click the hotbar: you keep walking. Press Escape during a drag.
8. Hover slots and the button for tooltips, near each screen edge too.
9. Open the dialog and use its grid by keyboard: arrows, leaving at an edge, Enter.
10. Try dragging by finger, if you have a touch screen.
