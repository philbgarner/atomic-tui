## Feature: Animation
## Complexity: Moderate
## Recommended Model: sonnet

## Description
Timed changes to position, colour, opacity and glyphs. One animator ticks everything; helpers move, glide and fade whole
layers, and open and close windows with a growing frame. Nothing runs while nothing is animating.

## Decided
- Windows and dialogs open with an empty frame growing in whole cells for about 150 ms, then the contents appear. Closing
  reverses it.
- Built-in controls animate by default, short, with one switch in the theme to turn them all off.
- Fades are smooth, with stepped available per animation.
- The system's reduced-motion setting is followed: timed animations jump to their end and loops hold still. The host can
  override it.
- Movement is in whole cells by default; a single animation can opt in to gliding.

Technical decisions:
- **An animation never writes cells in a buffer someone else draws.** It does one of three things: change a value and
  have the owner repaint, set layer properties, or draw in its own temporary layer.
- Animations tick in the `"update"` phase, owners repaint in `"paint"`, and the renderer draws in `"draw"`, all in one frame.

## Affected Files
All new unless noted. Each of the four modules has a `*.test.ts` beside it.
- `src/core/animation/easing.ts`: easing functions
- `src/core/animation/values.ts`: pure helpers an owner uses while drawing
- `src/core/animation/animator.ts`: the clock, `play()`, and the shared animator
- `src/core/animation/layerMotion.ts`: move, glide, fade, open and close for layers
- `src/core/index.ts` (existing): exports
- `demo/AnimationDemo.tsx`, `demo/App.tsx` (existing): the demo
- `DOCUMENTATION.md`: 2.4

## Run Order
Built 5th: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, **5 animation**, 6 shader-effects,
7 react-layer, 8 input. It uses, unchanged:
- `src/core/frame.ts`: `FrameScheduler`, `frames`, `createFrameScheduler`, `FrameSource`.
- `src/core/buffer/layers.ts`: `Layer`, `LayerStack`; `src/core/buffer/buffer.ts`: `createBuffer`, `TextBuffer`.
- `src/core/buffer/color.ts`: `Color`, `toColor`, `rgba`, `unpackColor`, `TRANSPARENT`; `src/core/buffer/box.ts`: `BorderStyle`.
- `src/core/glyphs/shapes.ts`: `CELL_WIDTH` (9), `CELL_HEIGHT` (16).

If the built code differs from those plans, use its names.

## Implementation Steps

Nothing here may import React. Each step includes its test file; the cases are under **Tests**.

### 1. `src/core/animation/easing.ts`

```ts
export type Easing = (t: number) => number   // 0-1 in; must give 0 at 0 and 1 at 1
export const linear: Easing                  // t
export const easeIn: Easing                  // t * t
export const easeOut: Easing                 // 1 - (1 - t) * (1 - t)
export const easeInOut: Easing               // t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
export function steps(count: number): Easing // t >= 1 ? 1 : Math.floor(t * count) / count
```

`steps` throws a `RangeError` unless `count` is an integer of at least 1.

### 2. `src/core/animation/values.ts`

```ts
export const TYPE_SPEED = 30   // characters a second

export function lerp(a: number, b: number, t: number): number
export function mixColor(a: Color, b: Color, t: number): number
export function frameAt<T>(frames: readonly T[], progress: number): T
export function revealText(text: string, count: number): string
export function typeDuration(text: string, charsPerSecond?: number): number   // ms; default TYPE_SPEED
```

- `lerp`: `a + (b - a) * t`, not clamped.
- `mixColor`: `t <= 0` returns `toColor(a)`; `t >= 1` returns `toColor(b)`. Otherwise mix with premultiplied alpha, so a fade
  from transparent doesn't pass through black:
  1. Unpack both. `alpha = lerp(A.a, B.a, t)`. If it is 0, return `TRANSPARENT`.
  2. Each channel is `lerp(A.c * A.a, B.c * B.a, t) / alpha`.
  3. Return `rgba(r, g, b, alpha)`, which rounds and clamps.
- `frameAt`: index `Math.floor(progress * frames.length)`, clamped to `0..length - 1`. An empty list throws a `RangeError`.
- `revealText`: the first `count` characters. Call `text.normalize('NFC')`, then loop with `for...of` (one code point is one
  cell). `\r` and `\n` are copied without being counted. Stop as soon as `count` characters are copied, so a line break
  after the last one is left out. `count` is floored; 0 or less gives `''`.
- `typeDuration`: the number of counted characters (same rule) divided by `charsPerSecond`, times 1000. Throw a
  `RangeError` unless `charsPerSecond` is finite and above 0.

### 3. `src/core/animation/animator.ts`

```ts
export const DEFAULT_DURATION = 150   // ms
export const MAX_FRAME_DELTA = 100    // ms

export type AnimationEnd = 'finished' | 'cancelled' | 'replaced'

export interface PlayOptions {
  duration?: number      // ms for one pass; default DEFAULT_DURATION
  delay?: number         // ms before the first pass; default 0
  ease?: Easing          // default linear
  repeat?: number        // passes in total; default 1; Infinity loops
  alternate?: boolean    // every second pass runs backwards; default false
  target?: object        // with channel: replaces the running animation with the same pair
  channel?: string       // default 'default'; ignored without target
  onUpdate?(progress: number): void
  onEnd?(end: AnimationEnd): void
}
export interface Animation {
  readonly progress: number              // eased
  readonly done: boolean
  readonly finished: Promise<AnimationEnd>   // never rejects
  finish(): void                         // jump to the end
  cancel(): void                         // stop where it is
}
export interface MotionQuery {
  readonly matches: boolean
  addEventListener(type: 'change', listener: () => void): void
  removeEventListener(type: 'change', listener: () => void): void
}
export interface AnimatorOptions {
  scheduler?: FrameScheduler             // default: the shared `frames`
  reducedMotion?: boolean | null         // default null: follow the system
  motionQuery?: MotionQuery | null       // for tests; default the browser's
}
export interface Animator {
  readonly reducedMotion: boolean
  setReducedMotion(value: boolean | null): void   // null follows the system
  readonly speed: number                 // default 1; 0 pauses
  setSpeed(speed: number): void
  play(options: PlayOptions): Animation
  destroy(): void
}
export function createAnimator(options?: AnimatorOptions): Animator
export const animations: Animator        // the shared one
```

DOM's own `Animation` type is global, so other modules must import this one by name.

**State:** a list of entries; a `WeakMap<object, Map<string, Entry>>` for target and channel; `last: number | null` (time of
the previous tick). An entry has its options, `elapsed` (starts at `-delay`), `fresh` (true until its first tick),
`held` (a loop stopped by reduced motion), `progress` and `done`.

**Progress of an entry:**
- `elapsed <= 0`: raw 0.
- `elapsed >= duration * repeat`: raw is the **end value**, and the animation has ended. The end value is 0 when
  `alternate` is set and `repeat` is even or `Infinity`; otherwise 1.
- Otherwise `pass = Math.floor(elapsed / duration)` and `t = elapsed / duration - pass`. Raw is `1 - t` when `alternate` and
  `pass` is odd, else `t`.
- `progress` is exactly raw when raw is 0 or 1, else `ease(raw)`.

**`play`:**
1. Throw a `RangeError` before changing anything if `duration` or `delay` is negative or not finite, `repeat` is
   neither `Infinity` nor an integer of at least 1, or `duration` is 0 with `repeat: Infinity`.
2. Make the entry. With a `target`, remember the entry it replaces and store the new one in its place.
3. **Ends at once** when `duration` is 0 (with no delay), when `reducedMotion` is true and `repeat` is finite, or when the
   animator is destroyed. Set `progress` to the end value.
   Otherwise set it to the starting progress (0), add the entry to the list, set `held` if reduced motion is on, and
   request a tick unless held or `speed` is 0.
4. Call `onUpdate(progress)`. The first value is therefore applied immediately, with no frame showing the old state.
5. End the replaced entry with `'replaced'`. This comes after step 4, and its `onUpdate` is not called again.
6. If the entry ends at once and isn't done yet, end it with `'finished'`.
7. Return the handle. `onEnd` may already have run by then; say so in the docs.

**Ending an entry:** if already `done`, do nothing. Otherwise set `done`, take it out of the list and the target map (only if
the map still holds this entry), call `onEnd(end)`, then resolve `finished`, even if `onEnd` throws. If no entry is left that
needs ticking, cancel the tick and set `last = null`.
- `finish()`: set `progress` to the end value, call `onUpdate` if it changed, then end with `'finished'`.
- `cancel()`: end with `'cancelled'`; `progress` stays and `onUpdate` is not called.

**Tick(time)**, requested with `scheduler.request(tick, 'update')`:
1. `delta = last === null ? 0 : clamp(time - last, 0, MAX_FRAME_DELTA) * speed`, then `last = time`. The cap means a hitch
   or a hidden tab delays an animation instead of skipping it.
2. Loop over a **copy** of the list, skipping entries that are done or held. A fresh entry only clears `fresh`; the
   others add `delta` to `elapsed`. So the time before an animation started never counts.
3. Work out `progress`. Call `onUpdate` only when it differs from the last one. If that didn't end the entry and it has
   reached its end, end it with `'finished'`.
4. If a callback throws, cancel that entry, keep the first error, and go on with the rest.
5. If an entry that isn't held remains and `speed > 0`, request the next tick; otherwise `last = null`. Then throw the kept
   error.

An animation started from a callback during the tick isn't in the copy, so it starts ticking in the next frame.

**`setSpeed`:** `RangeError` if negative or not finite. 0: cancel the tick and set `last = null`. From 0 to above 0: request
a tick if any entry needs one.

**Reduced motion:**
- `reducedMotion` is the host's value if it is true or false; otherwise the query's `matches`; otherwise false.
- The default query is `matchMedia('(prefers-reduced-motion: reduce)')` where `matchMedia` exists, else none. Look it up and
  add its `change` listener on the first `play` or the first read of `reducedMotion`, never at import, so the module loads
  in Node. `motionQuery: null` means no query.
- When the value **becomes true**: `finish()` every finite entry. Each loop goes to `elapsed = 0`, `progress = 0` (calling
  `onUpdate` if that changed) and is held.
- When it **becomes false**: held loops are released, marked fresh, and a tick is requested.

**`destroy`:** cancel every entry and the tick, and remove the query listener. Safe to call twice.

### 4. `src/core/animation/layerMotion.ts`

```ts
export interface LayerMotionOptions {
  duration?: number; delay?: number; ease?: Easing
  onEnd?(end: AnimationEnd): void
  animator?: Animator                    // default: the shared `animations`
}
export interface MoveOptions extends LayerMotionOptions { glide?: boolean }   // default false
export interface FrameOptions {
  border?: BorderStyle                   // default 'single'
  fg?: Color                             // default DEFAULT_FG
  bg?: Color                             // default transparent
  duration?: number                      // for the whole way; default DEFAULT_DURATION
  ease?: Easing                          // default linear
  onEnd?(end: AnimationEnd): void
  animator?: Animator
}

export function moveLayer(layer: Layer, to: { x?: number; y?: number }, options?: MoveOptions): Animation
export function fadeLayer(layer: Layer, opacity: number, options?: LayerMotionOptions): Animation
export function openLayer(stack: LayerStack, layer: Layer, options?: FrameOptions): Animation
export function closeLayer(stack: LayerStack, layer: Layer, options?: FrameOptions): Animation
export function growInset(size: number, amount: number): number   // internal, exported for its test only
```

All of them use `play` with `target: layer` and the channel `'move'`, `'opacity'` or `'frame'`, so moving, fading and opening can
overlap, but two moves can't.

**The outside write wins** (`moveLayer` and `fadeLayer`). After each write, remember the layer's values as read back. Before the
next write, compare: if they differ, other code has set the layer (a drag has started, say), so call `cancel()` on this
animation and write nothing. Skip the comparison on the first write.

**`moveLayer`:**
1. Destination: floor `to.x` and `to.y`; throw a `RangeError` if a given one is not finite. An omitted axis keeps the
   destination of the move already running on this layer, or else the layer's current value. Keep running
   destinations in a module-level `WeakMap<Layer, { x, y }>`.
2. Start, before calling `play`: the visual position in font pixels, `px = layer.x * CELL_WIDTH + layer.offsetX`,
   `py = layer.y * CELL_HEIGHT + layer.offsetY`. So a new move continues from what is on screen.
3. Each update makes **one** `layer.set` call with all four values:
   - `glide: false`: `x = Math.round(lerp(px / CELL_WIDTH, toX, p))`, `y` the same with `CELL_HEIGHT`, both offsets 0. Default
     ease `linear`. Clicks follow each step.
   - `glide: true`: `x = toX`, `y = toY`, `offsetX = (px - toX * CELL_WIDTH) * (1 - p)`, `offsetY` the same. Default ease
     `easeOut`. Clicks land at the destination from the start.
4. On end:
   - `'replaced'`: touch neither the layer nor the stored destination; they belong to the new move.
   - Otherwise forget the destination. If `'cancelled'` and both offsets are still the ones this animation wrote, set them
     to 0, so nothing stays between cells.
   - Then call `options.onEnd`.

**`fadeLayer`:** throw a `RangeError` if `opacity` is not finite, and clamp it to 0-1. Each update sets
`opacity = lerp(start, target, p)`. Default ease `linear`. For a stepped fade the caller passes `ease: steps(4)`.

**`openLayer` and `closeLayer`** share one module-level `WeakMap<Layer, Transition>`:

```ts
interface Transition { amount: number; frame: Layer | null; cols: number; rows: number }  // amount: 0 closed, 1 full size
```

The **frame** is a temporary layer with its own buffer. The window's own buffer is never read or written, so its owner can
repaint or unmount at any time.

`growInset(size, amount)` is `Math.round((1 - amount) * Math.floor((size - 1) / 2))`: the cells cut from **each** side. The frame
grows evenly from the middle, and its smallest size is 1 or 2 cells.

A shared internal `run(stack, layer, opening, options)`:
1. Convert `fg` and `bg` with `toColor` first, so an invalid colour changes nothing.
2. Find the layer's transition. If there is none:
   - opening: throw an `Error` if the layer is not in the stack. Start at amount 0.
   - closing: start at amount 1. If the layer is already hidden, there is nothing to show: use duration 0.
   Store the new transition.
3. `layer.set({ visible: false })`.
4. `from = transition.amount`, `target = opening ? 1 : 0`. Play on channel `'frame'` with
   `duration = full duration * Math.abs(target - from)`.
5. Each update:
   - If this isn't the first update and either `layer.visible` is true or (opening only) the layer has left the stack, `cancel()`
     and return.
   - `amount = lerp(from, target, p)`. If `p` is 1, return: the end handler takes over, so no last frame is drawn.
   - If the layer's buffer has 0 columns or rows, remove the frame layer if there is one, and return.
   - Work out `cols = size - 2 * inset` and `rows` the same way from the layer's current buffer size.
   - Make the frame layer if there is none: `stack.add(createBuffer(cols, rows), ...)`.
   - On the first update of a run, or if `cols` or `rows` changed: `resize` the buffer and draw
     `box(0, 0, cols, rows, { border, fg, bg, fill: ' ', passThrough: !opening })`. That overwrites every cell.
   - Set the frame layer's `x` and `y` (the layer's plus the insets), `order` and `opacity` from the layer, so it follows a
     window that is moved while opening.
6. On end:
   - `'replaced'`: only call `options.onEnd`. The new run owns the transition.
   - Otherwise, when opening, `layer.set({ visible: true })`. Then remove the frame layer if there is one, delete the
     transition, and call `options.onEnd`. `cancel()` therefore never leaves a window stuck hidden.

**Reversing.** Calling either function while the other is running reverses from the current size:
- **Close during open:** the frame starts shrinking from the size it has. The contents never appear. From this moment
  clicks pass through it. The first animation ends with `'replaced'`.
- **Open during close:** the frame starts growing from the size it has and blocks clicks again, then the contents
  appear. The first animation ends with `'replaced'`.
- It takes only its share of the time: reversed at 40% open, closing takes 40% of the duration.
- Calling the **same** one again carries on from the current size with the new options; the first ends with `'replaced'`.
- Once a close has finished, `openLayer` starts from nothing again.

**`closeLayer` hides the layer and never removes it.** The owner removes it, in `onEnd` or straight after the call: the shrinking
frame doesn't need it. If the owner removes it in `onEnd`, it must do so only when `end` isn't `'replaced'`, or a reopened window
would vanish.

### 5. `src/core/index.ts`

Export everything declared in steps 1-4 except `growInset`.

### 6. `demo/AnimationDemo.tsx` and `demo/App.tsx`

`App` shows it when the URL has `?animation`; the other pages stay as they are. Create everything in one `useEffect` and
clean it all up on unmount, including running animations (`StrictMode` mounts twice). Use a background like
`RendererDemo`'s. Show:
- a bordered window with text, and plain HTML buttons: open/close (one toggle, so it can be pressed mid-way), move 10
  cells, glide 10 cells, fade smooth, fade stepped;
- a line of typewriter text with a "skip" button (`finish()`);
- a blinking cursor: `play({ duration: 1000, repeat: Infinity, ease: steps(2), onUpdate })`, repainting its own cell;
- a pulsing colour made with `mixColor` and `alternate`, with a button to stop it and the cursor;
- a one-cell layer, drawn `passThrough`, that glides across the window's text;
- a reduced-motion choice (system, on, off), a speed choice (0, 0.1, 1), and the count of frames drawn, as `RendererDemo` does.

Text and colour changes store a value in `onUpdate` and call `frames.request(paint, 'paint')`; one `paint` function draws the
whole buffer. This is the pattern the React layer follows.

### 7. `DOCUMENTATION.md`

See the next section.

## Public API / Documentation Changes
All new, in **2.4 Animation**, beside the frame scheduler that is already there:
- `animations`, `createAnimator` and every member; `play` with every option; what `finish`, `cancel` and the three end
  reasons mean; that `onEnd` can run before `play` returns.
- The rule for cells: change a value in `onUpdate`, request a `"paint"`, and let the owner draw. Include the typewriter
  as a full example, and one glyph sequence with `frameAt`.
- `moveLayer`, `fadeLayer`, `openLayer`, `closeLayer`: whole cells against gliding, where clicks land, the outside write
  wins, reversing, and who removes the layer.
- The easing functions and value helpers.
- Reduced motion: followed by default, `setReducedMotion` to override. `delay` and `duration` are skipped under it, so they
  must not be used as timers.
- `setSpeed(0)` on the shared animator also freezes windows that are opening. A host that wants to pause only its own
  animations makes its own animator.

## Compatibility
None needed. This is new code.

## Tests
All run in Node with a fake `FrameSource` and `createFrameScheduler`; pass `motionQuery: null` unless testing it.

**`easing.test.ts`:** every easing gives 0 at 0 and 1 at 1, and a known middle value. `steps(4)` at 0.24, 0.25, 0.99 and 1.
`steps(0)` and `steps(1.5)` throw.

**`values.test.ts`**
- `mixColor`: both ends exact; the middle of black and white; from transparent to red stays pure red with half alpha; two
  transparent colours give 0.
- `frameAt`: 0, just under a boundary, 1, below 0, an empty list.
- `revealText`: line breaks not counted, none after the last character, `'e\u0301'` and an emoji count as one each, 0, more than the
  length. `typeDuration` for 30 characters is 1000.

**`animator.test.ts`**
- The first value is applied inside `play`. The first tick adds no time. It ends at exactly 1 and requests no more frames.
- A 5-second gap between frames advances 100 ms. Starting after a long idle time doesn't skip.
- `delay`; `repeat: 3`; `alternate` with odd and even repeats; a loop never ends by itself.
- `onUpdate` isn't called when `steps` gives the same value.
- Same target and channel: the new one's first `onUpdate` comes before the old one's `'replaced'`, and the old one never updates
  again. Different channels both run.
- `finish`, `cancel` and calling either twice; `finished` resolves with the right reason; `cancel` inside `onUpdate`.
- `play` from `onUpdate` and from `onEnd` starts in the next frame.
- A throwing `onUpdate` cancels only itself, the others go on, and the error is rethrown.
- `duration: 0` ends inside `play`. Every invalid option throws and replaces nothing.
- Speed 0 stops frames; 1 resumes without a jump; 0.5 takes twice as long.
- Reduced motion: finite ends at once, a loop holds at 0 with no frames; switched on and off while running; the
  host's value beats the query; `null` follows it again; the query's `change` works.
- `destroy` cancels everything and removes the listener. Importing the module touches no browser API.
- With a paint and a draw requested from `onUpdate`, all three run in one frame.

**`layerMotion.test.ts`** (real layers and stack)
- Whole-cell move: visits each cell once, offsets stay 0, and the stack's version rises only when a cell changes.
- Glide: right after the call, `x * 9 + offsetX` equals the old position; `hitTest` finds the destination; it ends with offset 0.
- Retargeting a glide half-way doesn't jump. A whole-cell move after a glide starts from the visual position. An omitted
  axis keeps the running destination.
- An outside `set({ x })` during a move and during a glide wins and clears the offset. The same for opacity.
- `cancel` during a glide leaves offset 0 at the destination.
- `growInset` for sizes 1, 2, 3 and 10 at 0, 0.5 and 1.
- Open: the layer is hidden, one extra layer grows evenly and blocks clicks; at the end the layer shows and the extra one
  is gone. Close: hidden at once, clicks fall through, the extra layer is gone at the end, and the layer is still in the stack.
- Close at 40% open: the frame keeps its size on the first update, then shrinks, takes 40% of the time, and the layer never
  shows. Open at 40% closed: starts at 60% and the layer shows at the end. Each gives `'replaced'` once and leaves one or no
  extra layer.
- Removing the layer during open removes the frame; during close the frame still finishes.
- Moving and resizing the layer while opening. A layer with 0 columns. Closing a hidden layer adds no layer. `cancel` during open
  shows the layer. Setting `visible: true` during close wins.
- Reduced motion and `duration: 0`: no extra layer is ever added. Opening a layer that isn't in the stack throws.
- The window's own buffer has the same `version` before and after.

## Edge Cases & Notes
- **For the React layer plan:**
  - Lay out before calling `openLayer`, since it needs the buffer's size. Calling it from `"paint"` is fine: the first frame is
    drawn in that same frame.
  - With `theme.animations` false, pass `duration: 0`, and don't start loops.
  - The UI must compare a layer's new `x` and `y` with **the last values it wrote itself**, not with `layer.x`. Otherwise its next
    repaint would undo a whole-cell `moveLayer`.
- **For the input plan:** while a window opens, `hitTest` returns the temporary frame, which has no nodes. It belongs to the UI,
  with nothing to press. While one closes, the frame lets clicks through.
- **For the windows plan:** `border`, `fg` and `bg` are plain options; it passes them from the theme.
- **For shader effects:** `play()` can drive an effect's uniform, so no second clock is needed.
- The frame appears in front of other layers with the same `order`, so closing a window that is behind another one shows its
  frame in front for 150 ms.
- A layer at opacity above 0 still takes clicks while it fades. The owner decides if that matters.
- An endless loop keeps a cheap `"update"` running every frame. The GPU still draws only when a cell or a layer changes.
- Typewriter text must be wrapped before it is revealed, or words would jump to the next line as they are typed.
- The dc-edit precedent for the channel rule: its attack animation kept writing offsets while a glide was running.
- **Local model:** steps 1 and 2 are self-contained enough to hand over. Steps 3 and 4 are not.

## Testing Notes
Open the demo with `?animation`:
1. Open and close the window. The frame should grow evenly from the middle, then the text appears. Does 150 ms feel right?
2. Press the toggle quickly several times, and again at speed 0.1. It should reverse from its current size every time.
3. Compare move and glide. Press glide again half-way: no jump, and the text stays sharp.
4. Compare the smooth and stepped fades.
5. Let the typewriter run, then try it again with skip.
6. Watch the small tile glide over the window's text: the text under it must be intact afterwards.
7. Stop the cursor and the pulse. The frame count must stop.
8. Turn reduced motion on: everything jumps to its end and the cursor holds still. Set it to "system" and check that it
   follows your system's setting.
9. Switch to another tab during a slow animation and come back: it carries on from where it was.
