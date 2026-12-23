## Feature: Menus and buttons
## Complexity: Complex
## Recommended Model: opus

## Description
Buttons, lists, popup menus with submenus, tabs and dialogs, by mouse and keyboard. Also two helpers the later control plans
reuse: placing a popup next to something without leaving the screen, and "parts", which are nodes a control makes itself.

## Decided
- A button is a filled block, 1 row: `  Save  ` on a raised background, amber when focused.
- Menu, list and dropdown entries are a data array:
  `items={[{ id: 'save', label: 'Save' }, { id: 'more', label: 'More', items: [...] }]}`.
- A dialog darkens what is behind it with a see-through dark sheet over the UI and the game.
- One click outside closes the whole menu chain, and the game doesn't get it. Escape goes back one level.
- No menu bar.
- With a menu or dialog open, outside clicks are blocked; menus close on them, dialogs don't. Arrows go to the nearest control,
  Tab follows reading order. Clicking a HUD button runs it and the game keeps the keys.
- Dark, neutral theme with an amber accent, single-line frames, per-control `style` overrides.

## Affected Files
New, in `src/core/` (each with a `*.test.ts` beside it):
- `ui/popup.ts`: `placePopup`, `anchorRect`
- `ui/parts.ts`: `part`, `keepParts`
- `controls/button.ts`, `list.ts`, `menu.ts`, `tabs.ts`, `dialog.ts`

New: `demo/MenusDemo.tsx`.

Changed (built by earlier plans):
- `src/core/ui/control.ts`: `parts`, `lead`, `behind`; `LAYER_ORDER.popup`
- `src/core/ui/node.ts`, `node.test.ts`: parts in `children`
- `src/core/ui/layout.ts`, `layout.test.ts`: children of a box without content; popups placed last
- `src/core/ui/ui.ts`, `ui.test.ts`: the tree walk, front-to-back order of parts
- `src/core/theme/theme.ts`: `ControlStyles` entries
- `src/core/index.ts`, `src/react/index.ts`, `src/react/controls.ts`
- `demo/App.tsx`, `DOCUMENTATION.md`

## Run Order
Built 10th: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects, 7 react-layer,
8 input, 9 windows-and-text, **10 menus-and-buttons**, 11 hud-pieces, 12 form-inputs, 13 demo-host, one after another.

It uses, from earlier plans (if the built names differ, use the built ones):
- react-layer: `defineControl`, `ControlDef`, `ControlView`, `createNode`, `UiNode`, `NodeImpl`, `LAYER_ORDER`, `layoutTree`,
  `createUi`, `testControl`, `controlComponent`.
- input: `onPointer`, `onKey`, `onWheel`, `onFocus`, `modal`, `isActivateKey`, `c.ui.input` (`focus`, `shortcut`, `modal`,
  `hasKeyboard`), `isWithin` (`input/hit.ts`).
- animation: `fadeLayer`.
- windows-and-text: `ControlDef.placeFloat` and `FloatPlacement`, `RichText`, `wrapText`, `lineCols`, `measureRich`,
  `truncateLine`, `plainText`, `paintLine`, `thumbOf`, `paintScrollbar`, `scrollbarStyle`, `scrollbarGrab`, `scrollbarTarget`,
  `scrollbarDrag`, `maxOffset`, `windowControl`, `WindowProps`, `WindowState`, `WindowStyle`, `isOpen`, `text`.

## Implementation Steps
Nothing in `src/core/` may import React. Each step includes its test file; the cases are under **Tests**. Controls follow the
rules in `plans/react-layer.md` step 4: `paint`, `measure`, `content`, `visible`, `style` and `placeFloat` only read; colours,
frames and glyphs come from `c.style`; handlers are method syntax. A background whose `toColor` alpha is 0 is never passed to
the painter.

### 1. `src/core/ui/control.ts`
On `ControlDef`:
```ts
  parts?(c: ControlView<P, S, St>): readonly UiNode[]   // nodes this control makes itself
  readonly lead?: boolean       // as a part: ordered before the host's children, not after
  readonly behind?: boolean     // as a floating part of a floating control: drawn just behind its owner
```
`LAYER_ORDER` becomes `{ base: 0, window: 100, dialog: 200, popup: 250, tooltip: 300 }`.

`parts` may be called on every layout pass. It must return the same node objects for the same things (use `keepParts`, or keep
a node in state). It may create nodes and `update` them, but must not call `setState`.

### 2. `src/core/ui/node.ts`
- `NodeImpl` keeps `hostChildren` (what `setChildren` sets), `ownParts` and `partOf: NodeImpl | null`.
- `children` is `[...ownParts with def.lead, ...hostChildren, ...ownParts without]`, in a cached array rebuilt when either list
  changes. Everything that walks the tree (layout, focus, `isWithin`) uses it unchanged.
- `setChildren` replaces `hostChildren` only, so React's marker sync never removes a part. Passing it a node with a `partOf`
  throws an `Error`.
- Internal `setParts(parts: readonly UiNode[])`: the same list does nothing. Otherwise removed parts get `parent` and `partOf`
  null, new ones get both set to this node. It does not call `layoutChanged`. A part that already has another parent throws.

### 3. `src/core/ui/parts.ts`
```ts
export interface PartSpec { readonly key: string; readonly def: ControlDef; readonly props: object }
export function part<P extends object, S, St extends object>(
  key: string, def: ControlDef<P, S, St>, props: NodeProps<P, St>): PartSpec
export function keepParts(owner: UiNode, specs: readonly PartSpec[]): UiNode[]
```
A `WeakMap<UiNode, Map<string, { def, node }>>`. For each spec, in order: a kept entry with the same key and the same `def`
gets `node.update(props)`; otherwise `createNode(def, props)`. Entries whose key isn't listed are dropped. Two specs with one
key throw an `Error`. Returns the nodes in spec order.

### 4. `src/core/ui/ui.ts`: the tree walk
Replace steps 3.1 and 3.2 of the pass (`plans/react-layer.md` step 8) with one walk from the root, parents first, hidden nodes
included. For each node, in this order:
1. if it has just joined: set its host, call `mounted`;
2. if it has `pendingPrevious`: clear it, call `changed`;
3. if `def.parts`: `node.setParts(def.parts(node.view))`;
4. walk `node.children`.
After the walk, every node of the last pass that wasn't visited gets its `mounted` cleanup and has its interaction, host and
layer cleared. An error in `parts` is caught like the others and the old parts stay. A `node.update` made by `parts` is part
of this pass, because layout is only marked clean after the walk.

So an owner's `changed` runs before its `parts`, and a part's `changed` runs in the same pass.

### 5. `src/core/ui/ui.ts`: front to back
- `tops` holds the root and floating nodes with `partOf === null`.
- The wanted sequence for one top, recursively: (a) the layers of its floating `behind` parts; (b) its own layer and the
  non-floating layers inside it, sorted by order as before; (c) then, for each floating part without `behind` owned by the top
  or by a non-floating node in it, in tree order, this same sequence. Floating nodes that aren't parts stay tops of their own,
  wherever they are.
- A `behind` part's layer order is its owner's layer order, so it sits directly behind the owner, above everything of a lower
  order and above an earlier dialog of the same order.
- `raise(node)` finds the nearest node, itself included, that is floating and has `partOf === null`. A menu therefore rises
  with its submenus on top, and a dialog with its sheet below.

### 6. `src/core/ui/layout.ts` and `node.ts`
- **Boxes without content.** In `work()`, use
  `box.contentLayout() ?? (box.boxes.length > 0 ? { direction: 'stack' } : null)`. Without this, `fit`, `assign` and `put` all
  stop at a box without `content()`, and its parts are never measured or placed. Such children now lie over the control's
  rectangle, floating ones are placed on the screen, and `c.content` is not null for it. No control needs a dummy `content()`.
- **Popups last.** Add `readonly late?: boolean` to `LayoutBox`; `NodeImpl.late` is `(def.layer ?? -1) >= LAYER_ORDER.popup`.
  `put` pushes a floating child to a second list, `late`, when it is late. The float loop takes the next entry of `floats`
  while there is one, else the next of `late`, until both are used up. So every window and dialog is placed before any popup
  that is anchored in it, and a menu before its submenu.

### 7. `src/core/ui/popup.ts` (pure)
```ts
export type PopupSide = 'below' | 'above' | 'right' | 'left'
export type PopupAlign = 'start' | 'center' | 'end'
export interface PopupOptions { side?: PopupSide; align?: PopupAlign; gap?: number; shift?: number }
export interface PopupPlacement { x: number; y: number; cols: number; rows: number; side: PopupSide }
export const MIN_POPUP_ROWS = 3
export function placePopup(anchor: CellRect, size: Extent, screen: Extent, options?: PopupOptions): PopupPlacement
export type PopupAnchor = UiNode | CellRect | { x: number; y: number } | { readonly current: UiNode | null }
export function anchorRect(anchor: PopupAnchor): CellRect | null
```
`placePopup` (defaults: `side` `'below'`, `align` `'start'`, `gap` 0, `shift` 0):
1. `cols = min(size.cols, screen.cols)`, `rows` likewise.
2. Room: below `screen.rows - anchor.y - anchor.rows - gap`; above `anchor.y - gap`; right `screen.cols - anchor.x -
   anchor.cols - gap`; left `anchor.x - gap`.
3. If the room on `side` is less than `rows` (below, above) or `cols` (right, left), and the opposite side has more room than
   it, use the opposite side.
4. Below or above: `rows = min(rows, max(room, min(rows, MIN_POPUP_ROWS)))`. Widths are never shrunk for right or left.
5. Below: `y = anchor.y + anchor.rows + gap`. Above: `y = anchor.y - gap - rows`. For both, `x` is aligned on the anchor:
   start `anchor.x`, end `anchor.x + anchor.cols - cols`, center `anchor.x + floor((anchor.cols - cols) / 2)`, plus `shift`.
6. Right: `x = anchor.x + anchor.cols + gap`. Left: `x = anchor.x - gap - cols`. For both, `y` is aligned the same way, plus
   `shift`.
7. Clamp `x` to `0 .. screen.cols - cols` and `y` to `0 .. screen.rows - rows`.

The result can be returned from `placeFloat` as it is.

`anchorRect`: with a `current` key, the node's result, or null. A `UiNode`: its `rect`, or null when not `shown`. A rectangle:
itself. A point: `{ x, y, cols: 0, rows: 0 }`, so a popup below it starts at that cell.

### 8. `src/core/controls/button.ts`
```ts
export interface ButtonProps { label: RichText; onClick?(): void; shortcut?: string }
export interface ButtonStyle {
  text: Color; background: Color; hoverBg: Color; pressedBg: Color
  focusText: Color; focusBg: Color; disabledText: Color
}
export const button: ControlDef<ButtonProps, undefined, ButtonStyle>   // name 'button'
```
- Style: `colors.text`, `surfaceRaised`, `hover`, `pressed`, `accentText`, `accent`, `disabled`.
- `measure`: `{ cols: lineCols(first line of the label) + 4, rows: 1 }`.
- `paint`: background, first match: disabled → `background`; focused → `focusBg`; pressed and hovered → `pressedBg`; hovered →
  `hoverBg`; else `background`. Fill the whole rectangle with spaces on it. The first label line, truncated to
  `max(0, c.cols - 2)`, centred on row `floor((c.rows - 1) / 2)` in `disabledText`, `focusText` or `text`. Span colours are
  ignored when focused or disabled.
- `focusable: () => true`. `onPointer`: `'down'` with button 0 returns true; `'click'` calls `onClick`. `onKey`: on
  `isActivateKey`, call `onClick` and return true.
- `shortcut`: `mounted` registers it with `c.ui.input.shortcut(keys, run, { whileModal: true })` when there is an input, and
  returns a cleanup; `changed` registers again if the string differs. The unregister function is kept in a `WeakMap<UiNode, ...>`.
  `run`: return false if the node isn't `shown` or is disabled, or a modal is open and `!isWithin(c.node, modal)`; else call
  `onClick`. An invalid string throws, as `parseShortcut` does.

### 9. `src/core/controls/list.ts`
```ts
export interface ListItem {
  id: string
  label?: RichText
  hint?: string                    // shown at the right, e.g. 'Ctrl+S'; it registers no shortcut
  glyph?: Glyph
  disabled?: boolean
  separator?: boolean              // a line; never selected
  items?: readonly ListItem[]      // a submenu in a Menu; a plain list only shows the ► mark
}
export interface ListProps {
  items: readonly ListItem[]
  value?: string | null            // selected id, held by the host
  defaultValue?: string
  onChange?(id: string): void      // the selection moved
  onActivate?(id: string, item: ListItem): void   // Enter, Space or double-click
  onHover?(id: string): void       // the pointer moved onto a selectable row
  onScroll?(offset: number): void
  hoverSelects?: boolean           // the pointer moves the selection
  activateOnClick?: boolean        // one click activates
  wrap?: boolean                   // Up and Down go round
}
export interface ListState { value: string | null; offset: number | null; hover: number | null; grab: number | null }
export interface ListStyle extends ScrollbarStyle {
  text: Color; hint: Color; disabledText: Color; separator: Color; background: Color
  selectedText: Color; selectedBg: Color; inactiveBg: Color; hoverBg: Color; focusThumb: Color
}
export const list: ControlDef<ListProps, ListState, ListStyle>   // name 'list'
export function listSelected(node: UiNode): ListItem | null
export function listOffset(node: UiNode): number                  // the first row shown
// pure, exported for tests only:
export function stepSelection(items: readonly ListItem[], from: number | null, delta: number): number | null
export function listScroll(total: number, view: number, offset: number | null, selected: number | null): number
```
- *Selectable*: not `separator` and not `disabled`. The selected id is `props.value` unless undefined, else `state.value`.
  Selecting an id that differs: store it when uncontrolled, call `onChange(id)`, and set `offset` so the row is visible.
- `stepSelection`: `from` null: the first selectable row for `delta > 0`, else the last. `delta` of 1 or -1: the next selectable
  row that way, or null. Otherwise clamp `from + delta` to the list and take the nearest selectable row from there, looking
  onwards and then back; null if that is `from` or there is none.
- `listScroll`: `offset` not null: clamp it to `0 .. max(0, total - view)`. Null: start at 0 and move just far enough to show
  `selected`. `listOffset` is `listScroll(items.length, c.rows, state.offset, selectedIndex)`.
- `init`: `value: defaultValue ?? null`, the rest null. `changed`: if `value` or `items` changed and `c.rows > 0`, set `offset`
  so the selected row is visible.
- `measure`: `cols = 1 + (2 if any item has a glyph) + widest label + (widest hint + 2, if any) + (2 if any item has items) +
  1`; `rows = items.length`. Given fewer rows, it scrolls.
- `paint`, row `r` is item `offset + r`. Highlight: selected and focused → `selectedBg` with `selectedText`; selected →
  `inactiveBg`; `state.hover` → `hoverBg`; else `background`. A highlighted row is filled across. Separator: `─` across in
  `separator`. Otherwise column 0 blank, then the glyph, the first label line truncated to what is left, the hint ending before
  the last column (in `hint`, or the row's colour when highlighted), and `►` for `items`. Disabled rows use `disabledText`.
  When `items.length > c.rows`, `paintScrollbar` in the last column, with `thumb` replaced by `focusThumb` when focused.
- `focusable`: any row is selectable. `onFocus`: if nothing is selected, select the first selectable row.
- `onPointer`: `'down'` with button 0 returns true; on the scrollbar column of an overflowing list it also does
  `scrollbarGrab`, else `scrollbarTarget`. `'move'` with a grab: `scrollbarDrag`. `'move'` otherwise: the row under the pointer
  (selectable only) becomes `hover`; with `hoverSelects`, select it, and if `c.ui?.input?.hasKeyboard`, focus this node; then
  `onHover(id)`. `'leave'`: `hover: null`. `'up'`, `'cancel'`: `grab: null`. `'click'`: on a selectable row, select it, then
  `onActivate` if `activateOnClick` or `event.clicks === 2`.
- `onKey`, only without shift, ctrl, alt and meta: `ArrowUp`, `ArrowDown` select `stepSelection(±1)`; at an end, wrap if `wrap`,
  else return false, so focus can move on. `PageUp`, `PageDown` step by `max(1, c.rows - 1)`; `Home`, `End` take the first or
  last; these four return true when anything is selectable. `isActivateKey` with a selectable selection: `onActivate`, true.
- `onWheel`: false if nothing overflows or the offset can't move; else move it by `event.rows`, call `onScroll`, true.
- Every offset change that the user makes (wheel, bar) calls `onScroll`.

### 10. `src/core/controls/menu.ts`
```ts
export interface MenuProps {
  open: boolean
  items: readonly ListItem[]
  anchor?: PopupAnchor             // none: placed by at, x, y, else centred
  side?: PopupSide                 // default 'below'
  align?: PopupAlign               // default 'start'
  onSelect?(id: string, item: ListItem): void   // a leaf at any level
  onClose?(): void                 // close it: set open false
}
export interface MenuStyle { frame: BorderStyle; border: Color; background: Color }
export const menu: ControlDef<MenuProps, MenuState, MenuStyle>   // name 'menu'
```
The root is `menu`. Each submenu is a second, internal definition `submenu` that shares everything below except `modal` and
`visible`, and has props `{ items, parent: UiNode, index, auto, onBack(), onSelect, onClose }` and the same name `'menu'`.
Ids should be unique in the whole tree, as `onSelect` gets the leaf's id.

- `layer: LAYER_ORDER.popup`. `MenuState`: `{ opens: number; openId: string | null; serial: number; auto: boolean }`.
- Style: `frames.window`, `colors.border`, `colors.surface`. Menus appear at once, with no animation.
- `visible`: `props.open`. `changed`, when `open` became true: `setState({ opens: opens + 1, openId: null })`.
- `content`: `{ direction: 'column', align: 'stretch', insets: 1 on all sides }`. `paint`:
  `box(0, 0, cols, rows, { border: frame, fg: border, bg: background, fill: ' ' })`.
- `parts` (with `keepParts`): first `part('list:' + opens, list, { items, hoverSelects: true, activateOnClick: true,
  onHover, onChange, onActivate, onScroll })`. If `openId` names an enabled item with `items`, then
  `part('sub:' + serial, submenu, { items: thatItem.items, parent: c.node, index, auto, onBack, onSelect, onClose })`.
  - `onHover(id)` and `onChange(id)`: if the item has `items`, hover opens it (`auto: false`), a key move doesn't. Any other
    id than `openId` closes the open submenu.
  - `onActivate(id, item)`: with `items`, open it with `auto: true`; if it is already open, focus its list. A leaf:
    `onSelect?.(id, item)`, then `onClose?.()`.
  - `onScroll`: close the submenu. `onBack`: close the submenu and focus this level's list.
- Opening sets `openId`, `serial + 1` and `auto`. The submenu's `layerAdded` focuses its list when `auto` is true (the node is
  shown by then, so `focus` accepts it). A level's list and submenu are found in `node.children` by their `def`, never by
  index, as a host could give a `Menu` children of its own.
- `placeFloat` (root): null without `anchor` or when `anchorRect` is null; else `placePopup(rect, size, screen, { side, align })`.
- `placeFloat` (submenu): `list` is the parent's list part; `placePopup({ x: parent.rect.x, y: list.rect.y + index -
  listOffset(list), cols: parent.rect.cols, rows: 1 }, size, screen, { side: 'right', shift: -1 })`, so its first row lines up
  with its parent's row and it flips left at the screen edge.
- `modal` (root only): null unless `props.open`; else `{ dismissOnOutside: true, onDismiss: () => c.props.onClose?.() }`.
- `onKey` (both), first match:
  - `ArrowRight`: if the selected item of this list has `items` and is enabled, open it with `auto: true` (or focus it). True.
  - `Escape` or `ArrowLeft` with `event.repeat`: true. With a submenu open: close it, focus this list, true. In a submenu:
    `onBack()`, true. At the root: `ArrowLeft` true, `Escape` false (input then dismisses the menu).
  - `ArrowUp`, `ArrowDown`, `Tab`: true, so focus can't wander to another level at the end of a list.
  - Else false.

**Submenus and the modal.** Only the root is a modal. A submenu is a part, so its `parent` chain reaches the root, and
`isWithin(submenuList, root)` is true although it is in another layer. By `plans/input.md` step 8, a press or hover there is
"inside": no `onDismiss('outside')`, hover works across levels, keys bubble from the sub list up to the root, and the list is
in `ui.focusables(root)`. A press outside every level calls only the root's `onDismiss`, which closes the whole chain. No
change to input is needed. The controller cases in **Tests** prove it.

### 11. `src/core/controls/tabs.ts`
```ts
export interface TabsProps { value?: string; defaultValue?: string; onChange?(id: string): void }
export interface TabProps { id: string; label: RichText; gap?: number; padding?: number }
export interface TabsState { value: string | null; hover: number | null }
export interface TabsStyle {
  text: Color; selectedText: Color; selectedBg: Color; focusText: Color; focusBg: Color
  hoverBg: Color; disabledText: Color; line: Color
}
export const tabs: ControlDef<TabsProps, TabsState, TabsStyle>   // name 'tabs'
export const tab: ControlDef<TabProps>                            // name 'tab'
export function selectedTab(node: UiNode): string | null          // node is a tabs node
```
- Children of `tabs` are `tab` nodes. `selectedTab`: `props.value ?? state.value` if a child has that id, else the first enabled
  tab's id, else the first tab's, else null.
- `tab`: `covers: false`; `visible`: its parent isn't a `tabs`, or `selectedTab(parent) === props.id`; `content`:
  `{ direction: 'column', gap, align: 'stretch', insets: padding ?? 0 on all sides }`. A hidden tab keeps its nodes and state.
- `tabs.content`: `{ direction: 'stack', align: 'stretch', insets: { top: 2 } }`. `measure`: `{ cols: sum of (label cols + 2),
  rows: 2 }`. It sizes to the selected tab; give it a width and height to keep it still.
- `paint`: row 0, one header ` Label ` per tab, side by side: selected and focused → `focusBg` with `focusText`; selected →
  `selectedBg` with `selectedText`; hovered → `hoverBg`; disabled → `disabledText`; else `text`. Row 1: `─` across in `line`.
  Headers past the width are cut off.
- Style: `colors.textDim`, `title`, `surfaceRaised`, `accentText`, `accent`, `hover`, `disabled`, `border`.
- `focusable`: any enabled tab. `onPointer`: `'down'` with button 0 on an enabled header (`y === 0`) returns true; `'click'` on
  it selects; `'move'` and `'leave'` keep `hover`. `onKey`: only if `c.focused` and no modifiers: `ArrowLeft`, `ArrowRight`
  select the previous or next enabled tab and return true; at an end return false. Selecting a different id stores it when
  uncontrolled and calls `onChange`.

### 12. `src/core/controls/dialog.ts`
```ts
export interface DialogButton { id: string; label: RichText; disabled?: boolean }
export interface DialogProps extends WindowProps {
  message?: RichText                 // wrapped, above the children
  buttons?: readonly DialogButton[]  // a right-aligned row, below the children
  onSelect?(id: string): void        // a button from `buttons`; the dialog doesn't close itself
  closeOnOutside?: boolean           // default false
  dim?: boolean                      // default true: the dark sheet
}
export interface DialogStyle extends WindowStyle { sheet: Color }
export const dialogControl: ControlDef<DialogProps, WindowState, DialogStyle>   // name 'dialog'
```
- `defineControl({ ...windowControl, name: 'dialog', layer: LAYER_ORDER.dialog, defaults: { minWidth: 24, maxWidth: 50 }, style,
  content, parts, modal })`. `measure`, `paint`, drag, close button, open and close animation and `placeFloat` are the window's.
- `style`: the window's, with `frame: frames.dialog` and `sheet: rgba(0, 0, 0, 0.6)`.
- `content`: `{ direction: 'column', gap: gap ?? 1, align: align ?? 'stretch', insets: top and bottom 1 + p, left and right
  2 + p }` with `p = padding ?? 0`.
- `modal`: null unless `isOpen(c.props)`; else `{ dismissOnOutside: !!closeOnOutside, onDismiss: () => c.props.onClose?.() }`.
  Escape with no `onClose` does nothing and the dialog stays. The first focusable control in reading order gets focus, so put the
  safe button first.
- `parts`, with `keepParts`, each only when wanted:
  - `'sheet'` (`dim !== false`): `dialogSheet`, props `{ open: isOpen(props), color: style.sheet }`.
  - `'message'`: `dialogMessage = { ...text, lead: true }`, props `{ text: message }`.
  - `'buttons'`: internal `buttonRow`, props `{ buttons, onSelect }`: `content` `{ direction: 'row', gap: 2, justify: 'end' }`,
    `covers: false`, and its own `parts`: `part(b.id, button, { label: b.label, disabled: b.disabled, onClick })`.
- **`dialogSheet`** (internal, name `'dialogSheet'`): `layer: LAYER_ORDER.dialog`, `behind: true`,
  `defaults: { width: '100%', height: '100%', passThrough: true }`, not focusable. `paint`: fill its rectangle with spaces on
  `bg: color`. `layerAdded`: `c.layer.set({ opacity: 0 })`, then fade to 1. `changed`, when `open` differs and it has a layer:
  fade to 1 or 0. Fade: `fadeLayer(layer, to, { animator: c.ui.animator, duration: c.theme.animations ? undefined : 0 })`.
  It is its own full-screen layer, so the opening frame and dragging don't move it. Being click-through, it is never the target
  of a press; while the dialog is open the modal blocks everything anyway, and while it closes, clicks reach the game.

### 13. `src/core/theme/theme.ts`, `src/core/index.ts`
`ControlStyles` gains `button?`, `list?`, `menu?`, `tabs?`, `dialog?`, each a `Partial` of its style (type-only imports).
Export from the core index: everything declared in steps 3, 7, 8, 9 (not `stepSelection`, `listScroll`), 10 (not `submenu`), 11
and 12 (not the sheet, message or button row).

### 14. `src/react/controls.ts`, `index.ts`
```ts
export const Button = controlComponent(button, { textProp: 'label', rich: true })
export const List = controlComponent(list)
export const Menu = controlComponent(menu)
export const Tabs = controlComponent(tabs)
export const Tab = controlComponent(tab)
export const Dialog = controlComponent(dialogControl)
```
Export them from the React index. `<Menu anchor={buttonRef}>` takes the ref object given to `<Button ref={buttonRef}>`.

### 15. `demo/MenusDemo.tsx`, `demo/App.tsx`
Shown with `?menus`, over a stand-in game background that logs its clicks and keys:
- buttons (normal, disabled, with a shortcut, with a red `style`), one in each screen corner opening a menu anchored to it;
- a menu with two levels of submenu, a separator, hints, a disabled item and 40 items in one submenu; `useShortcut` opens a
  centred one;
- a window with `Tabs` over a `List` and other content;
- a dialog with a message and two buttons, a second dialog opened from it, a menu opened from inside it, and one with `dim={false}`.

### 16. `DOCUMENTATION.md`
See below.

## Public API / Documentation Changes
- **3 Controls:** `parts`, `lead`, `behind` in the `ControlDef` table; `part`, `keepParts`; `button`, `list`, `menu`, `tabs`,
  `tab`, `dialogControl` with every prop, style key and keyboard behaviour; `ListItem`; `LAYER_ORDER.popup`.
- **3 Popups** (new): `placePopup`, `anchorRect` and their types.
- **3.1 Layout:** children of a control without `content`; popups are placed after other floating controls.
- **4 React layer:** `Button`, `List`, `Menu`, `Tabs`, `Tab`, `Dialog`; anchoring with a ref.
- **4.1 Theme:** the new `controls` entries with defaults.

## Compatibility
Nothing outside the repo uses the library yet. `ControlDef` only gains members. A control without `content` that is given
children now lays them over itself; before, they were ignored.

## Tests
- **`layout.test.ts`:** a box with no content and one floating child, one flow child and one child with `at`: all are measured
  and placed, and a fitting box takes their size; with no children it is unchanged. A late box inside an earlier window is placed
  after a window that comes later in the tree; a late box inside a late box follows it.
- **`node.test.ts`:** parts before and after host children; `setChildren` keeps parts; a part can't be given to `setChildren`;
  removed parts lose their parent.
- **`parts.test.ts`:** same key keeps the node and updates it; a new `def` replaces it; a dropped key; a repeated key throws.
- **`ui.test.ts`:** parts are mounted, cleaned up and `changed` in the owner's pass; `parts` on a control without content is drawn;
  an unchanged tree rests; a `behind` part is directly behind its owner, also with two dialogs; `raise` keeps a part above or
  below; a throwing `parts` leaves the rest drawn.
- **`popup.test.ts`:** each side and alignment; flip when short, no flip when the other side is worse; rows shrunk, never below 3
  when there are 3; `shift`; clamping; every kind of anchor, a hidden node and an empty ref give null.
- **`button.test.ts`:** the picture `  Save  `; each state's background; click, release outside, Enter, Space, repeat, disabled;
  shortcut runs, not while hidden, not under a modal it isn't in, gone after removal.
- **`list.test.ts`:** `stepSelection` over separators, disabled rows and ends; `listScroll`; picture with glyph, hint, `►` and
  scrollbar; keys return false at the ends, `wrap`; click, double-click, `activateOnClick`; `hoverSelects`; wheel; controlled
  `value`; keys don't focus on hover when the game has the keyboard.
- **`menu.test.ts`** (`testControl`, 40 x 12, with the real controller):
  - opens beside an anchor, flips near each edge; a long list shrinks and scrolls;
  - hover opens a submenu and another row switches it; Right and Enter open and focus; Left and Escape close one level, also when
    focus is still on the parent; Escape at the root calls `onClose`;
  - **a press and a click on a submenu cell outside the root's rectangle don't call `onClose` and do select**; the same two
    levels deep; a press outside every level calls `onClose` once and nothing else;
  - Up at the top of a sub list keeps focus there; Tab does nothing; reopening starts at the top level.
- **`tabs.test.ts`:** picture; only the selected tab is shown and the other keeps its state; arrows, end returns false; click;
  disabled tab skipped; controlled; arrows from a child don't switch tabs.
- **`dialog.test.ts`:** message above children and buttons below, right-aligned; `onSelect`; Escape with and without `onClose`;
  outside press with and without `closeOnOutside`; a press on the sheet counts as outside; the sheet's cells aren't solid, its
  layer is just behind the dialog's, stays put when the dialog is dragged, fades in and out with a fake frame source, is at full
  at once with animations off, and is gone after closing; reopening half-way; `dim={false}`; first button gets focus.

## Edge Cases & Notes
- **For HUD pieces and form inputs:** `placePopup`, `anchorRect`, `parts`, `keepParts`, `list`, `ListItem`, `listSelected`,
  `LAYER_ORDER.popup`. A dropdown is a control whose part is a floating `list` in a frame, anchored to itself.
- `node.rect` is where layout put the anchor. A layer moved with `moveLayer` doesn't move its popups; window dragging goes
  through `placeFloat`, so it is fine.
- An anchor that is gone or hidden leaves the menu centred (or at its `at`); it doesn't close it.
- Clicking the button that opened a menu closes it (it is an outside click) and doesn't reopen it.
- Submenus switch on hover with no delay, so moving diagonally across other rows changes them. Add a delay if it annoys.
- No press-drag-release from the opening button onto an item.
- Menus and dialogs block all keys from the game, and a game should pause itself if it wants to.
- Defaults chosen here, easy to change: the sheet is black at 60%; dialogs are 24 to 50 cells wide; menus don't animate.
- **Local model:** step 3, step 7 and `stepSelection` / `listScroll` in step 9 are self-contained enough to hand over. Steps 4-6,
  10 and 12 are not.

## Testing Notes
Run `npm run dev` and open `?menus`:
1. Do the buttons look right at rest, hovered, pressed and focused?
2. Open the corner menus: each stays on screen and submenus flip inwards.
3. Go two submenus deep by mouse, then by keyboard only. Escape steps back one level at a time.
4. With a submenu open, click the game: everything closes and the game logs nothing.
5. Scroll the 40-item submenu with the wheel, the bar and the keys.
6. Open the dialog: is the sheet dark enough? Drag the dialog: the sheet stays. Open the second dialog and the menu inside one.
7. Switch tabs by mouse and arrows.
8. Click a button while walking with the keys: it runs and you keep walking.
