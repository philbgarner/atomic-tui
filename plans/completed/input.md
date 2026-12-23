## Feature: Input and focus
## Complexity: Complex
## Recommended Model: opus

## Description
Mouse, touch, wheel and keyboard for the control tree, with a clear rule for whether an event belongs to the UI or to
whatever is under it. Clicks, hover, drags and keys the UI doesn't own reach the game as ordinary browser events.

## Decided
- Where the grid is transparent, clicks, hover and wheel reach the game underneath. A see-through cell inside a window still
  belongs to the window unless it says otherwise.
- The UI takes the keyboard only when asked: a menu or dialog opens, a text field is clicked, or the host calls `focus`. Clicking
  a HUD button runs it and the game keeps the keys. Tab moves between controls only once the UI has the keyboard.
- With a menu or dialog open, a click outside is blocked and the game never sees it. Each window can choose to close on it
  (menus yes, dialogs no).
- Arrow keys move to the nearest control in that direction, with no wrapping. Tab and Shift+Tab follow reading order. A slider
  or list can use the arrows itself.

Technical decisions:
- The `UiNode` tree is the only registry of controls. Input adds handlers to `ControlDef` and nothing registers rectangles.
- The canvas's `pointer-events` is switched while the program runs (step 9). Capture listeners alone can't end the game's hover.
- A modal is **declared** by its definition (`modal(c)`), not opened and closed by calls, so unmounting one can't leave the keyboard
  blocked.
- Once the UI has the keyboard without a modal, clicking outside the UI or an unused Escape gives it back. Keys a focused control
  doesn't use go on to the game; a modal blocks them all.
- Out of scope: gamepads (a host can call `moveFocus`), long-press, pinch, and the hidden DOM field for typing (form inputs plan).

## Affected Files
New in `src/core/input/`, each with a `*.test.ts` beside it except `events.ts`:
- `events.ts`: event types, `isActivateKey` (tested through `controller.test.ts`)
- `router.ts`: which side owns each pointer event
- `heldKeys.ts`: which side owns each held key
- `wheelSteps.ts`: wheel distance to whole cells
- `shortcuts.ts`: parsing and matching
- `hit.ts`: grid cell to layer and node
- `focusOrder.ts`: reading order and nearest-in-a-direction
- `controller.ts`: hover, press, focus, modals and key dispatch, with no DOM
- `input.ts`: DOM listeners, `createInput`

Changed:
- `src/core/ui/control.ts`: handler fields on `ControlDef`
- `src/core/ui/ui.ts`: `Ui.input`
- `src/core/ui/tui.ts`, `tui.test.ts`: `Tui.input`
- `src/core/ui/testControl.ts`: simulated input
- `src/core/index.ts`, `src/react/index.ts`: exports
- `src/react/hooks.ts`, new `src/react/hooks.test.tsx`: `useInput`, `useShortcut`
- `demo/controls/toggle.ts`, `toggle.test.ts`: handlers
- `demo/InputDemo.tsx` (new), `demo/App.tsx`
- `DOCUMENTATION.md`: 2.5, 3, 4

## Run Order
Built 8th: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects, 7 react-layer,
**8 input**. The control plans come after it. It relies on these names; if the built ones differ, use the built ones:
- `plans/react-layer.md`: `UiNode`, `ControlDef`, `ControlView`, `setInteraction` (`ui/node.ts`), `Ui.nodeAt`, `Ui.focusables`,
  `Ui.afterUpdate`, `Ui.root`, `createTui`, `testControl`, `useTui`.
- `plans/text-buffer.md`: `LayerStack.layers` and `.subscribe`, `TextBuffer.isSolid`.
- `plans/shader-renderer.md`: `Renderer.canvas`, `.grid`, `.clientToCell`, `.cellToClient`; `frames`, `FrameScheduler`.

## Implementation Steps
Nothing in `src/core/` may import React. Steps 1-8 use no DOM. Each step includes its test file; the cases are under **Tests**.

### 1. `src/core/input/events.ts` and `src/core/ui/control.ts`

```ts
export interface Modifiers { readonly shift: boolean; readonly ctrl: boolean; readonly alt: boolean; readonly meta: boolean }
export type PointerKind = 'mouse' | 'pen' | 'touch'
export interface UiPointerEvent extends Modifiers {
  readonly type: 'enter' | 'leave' | 'move' | 'down' | 'up' | 'click' | 'cancel'
  readonly x: number; readonly y: number      // cell inside the control handling it; can be outside it in a drag
  readonly col: number; readonly row: number  // cell on the grid; can be outside the grid in a drag
  readonly button: number                     // 0 left, 1 middle, 2 right; -1 for enter, leave and a move with no press
  readonly clicks: number                     // 2 on the second quick click; 0 except for down, up and click
  readonly kind: PointerKind
  readonly target: UiNode                     // the deepest control under the pointer when the event started
}
export interface UiWheelEvent extends Modifiers {
  readonly x: number; readonly y: number; readonly col: number; readonly row: number
  readonly cols: number; readonly rows: number   // whole cells to scroll; positive is right and down
  readonly target: UiNode
}
export interface UiKeyEvent extends Modifiers { readonly key: string; readonly code: string; readonly repeat: boolean }
export interface ModalOptions {
  dismissOnOutside?: boolean                          // default false
  dismissOnEscape?: boolean                           // default true
  onDismiss?(reason: 'outside' | 'escape'): void      // should close it; nothing closes by itself
  initialFocus?: UiNode | null                        // default: the first focusable control in it
}
export function isActivateKey(event: UiKeyEvent): boolean
```
- `isActivateKey`: true when `key` is `'Enter'` or `' '`, `repeat` is false, and ctrl, alt and meta are false.

Add to `ControlDef`, with method syntax:
```ts
  onPointer?(c: ControlView<P, S, St>, event: UiPointerEvent): boolean | void
  onWheel?(c: ControlView<P, S, St>, event: UiWheelEvent): boolean | void
  onKey?(c: ControlView<P, S, St>, event: UiKeyEvent): boolean | void
  onFocus?(c: ControlView<P, S, St>): void
  onBlur?(c: ControlView<P, S, St>): void
  onReveal?(c: ControlView<P, S, St>, area: CellRect): void   // a control inside got focus; area is in this control's own cells
  modal?(c: ControlView<P, S, St>): ModalOptions | null       // not null: it has taken over the screen
  readonly focusOnPress?: boolean                             // a press focuses it even when the game has the keyboard
```
`onReveal` is for scrolling controls: scroll so that `area` is visible. `focusOnPress` is for text fields.

### 2. `src/core/input/router.ts`
Decides who owns pointer and mouse events. It only sees sides, never coordinates.

```ts
export type Side = 'ui' | 'outside'
export interface RouterPointer { id: number; kind: PointerKind; over: Side }   // over: who is under it right now
export interface Router {
  readonly canvas: 'auto' | 'none'            // what the canvas's pointer-events must be now; starts 'none'
  readonly pressed: Side | null               // the side of the oldest press still held
  move(p: RouterPointer): Side
  down(p: RouterPointer): Side
  release(p: RouterPointer): Side             // pointerup and pointercancel
  mouseMove(): Side
  follow(): Side                              // mousedown, mouseup, click, auxclick, dblclick, touchstart
  contextMenu(button: number, ctrl: boolean, keyboard: Side): Side
  wheel(over: Side): Side
  rest(over: Side): void                      // the pointer is still, but what is under it may have changed
  reset(): void                               // forget all presses; canvas 'none'
}
export function createRouter(): Router
```
State: `presses: Map<number, Side>` in the order pressed, `last: Side = 'outside'`, `hover: Side = 'outside'`.
- `move`: with a press for this id, return its side and change nothing. Otherwise `hover = over`; if `kind` isn't `'touch'` and no
  press is `'outside'`, set `canvas` to `'auto'` for `'ui'` and `'none'` for `'outside'`. Return `over`.
- `down`: store the press; `last = hover = over`. `'outside'`: canvas `'none'`. `'ui'`: canvas `'auto'`, except for touch, which leaves
  it alone. Return `over`.
- `release`: side is the stored press, or `over` if there is none. Delete the press, `last = side`, `hover = over`. Canvas: `'none'` for
  touch; otherwise `'none'` if an outside press remains, else by `over` as in `move`. Return the side.
- `mouseMove`: `pressed ?? hover`. `follow`: `pressed ?? last`. `wheel`: `pressed ?? over`.
- `contextMenu`: `pressed` if there is one; else `last` if `button === 2 || ctrl`; else `keyboard` (the menu key).
- `rest`: does nothing while anything is pressed. Otherwise as `move` for a mouse.

### 3. `src/core/input/heldKeys.ts`
```ts
export interface HeldKeys<T> {
  down(code: string, repeat: boolean, uiHasKeyboard: boolean): 'dispatch' | 'swallow' | 'pass'
  decided(code: string, side: Side, info: T, muted: boolean): void   // after a 'dispatch'
  up(code: string): 'swallow' | 'pass'
  take(): T[]                                                        // the UI has just got the keyboard
  clear(): void
}
export function createHeldKeys<T>(): HeldKeys<T>
```
State: `Map<string, { side: Side; muted: boolean; info: T }>`.
- `down`: not a repeat: delete the entry, `'dispatch'`. A repeat with no entry: `'dispatch'`. A repeat with an entry: muted, `'swallow'`;
  side `'outside'`, `'pass'`; side `'ui'`, `'dispatch'` if `uiHasKeyboard`, else `'swallow'`.
- `decided`: store the entry.
- `up`: no entry, `'pass'`. Otherwise delete it; `'swallow'` if muted or side `'ui'`, else `'pass'`.
- `take`: mark every entry muted, and return the `info` of those that were `'outside'` and not muted before.

So a key held when a menu opens stops walking the player and doesn't move the menu, and a key held when the menu closes doesn't
start walking.

### 4. `src/core/input/wheelSteps.ts`
```ts
export interface WheelSteps { add(cols: number, rows: number, time: number): { cols: number; rows: number }; reset(): void }
export function createWheelSteps(): WheelSteps
```
- Keep a fraction per axis. `add`: if more than 300 ms since the last call, zero both. If a value's sign is opposite to its
  fraction's, zero that fraction. Add, return `Math.trunc` of each (never `-0`), keep the rest.

### 5. `src/core/input/shortcuts.ts`
```ts
export interface Shortcut { key: string | null; code: string | null; shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }
export function parseShortcut(text: string): Shortcut
export function matchesShortcut(shortcut: Shortcut, event: UiKeyEvent): boolean
```
- Text like `'Escape'`, `'i'`, `'Ctrl+S'`, `'Shift+Tab'`, `'code:KeyW'`. Split on `+` and trim; a trailing `+` means the plus key itself (`'Ctrl++'`,
  `'+'`). All parts but the last must be `Shift`, `Ctrl`, `Alt` or `Meta`, in any case and order. `Space` means `' '`.
- `code:` before the last part matches `event.code` (a place on the keyboard) instead of `event.key`.
- An empty key or unknown modifier throws `new Error('Invalid shortcut: "<text>"')`.
- Matching: ctrl, alt and meta must be equal. Keys compare in lower case. Shift must be equal, **except** for a one-character key
  that isn't a letter and has no `Shift` in the shortcut, where it is ignored: `'?'` needs Shift on many keyboards.

### 6. `src/core/input/hit.ts`
```ts
export interface UiHit { layer: Layer; node: UiNode | null }
export function hitUi(layers: LayerStack, ui: Pick<Ui, 'nodeAt'>, col: number, row: number): UiHit | null
export function nodeOrigin(node: UiNode): { x: number; y: number }
export function nodeArea(node: UiNode): CellRect           // nodeOrigin with rect.cols and rect.rows
export function isWithin(node: UiNode | null, ancestor: UiNode): boolean   // itself counts
```
- `hitUi`: from the last of `layers.layers` to the first, skip those not `visible` or with opacity 0. `x = col - layer.x`, `y` the same.
  `node = ui.nodeAt(layer, x, y)`; if not null return it. If `layer.buffer.isSolid(x, y)`, return `{ layer, node: null }`: a host's own layer, or
  the temporary frame of an opening window. Otherwise go on. Null at the end.
- `nodeOrigin`: where it is on the grid now, also while an animation has its layer elsewhere. With `node.layer` null: `rect.x`, `rect.y`.
  Otherwise go up while the parent's `layer` is the same object; the last one is the owner. Return
  `layer.x + node.rect.x - owner.rect.x`, and `y` the same.

### 7. `src/core/input/focusOrder.ts`
```ts
export type Direction = 'up' | 'down' | 'left' | 'right'
export function readingOrder(ui: Pick<Ui, 'focusables'>, within: UiNode): UiNode[]
export function nearest(from: CellRect, candidates: readonly CellRect[], direction: Direction): number   // index, or -1
```
- `readingOrder`: `wanted = new Set(ui.focusables(within))`. Walk from `within`: add the node if wanted, then its children in this order.
  Children in the flow keep tree order, which a row or column already lays out in reading order; they form one group, placed at its
  first shown child. A child with `at`, `x` or `y` in its props, or with `def.layer` set, is a group of its own. Sort the groups by
  `rect.y`, then `rect.x`, then tree order.
- `nearest`: work in font pixels, columns times 9 and rows times 16 (`CELL_WIDTH`, `CELL_HEIGHT`). A candidate counts only if its near
  edge is at or past `from`'s far edge in that direction. `gap` is the distance between those edges. `cross` is 0 if the two overlap on
  the other axis, else the distance between them there.
  1. If any candidate overlaps on the other axis, consider only those. Lowest `gap` wins.
  2. Otherwise lowest `gap + 2 * cross` wins.
  3. Ties: the smaller distance between centres on the other axis, then the lower index.

### 8. `src/core/input/controller.ts`
Everything after the DOM: it takes plain events and calls handlers.

```ts
/** What controls and hosts can use. */
export interface UiInput {
  readonly hovered: UiNode | null
  readonly focused: UiNode | null
  readonly modal: UiNode | null
  readonly hasKeyboard: boolean                       // something is focused or a modal is open
  focus(node: UiNode | null): boolean
  moveFocus(to: Direction | 'next' | 'previous'): boolean
  shortcut(keys: string, run: (event: UiKeyEvent) => boolean | void, options?: { whileModal?: boolean }): () => void
  subscribe(listener: () => void): () => void         // one of the four readonly values changed
}
export interface PointerInput extends Modifiers {
  type: 'move' | 'down' | 'up' | 'cancel'
  id: number; kind: PointerKind; button: number; col: number; row: number; time: number
}
export interface Controller extends UiInput {
  over(col: number, row: number): Side                // 'ui' if a modal is open or hitUi finds something
  pointer(event: PointerInput): void
  outsidePress(): void
  pointerGone(): void                                 // left the page: end hover
  rehit(): void                                       // hit test the last position again
  wheel(event: Modifiers & { col: number; row: number; cols: number; rows: number }): void
  key(event: UiKeyEvent): 'used' | 'blocked' | 'pass'
  sync(): void                                        // after each UI pass
  destroy(): void
}
export function createController(options: { ui: Ui; layers: LayerStack; onKeyboardTaken?: () => void }): Controller
```

`createController` sets `ui.input = controller`; `destroy` sets it back to null, clears all interaction and drops listeners. In `ui.ts` add
`input: UiInput | null` to `Ui` (starts null; documented as set by the library). A control reaches it as `c.ui?.input`.

**Bubbling.** The *chain* of a node is itself and its parents. Handlers are called as `node.def.onX?.(node.view, event)`, with `x` and `y` made
relative to each node through `nodeOrigin`. Disabled nodes are skipped. A return value of `true` stops it. With a modal open, the
chain stops after the modal node, and a hit outside it counts as no node.

**Hover**
- Every enabled node in the chain of the hit node is hovered. `hovered` is the deepest. When the chain changes: `setInteraction` and
  `onPointer` `'leave'` for nodes that left, deepest first, then `'enter'` for new ones, outermost first. These two never bubble.
- During a press, only nodes within the pressed control can be hovered, so a button can show whether letting go would count.
- Touch never hovers.
- `'move'` bubbles from the hit node, only when the cell changed.

**Press.** One at a time: while one is held, other pointer ids are ignored.
- `'down'`:
  1. Hit test. With a modal open and the hit outside it: call `onDismiss('outside')` if `dismissOnOutside`, and stop. "Inside" is a node
     within the modal **or** a cell in `nodeArea(modal)`, so clicking a menu's frame while it opens doesn't close it.
  2. If the hit node is null or disabled, stop.
  3. Take the nearest focusable node in the chain. If `hasKeyboard` or its `def.focusOnPress`, focus it.
  4. Bubble `'down'`. The node that returns true holds the press and gets `pressed`. If none does, the press does nothing.
- `'move'`: only to the holder, when the cell changed, inside it or not.
- `'up'`: clear `pressed`, send `'up'` to the holder, then `'click'` if the hit node is within the holder. Then hover again.
- `'cancel'`: clear `pressed`, send `'cancel'`. Also sent when the holder is no longer shown, becomes disabled, or a modal opens that it isn't in.
- `clicks`: 1, or one more than last time when the holder, button and cell are the same and it is at most 400 ms later.

**Focus**
- `focus(node)`: false, changing nothing, unless the node is in `ui.focusables(modal ?? ui.root)`. The focused one again: true. Otherwise: clear the old
  one and call its `onBlur`; set the new one, call its `onFocus`; then `onReveal` on each parent, nearest first, with the node's area made
  relative to that parent.
- `focus(null)`: with a modal open, false. Otherwise the game gets the keyboard back; true.
- `moveFocus`: true if the focus moved. It also works while the game has the keyboard, so a host can enter the UI with it. The candidates are
  `readingOrder(ui, modal ?? ui.root)`; with none, false. With nothing focused take the first (`'previous'`: the last). `'next'` and `'previous'` wrap round;
  directions use `nearest` over `nodeArea` and don't.
- `outsidePress`: `focus(null)`.
- When `hasKeyboard` goes from false to true, call `onKeyboardTaken`.

**Modals.** `sync` collects the shown nodes with a layer whose `def.modal?.(view)` isn't null, and orders them by their layer's place in
`layers.layers`, then tree order. The last is `modal`. Keep a list of `{ node, restore }`:
- New one: `restore` is what was focused. Then focus `initialFocus` if that works, else the first in reading order, else clear focus.
- One that went away: if another is above it, that one takes over its `restore`. If it was the top one, focus its `restore`; if that fails,
  the first in the modal below; if there is none, `focus(null)`.
- Read the options again (`def.modal`) each time they are needed, so they are never out of date.

`sync` then also: checks the press (above); if the focused node isn't in the focusables any more, focuses the first in the modal, or nothing
without one; if the focused node is outside the top modal, does the same.

**`key(event)`**, in this order:
1. Bubble `onKey` from the focused node, or from the modal if nothing is focused. True: `'used'`.
2. If `hasKeyboard`, and ctrl, alt and meta are false:
   - `Tab`: `moveFocus('next')`, with shift `'previous'`. Always `'used'`.
   - Arrows without shift: `moveFocus`. Always `'used'`, so the player doesn't start walking at the edge of a form.
   - `Escape`, not a repeat: with a modal, unless `dismissOnEscape` is false, `onDismiss('escape')`; without one, `focus(null)`. `'used'`.
3. Shortcuts, newest first, unless it is a repeat; with a modal only those with `whileModal`. The first that matches and doesn't return
   `false`: `'used'`.
4. `'blocked'` with a modal, else `'pass'`.

An error in a handler must not leave state half changed: update first, then call. Notify `subscribe` listeners once at the end of each public call that
changed something.

### 9. `src/core/input/input.ts`
```ts
export interface InputOptions {
  renderer: Pick<Renderer, 'canvas' | 'grid' | 'clientToCell' | 'cellToClient'>
  layers: LayerStack
  ui: Ui
  scheduler?: FrameScheduler      // default frames
}
export interface Input extends UiInput {
  ownerAt(clientX: number, clientY: number): Side
  owns(event: Event): boolean
  destroy(): void
}
export function createInput(options: InputOptions): Input
export function attachInput(options: InputOptions, isTrusted: (event: Event) => boolean): Input   // internal: tests' events are never trusted
```
`createInput` calls `attachInput` with `(e) => e.isTrusted`.

These rules were run in Chromium 151 and Firefox 159 while planning (touch in Chromium only). Keep them as they are.

**Listeners.** All on `window`, `{ capture: true, passive: false }` (browsers make window wheel and touch listeners passive otherwise).
**Every one starts with: not trusted, return.** A game may dispatch its own synthetic `click` or `contextmenu` on its canvas to pick what is
under a point. Capture listeners see those even when they don't bubble, and they must never be swallowed.

*Taking* an event is `stopImmediatePropagation()`. *Prevent* is `preventDefault()` if cancelable.

| Event | What to do |
|---|---|
| `pointermove` | side = `router.move`. Take if `'ui'`. `controller.pointer` if `'ui'`, else hover ends. |
| `pointerdown` | side = `router.down`. `'ui'`: `canvas.setPointerCapture(id)` in a `try`, take, `controller.pointer`. `'outside'`: `controller.outsidePress()`. |
| `pointerup`, `pointercancel` | `over` first, then side = `router.release`. Take if `'ui'`, `controller.pointer`. |
| `mousemove` | Take if `router.mouseMove()` is `'ui'`. |
| `mousedown` | Take **and prevent** if `follow()` is `'ui'`: no text selection, and DOM focus stays put. |
| `mouseup`, `click`, `auxclick`, `dblclick` | Take if `follow()` is `'ui'`. |
| `contextmenu` | Take and prevent if `router.contextMenu(button, ctrlKey, hasKeyboard ? 'ui' : 'outside')` is `'ui'`. |
| `touchstart` | Take and prevent if `follow()` is `'ui'`: it stops the page panning, which would cancel the drag, and the browser's own click. |
| `wheel` | side = `router.wheel(over)`. `'ui'` with ctrl: take only, so the browser still zooms. `'ui'`: take, prevent, `controller.wheel` if a step came out. |
| `pointerout` | `relatedTarget` null, not touch, nothing pressed: forget the position, `controller.pointerGone()`, `router.rest('outside')`. |
| `keydown`, `keyup` | See **Keys**. |
| `blur` (only if `event.target === window`) | Cancel the press, `router.reset()`, `held.clear()`. |

Never touch `pointerover`, `pointerenter`, `pointerleave` and their mouse versions: the game needs them.

After every row that changes `router.canvas`, write it to `canvas.style.pointerEvents`. The browser uses it from the next pointer event on, and
then sends the game its leave and enter events and shows the canvas's cursor by itself.

**`over(clientX, clientY, target)`:**
1. Outside the canvas's `getBoundingClientRect()`: `'outside'`.
2. No modal: cell = `renderer.clientToCell`; null (the leftover strip) or `controller.over(cell)` `'outside'`: `'outside'`. With a modal, go on: the
   whole canvas is the UI's, strip included.
3. **Covered?** If `target` is the canvas, `'ui'`. Otherwise set the canvas to `'auto'`, ask `root.elementFromPoint(clientX, clientY)`
   (`root` is `canvas.getRootNode()`), and put the old value back. `'ui'` if the answer is the canvas, else `'outside'`: the host's own HTML is on top.

**Cells for the controller.** `clientToCell` is null outside the grid, and drags go there. Take `r = renderer.cellToClient(0, 0)` and use
`Math.floor((clientX - r.x) / r.width)`, and the same for rows. If `r.width` is 0, ignore the event.

**Wheel to cells:** `deltaMode` 0: `deltaX / r.width`, `deltaY / r.height`. 1: as they are. 2: times `grid.cols`, `grid.rows`. Then `wheelSteps.add`.

**The leave that never comes.** If the pointer stops right after crossing onto the UI, or a window opens under a still pointer, the browser sends the
game no leave event. So when the canvas goes from `'none'` to `'auto'` with no press:
- Remember `left`: the target of the last non-touch `pointermove` or `pointerdown` that wasn't the canvas. A trusted `pointerover` on the canvas clears it.
- Two frames later (request `"update"` twice), if it is still set, still connected and the canvas is still `'auto'`, dispatch on it `pointerout` then `mouseout`
  (`bubbles: true`), and on it and each parent that doesn't contain the canvas `pointerleave` then `mouseleave` (no bubbling). All with
  `relatedTarget: canvas`, as `PointerEvent` and `MouseEvent`. Then clear it.
- The browser's own leave may still follow at the next move. A second leave is harmless.

**Things that change under a still pointer.** `ui.afterUpdate`: `controller.sync()`, then request `rehit`. `layers.subscribe`: request `rehit`. `rehit` is an
`"update"` task: unless there is no last position, it was touch, or something is pressed, work out `over` at the last client position,
`router.rest(over)`, write the canvas state, then `controller.rehit()` or end hover. It must not request itself, or an idle page would never rest.

**Keys**
- `target = event.composedPath()[0]`. Pass everything (do nothing) when `event.isComposing`, or when the target is an editable element
  (`isContentEditable`, `INPUT`, `TEXTAREA`, `SELECT`) that has no `data-atomic-tui-field` attribute: the host's own fields work even over an open menu. The
  attribute is reserved for the form inputs plan.
- `keydown`: `held.down(code, repeat, hasKeyboard)`. `'pass'`: nothing. `'swallow'`: take and prevent. `'dispatch'`: `result = controller.key(...)`, then
  `held.decided(code, result === 'pass' ? 'outside' : 'ui', { key, code, location, target }, taken)`, where `taken` is whether the keyboard was taken during this call.
  `'used'`: take and prevent. `'blocked'`: take only, so F5 and Ctrl+R still work. `'pass'`: nothing.
- `keyup`: take if `held.up(code)` is `'swallow'`.
- `onKeyboardTaken`: for each of `held.take()`, dispatch `new KeyboardEvent('keyup', { key, code, location, bubbles: true, cancelable: true })` on its target if still connected,
  else on `document`. This lets go of a movement key for the game. Then, if `document.activeElement` isn't the body and has no
  `data-atomic-tui-field`, blur it, so Enter can't press an HTML button behind the menu.

**The rest**
- `ownerAt`: `over` with target null. `owns(event)`: from a `WeakMap` if this event was handled; otherwise pointer and mouse events give
  `router.pressed ?? ownerAt(...)`, key events `hasKeyboard`, anything else false. It is for a host listener that runs before the library's.
- `destroy` (safe twice): remove listeners and subscriptions, cancel tasks, destroy the controller, set `pointer-events` back to `none`.

### 10. `src/core/ui/tui.ts`
Add `readonly input: Input` to `Tui`. Create it right after `createUi`, with the same scheduler. `destroy` destroys it first. The error handling of
step 4 there covers it.

### 11. `src/core/ui/testControl.ts`
Add a controller and, on `TestControl`:
```ts
readonly input: Controller
pointer(type: 'move' | 'down' | 'up' | 'cancel', x: number, y: number, more?: Partial<PointerInput>): void  // cells inside the node
click(x: number, y: number, button?: number): void                       // move, down, up
wheel(x: number, y: number, rows: number, cols?: number): void
key(key: string, more?: Partial<UiKeyEvent>): 'used' | 'blocked' | 'pass'
```
Defaults: id 1, `'mouse'`, button 0, no modifiers, `code` equal to `key`. Time goes up by 1000 per `click`, so clicks don't count as double by accident. The
fake UI's `afterUpdate` calls `input.sync()`. No DOM is used.

### 12. `src/react/hooks.ts`
```ts
export function useInput(): Input          // useTui().input
export function useShortcut(keys: string, run: (event: UiKeyEvent) => boolean | void, options?: { whileModal?: boolean; enabled?: boolean }): void
```
- `useShortcut`: keep the newest `run` in a ref written in a layout effect. Register in an effect on `[input, keys, whileModal, enabled]`; its cleanup
  unregisters. `enabled` defaults to true.

### 13. `demo/controls/toggle.ts`
Replace the comment with:
```ts
  onPointer(c, event) {
    if (event.type === 'down') return event.button === 0
    if (event.type === 'click') flipToggle(c)
  },
  onKey(c, event) {
    if (!isActivateKey(event)) return false
    flipToggle(c)
    return true
  },
```

### 14. Exports
- `src/core/index.ts`: `createInput`, `isActivateKey` and the types `Input`, `UiInput`, `InputOptions`, `Side`, `Direction`, `UiPointerEvent`, `UiWheelEvent`,
  `UiKeyEvent`, `Modifiers`, `PointerKind`, `ModalOptions`. Everything else is internal.
- `src/react/index.ts`: `useInput`, `useShortcut`.

### 15. `demo/InputDemo.tsx`, `demo/App.tsx`
Shown with `?input`. Under the `TuiRoot`, a full-size `<div>` stands in for a game: it changes colour and shows a crosshair while hovered, moves a marker with
WASD and the arrows through a plain `keydown` / `keyup` listener on `document` (moving while a key is held), and lists its last 12 events as text. Over it:
- three toggles in a corner (a HUD), and a plain HTML button on top of the canvas;
- a floating panel with a see-through gap, a 3 x 3 block of toggles and a drag handle that moves the panel through its `x` and `y`;
- a small demo-only modal menu (closes on an outside click) and dialog (doesn't), using `modal`. `useShortcut('m')` opens the menu, a timer button
  opens the dialog after 2 seconds;
- a line showing `hovered`, `focused`, `hasKeyboard` and the wheel steps.

### 16. `DOCUMENTATION.md`
See below.

## Public API / Documentation Changes
All new.
- **2.5 Input and pass-through:** who owns an event, with the table's results in plain words: transparent cells, gaps, the strip, host HTML on top, drags,
  modals. `createInput`, every `Input` member. How the keyboard is taken and given back, held keys, shortcuts. What a game must do: **nothing**, if it listens on its own element,
  or on `document` or `window` without capture; its canvas must be under the grid and not in an iframe. A game whose keys the host sends itself works too: use
  one `document` listener, which only gets what the UI didn't use. For a listener that runs earlier, `owns(event)`. Note the possible extra leave event and synthetic `keyup`.
- **3 Controls:** the new `ControlDef` fields, event types, bubbling, press and click, focus, `modal` with an example, `isActivateKey`, `c.ui.input`, and the toggle example updated.
- **4 React layer:** `useInput`, `useShortcut`, focusing with a `ref`.

## Compatibility
`ControlDef`, `Ui` and `Tui` gain members and nothing changes meaning, so existing controls keep working.

## Tests
- **`router.test.ts`:**
  - Hover from outside to UI and back gives canvas `none`, `auto`, `none`.
  - A press outside dragged over the UI: every move, the release, `mouseMove` and `follow` are `'outside'`, canvas `none` until the release and then `auto`.
  - A press on the UI dragged outside: all `'ui'`, canvas `auto` until the release, then `none`. `follow` after it is still `'ui'`.
  - The UI goes away during its own press: `follow` stays `'ui'`; the next press there is `'outside'`.
  - Touch: a UI tap leaves canvas `none`; after a mouse hover left it `auto`, a touch release gives `none`.
  - Two pointers on different sides. A release with no press uses `over`. `rest` during a press does nothing. The four `contextMenu` cases. `reset`.
- **`heldKeys.test.ts`:** a game key held through `take` is returned once, then its repeats and keyup are swallowed. A UI key held after the keyboard went back is swallowed until
  released. A new press after a lost keyup starts again. An unknown keyup passes.
- **`wheelSteps.test.ts`:** 0.4 three times gives 0, 0, 1; a change of direction and a 300 ms pause drop the fraction; both axes; no `-0`.
- **`shortcuts.test.ts`:** each form, `'Ctrl++'`, `code:`, upper and lower case, `'?'` with shift, `'Shift+a'` against `'a'`, errors.
- **`hit.test.ts`:** front layer wins; hidden and opacity 0 skipped; a solid cell without a node gives node null; a gap in a covering node belongs to it; `nodeOrigin` with a moved layer and a
  nested one.
- **`focusOrder.test.ts`:** two columns side by side go down one, then the other; an anchored child sorts by position; a 3 x 3 grid in all directions; the edge gives -1; an aligned far one beats
  a closer diagonal one; no aligned one uses the diagonal; ties.
- **`controller.test.ts`** (a real `createUi` with a fake renderer):
  - Enter and leave order, a disabled child, `'move'` only on a new cell, hover limited during a press.
  - Down, up, click; released outside gives no click; a parent takes what a child refuses; cancel on removal, disabling and a new modal; double click; a second pointer ignored.
  - A press with the keyboard outside doesn't focus; with `focusOnPress` it does; with the keyboard it does.
  - `focus` refusals, `onReveal` area, Tab wrapping, arrows not wrapping, removal of the focused node with and without a modal.
  - Modals: focus moves in and is restored; two stacked, closed in both orders; outside press with and without `dismissOnOutside`; a press in its area while its layer is hidden; Escape;
    unmounting gives the keyboard back.
  - Key order: control, navigation, shortcut, blocked or passed. Shortcuts under a modal and on repeat. `subscribe` once per change.
- **`input.test.ts`** (happy-dom, `attachInput(options, () => true)`, `elementFromPoint` stubbed):
  - A listener on a fake game element gets what is outside and nothing from the UI, for each event in the table.
  - `createInput` ignores untrusted events: a synthetic `click` on the game under a window arrives.
  - A covering element makes it `'outside'`, and the canvas's `pointer-events` is put back. A modal owns the strip.
  - The late leave events: sent after two frames, not sent if `pointerover` came, and only to elements that don't contain the canvas.
  - A held game key gets one synthetic `keyup` when a modal opens. Keys in a host's text field pass. Blocked keys aren't prevented; used ones are. Ctrl+wheel isn't prevented.
  - No task is left when nothing changes. `destroy` twice.
- **`tui.test.ts`:** `input` exists and is destroyed first. **`hooks.test.tsx`:** the newest `run` is called without registering again; `enabled`; cleanup.
- **`toggle.test.ts`:** click, right click, release outside, Enter, Space, a repeat, disabled.

## Edge Cases & Notes
- **One move is lost to the game** when the pointer leaves the UI: that event was already aimed at the canvas. The next arrives. Precise game hover is right from then on.
- **The browser cursor** over the UI is the canvas's. The host can style `.atomic-tui-canvas { cursor: ... }`; there is no per-control cursor yet.
- **A finger that starts on the game** can be taken by the browser to pan the page, which cancels it. That is the host's to stop, with `touch-action: none` on the game.
- **An iframe** under the canvas swallows all events before the library sees them. Not supported.
- **During opening and closing:** a window's `modal` should depend on `open`, not on `shown`, so the keyboard goes back as soon as closing starts. While it opens, its
  controls already have focus although they can't be seen yet.
- **A nested menu or dropdown is its own modal.** An outside click closes only the top one and does nothing else; the menus plan decides if parents close too.
- **Animation:** a gliding layer is hit at its whole-cell position. **Effects** never move where clicks land.
- **Keys while the UI has the keyboard but no modal:** letters a focused toggle doesn't use still reach the game. Arrows, Tab and Escape don't.
- **Two `Tui`s on one page** each listen; the first one made is asked first. Not a goal.
- **Not tested while planning:** Safari, a real touch screen, and the keyboard rules, which come from reading how games usually listen (`document`, bubbling, tracking held keys until `keyup`
  or window `blur`).
- **For the windows plan:** use `onReveal` and `onWheel` for scrolling, and hold a title bar drag by returning true from `'down'`.
- **For the form inputs plan:** set `focusOnPress`; put `data-atomic-tui-field` on the hidden DOM field and focus it in `onFocus`.
- **Precedent:** in dc-edit, a clicked tab once kept the arrow keys from the game preview. The first Decided rule and its controller test are against that.
- **Local model:** steps 2-5 and `nearest` in step 7 are self-contained enough to hand over. Steps 8 and 9 are not.

## Testing Notes
Run `npm run dev` and open `?input`:
1. Move slowly from the game onto the panel and stop at once: the game's hover colour goes out. Move back: it returns.
2. Drag from the game across the panel and let go there, then the other way round. Each drag stays with the side it started on.
3. Click through the empty parts of the screen, then in the panel's gap: the gap belongs to the panel.
4. Hold W to walk and click a HUD toggle: it flips and you keep walking.
5. Hold W and press M: walking stops and the menu doesn't scroll. Let go, close the menu and walk again.
6. With the menu open, click the game: the menu closes and the game's list shows nothing. With the dialog open, nothing happens.
7. In the dialog, use the arrows in the 3 x 3 block, then Tab. Does "nearest" go where you expect?
8. Right-click and wheel over the panel, then over the game. Ctrl+wheel still zooms.
9. Click the HTML button on top. It works, and nothing under it reacts.
10. Try it in Firefox and, if you can, on a phone.
11. Leave the mouse still over the panel: the frame count stops.
