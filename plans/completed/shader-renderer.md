## Feature: Shader renderer
## Complexity: Complex
## Recommended Model: opus
## Description
Draws the stack of text layers with WebGL2 on a see-through canvas over the game. Text is sharp at every zoom level and
screen density, and nothing runs while nothing changes.

## Decided
- The screen is a stack of layers, each with its own buffer, position, order and opacity, drawn separately by the GPU
  (not merged). See-through text over other text shows both, overlapping.
- Default text size: steady 2x the font's size in CSS pixels, times devicePixelRatio, rounded to a whole number. The
  host can set the scale.
- Leftover strip: centre the grid, strip split evenly, game showing through.
- One font for the whole screen, chosen at start-up.
- Glyphs can be added and replaced at any time while running, so the renderer re-uploads the atlas when it changes.

Technical decisions (main session): raw WebGL2, no three.js; the cell, atlas and layer formats below; one shared frame
scheduler; the canvas is `pointer-events: none`.

## Affected Files
- `src/core/frame.ts`, `src/core/frame.test.ts` (new): the shared frame scheduler
- `src/core/render/geometry.ts`, `geometry.test.ts` (new): scale, grid size, layer rectangles, coordinate conversion
- `src/core/render/dirtyRanges.ts`, `dirtyRanges.test.ts` (new): changed rows to upload ranges
- `src/core/render/shaders.ts` (new): GLSL
- `src/core/render/gl.ts` (new): compile and link helper
- `src/core/render/textures.ts`, `textures.test.ts` (new): cell and atlas textures, partial uploads
- `src/core/render/renderer.ts` (new): `createRenderer`
- `src/core/index.ts`: exports
- `demo/RendererDemo.tsx` (new), `demo/App.tsx`: draw a few layers
- `DOCUMENTATION.md`: 1, 2.3

## Run Order
Build 4th of 4: project-setup, text-buffer, glyph-atlas, then this. It reads the types made by text-buffer and
glyph-atlas. All four edit `src/core/index.ts`, so they can't run in parallel.

What this plan reads (matched to `plans/text-buffer.md` and `plans/glyph-atlas.md`; if the built code differs, use its
names):
- `TextBuffer` (`../buffer/buffer`): `cols`, `rows`, `cells: Uint32Array`, `version`, `rowVersions: Float64Array`.
  `resize` replaces both arrays, so read them from the buffer each time and never keep a reference.
- `LayerStack` (`../buffer/layers`): `layers` (back to front) and `subscribe(listener)`, which reports both `'layers'` and
  `'cells'`, so one subscription covers every visible buffer. `Layer`: `buffer`, `x`, `y`, `offsetX`, `offsetY`,
  `opacity` (already 0-1), `visible`.
- `GlyphAtlas` (`../glyphs/atlas`): `sheetWidth`, `sheetHeight`, `pixels`, `lookup`, `version`,
  `changesSince(version): { resized, sheet: RowRange | null, lookup: RowRange | null }`, `subscribe`. `RowRange` is
  `{ y, height }`. Growing replaces `pixels`, so read it on every upload. Versions start at 1.
- Constants: `CELL_WIDTH`, `CELL_HEIGHT` from `../glyphs/shapes`; `SLOTS_PER_ROW`, `LOOKUP_SIZE`, `SLOT_MASK`, `COLOUR_BIT` from
  `../glyphs/atlas`.

## Implementation Steps

1. **`src/core/frame.ts`**: no imports.
   ```ts
   export type FrameTask = (time: number) => void;
   export type FramePhase = "update" | "paint" | "draw";
   export interface FrameScheduler {
     request(task: FrameTask, phase?: FramePhase): void; // default "update"
     cancel(task: FrameTask): void;
     flush(time?: number): void; // default performance.now()
   }
   export interface FrameSource { request(cb: (time: number) => void): number; cancel(handle: number): void }
   export function createFrameScheduler(source?: FrameSource): FrameScheduler;
   export const frames: FrameScheduler; // the shared one
   ```
   - The default source calls `requestAnimationFrame` / `cancelAnimationFrame` inside its functions, never at import, so
     the module loads in Node.
   - Phases: `"update"` moves animations on, `"paint"` lays out controls and writes cells, `"draw"` is the GPU.
   - State: `updates`, `paints` and `draws`, each a `Set<FrameTask>`, `handle: number | null`, `running: boolean`.
   - `request`: add to the phase's set (the same task twice runs once). If not `running` and `handle === null`, ask the
     source for a frame.
   - `cancel`: delete from all three sets. If not `running`, all are empty and `handle !== null`, cancel the handle and null it.
   - Running a frame: set `handle = null` and `running = true`. Copy `updates`, clear it, run the copy. **Then** do
     the same with `paints`, **then** with `draws`, so a paint requested by an update, and a draw requested by either, run
     in the same frame. A task requested for a phase that has already run waits for the next frame. A task requested during
     its own phase waits for the next frame. Before running each task, skip it if it was cancelled during this frame.
     A task that throws doesn't stop the rest: keep the first error. In `finally`, set `running = false` and, if any
     set has tasks, request a frame. Then throw the kept error.
   - `flush`: does nothing when `running`. Otherwise cancel any pending handle and run a frame at once.
   - There is no repeating task: an animation asks again from its own task, so an idle page runs no frames.

2. **`src/core/frame.test.ts`**: see Tests.

3. **`src/core/render/geometry.ts`**: pure, no DOM types. Import `CELL_WIDTH` (9) and `CELL_HEIGHT` (16) from `../glyphs/shapes`
   and use them wherever 9 and 16 appear below.
   ```ts
   export const DEFAULT_SCALE = 2;
   export interface GridMetrics {
     cols: number; rows: number;
     scale: number;              // device pixels per font pixel, whole number
     left: number; top: number;  // device pixels from the canvas's top left to the grid
   }
   export interface PixelRect { x: number; y: number; width: number; height: number }
   export interface LayerBox { x: number; y: number; offsetX: number; offsetY: number; cols: number; rows: number }
   export function deviceScale(scale: number, dpr: number): number;
   export function computeGrid(deviceWidth: number, deviceHeight: number, scale: number): GridMetrics;
   export function sameGrid(a: GridMetrics, b: GridMetrics): boolean;
   export function snappedSize(start: number, length: number, dpr: number): number;
   export function layerRect(box: LayerBox, grid: GridMetrics): PixelRect;
   export function gridRect(grid: GridMetrics): PixelRect;
   export function overlaps(a: PixelRect, b: PixelRect): boolean;
   export function clientToCell(clientX: number, clientY: number, canvas: PixelRect, deviceWidth: number,
     deviceHeight: number, grid: GridMetrics): { x: number; y: number } | null;
   export function cellToClient(x: number, y: number, canvas: PixelRect, deviceWidth: number,
     deviceHeight: number, grid: GridMetrics): PixelRect;
   ```
   - `deviceScale`: throw `RangeError` when `scale` is not finite or is <= 0. Return `Math.max(1, Math.round(scale * dpr))`.
   - `computeGrid`: `scale` is the device scale. `cols = Math.max(1, Math.floor(deviceWidth / (9 * scale)))`, rows the
     same with 16. `left = Math.max(0, Math.floor((deviceWidth - cols * 9 * scale) / 2))`, `top` the same.
   - `sameGrid`: true when all five fields are equal.
   - `snappedSize`: `Math.round((start + length) * dpr) - Math.round(start * dpr)`, never below 0.
   - `layerRect`: `x = grid.left + Math.round((box.x * 9 + box.offsetX) * grid.scale)`, `y` the same with `top`, 16 and
     `offsetY`; `width = box.cols * 9 * grid.scale`, `height = box.rows * 16 * grid.scale`. Rounding to a device pixel
     keeps gliding text sharp.
   - `gridRect`: the whole grid as a rectangle, from `left`, `top`, `cols`, `rows` and `scale`.
   - `overlaps`: true when they share at least one pixel; touching edges are false.
   - `clientToCell`: null when the canvas width or height is 0. Device x = `(clientX - canvas.x) * deviceWidth /
     canvas.width`, y the same. Subtract `left`/`top`, divide by the cell's device size, floor. Null when outside
     `0..cols-1` or `0..rows-1`, so the leftover strip is no cell.
   - `cellToClient`: the reverse: the cell's rectangle in client (CSS) pixels. Cells outside the grid are allowed. When
     `deviceWidth` or `deviceHeight` is 0, return zeros.

4. **`src/core/render/geometry.test.ts`**: see Tests.

5. **`src/core/render/dirtyRanges.ts`**: pure. Reuses the atlas's range type.
   ```ts
   import type { RowRange } from "../glyphs/atlas"; // { readonly y: number; readonly height: number }
   export function dirtyRanges(rowVersions: ArrayLike<number>, seen: number, maxGap?: number): RowRange[];
   ```
   - A row is dirty when `rowVersions[i] > seen`. Return ranges in order, joining two when at most `maxGap` clean rows
     lie between them (default 2: a few spare rows cost less than another upload call). No dirty rows: `[]`.

6. **`src/core/render/dirtyRanges.test.ts`**: see Tests.

7. **`src/core/render/shaders.ts`**: exports `GLSL_HEADER`, `GLSL_CELLS`, `GRID_VERTEX` and `GRID_FRAGMENT` strings.
   `#version 300 es` must be the first characters of each full shader. `GLSL_CELLS` is separate so Shader effects can
   reuse it. Fill in the numbers 9, 16, 64, `0x1FFFu` and `0x8000u` from the imported constants with a template string.
   ```glsl
   // GLSL_HEADER
   #version 300 es
   precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;

   // GRID_VERTEX (after the header): a 4-vertex TRIANGLE_STRIP with no attributes
   uniform vec4 u_rect;    // layer x, y, width, height in device pixels, y down
   uniform vec2 u_target;  // target width, height
   void main() {
     vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
     vec2 p = (u_rect.xy + corner * u_rect.zw) / u_target;
     gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
   }

   // GLSL_CELLS
   uniform usampler2D u_cells; uniform usampler2D u_lookup; uniform sampler2D u_atlas;
   vec4 unpackColour(uint c) {
     return vec4(float(c >> 24u), float((c >> 16u) & 255u), float((c >> 8u) & 255u), float(c & 255u)) / 255.0;
   }
   vec4 premultiply(vec4 c) { return vec4(c.rgb * c.a, c.a); }
   // One font pixel of a glyph, straight alpha, coloured by fg.
   vec4 glyphColour(uint id, ivec2 fontPixel, vec4 fg) {
     if (id == 0u) return vec4(0.0);
     uint entry = texelFetch(u_lookup, ivec2(int(id & 255u), int(id >> 8u)), 0).r;
     int slot = int(entry & 0x1FFFu);
     vec4 t = texelFetch(u_atlas, ivec2(slot % 64, slot / 64) * ivec2(9, 16) + fontPixel, 0);
     return (entry & 0x8000u) != 0u ? vec4(t.rgb, t.a * fg.a) : vec4(fg.rgb, t.a * fg.a);
   }
   // One font pixel of a grid, premultiplied: the glyph over its cell's background.
   vec4 gridColour(ivec2 fontPixel) {
     ivec2 cell = fontPixel / ivec2(9, 16);
     uvec4 c = texelFetch(u_cells, cell, 0);
     vec4 g = premultiply(glyphColour(c.r & 0xFFFFu, fontPixel - cell * ivec2(9, 16), unpackColour(c.g)));
     return g + premultiply(unpackColour(c.b)) * (1.0 - g.a);
   }

   // GRID_FRAGMENT (header + GLSL_CELLS + this)
   uniform ivec2 u_origin; uniform int u_targetHeight; uniform int u_scale; uniform float u_opacity;
   out vec4 outColour;
   void main() {
     ivec2 p = ivec2(int(gl_FragCoord.x), u_targetHeight - 1 - int(gl_FragCoord.y)) - u_origin;
     outColour = gridColour(p / u_scale) * u_opacity;
   }
   ```
   A full-colour glyph ignores the foreground's colour but follows its alpha, so faded text fades its icons too.

8. **`src/core/render/gl.ts`**
   ```ts
   export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram | null;
   ```
   - Compile both, attach, link, then delete the shaders. If `gl.isContextLost()`, return null. On any other compile or
     link failure, throw an `Error` naming the stage and including the info log.

9. **`src/core/render/textures.ts`**
   ```ts
   export interface GridTextures {
     syncAtlas(atlas: GlyphAtlas): void;
     syncCells(buffer: TextBuffer): WebGLTexture | null;
     prune(live: ReadonlySet<TextBuffer>): void;
     readonly sheet: WebGLTexture | null;
     readonly lookup: WebGLTexture | null;
     destroy(): void;
   }
   export function createGridTextures(gl: WebGL2RenderingContext): GridTextures;
   ```
   - Every texture: `NEAREST` min and mag, `CLAMP_TO_EDGE`, one level, made with `texStorage2D`. A size change deletes
     the texture, makes a new one and uploads everything. Do all binding on texture unit 0.
   - `syncCells`: a `Map<TextBuffer, { texture, cols, rows, seen }>`. Format `RGBA32UI`, uploaded as `RGBA_INTEGER` /
     `UNSIGNED_INT`. New or resized: upload every row. Otherwise, if `buffer.version !== seen`, upload each range of
     `dirtyRanges(buffer.rowVersions, seen)` with `texSubImage2D(TEXTURE_2D, 0, 0, y, cols, height,
     RGBA_INTEGER, UNSIGNED_INT, buffer.cells, y * cols * 4)`. Then `seen = buffer.version`.
   - If `cols` or `rows` is 0, return null. If either is over `MAX_TEXTURE_SIZE` (read once), `console.error` once per
     buffer and return null.
   - `syncAtlas`: the sheet is `RGBA8` (`RGBA` / `UNSIGNED_BYTE`), the lookup `R16UI` 256x256 (`RED_INTEGER` /
     `UNSIGNED_SHORT`). Keep `atlasSeen`, starting at 0. Do nothing if `atlas.version === atlasSeen`.
     Otherwise take `changesSince(atlasSeen)`:
     - `resized`: remake the sheet texture at `sheetWidth` x `sheetHeight`.
     - `sheet` not null: upload its rows from `atlas.pixels`, source offset `y * sheetWidth * 4`.
     - `lookup` not null: upload its rows from `atlas.lookup`, source offset `y * 256`. Make the texture on the first call.
     - Then `atlasSeen = atlas.version`.
   - `prune`: delete the textures of buffers not in `live`.
   - `destroy`: delete everything and clear the map.

10. **`src/core/render/textures.test.ts`**: see Tests.

11. **`src/core/render/renderer.ts`**
    ```ts
    export interface RendererOptions {
      container: HTMLElement;
      layers: LayerStack;
      atlas: GlyphAtlas;
      scale?: number;               // font size multiple in CSS pixels, default 2
      scheduler?: FrameScheduler;   // default: the shared `frames`
    }
    export interface Renderer {
      readonly canvas: HTMLCanvasElement;
      readonly grid: GridMetrics;
      setScale(scale: number): void;
      onGridChange(fn: (grid: GridMetrics) => void): () => void;
      requestDraw(): void;
      drawNow(): void;
      clientToCell(clientX: number, clientY: number): { x: number; y: number } | null;
      cellToClient(x: number, y: number): PixelRect;
      destroy(): void;
    }
    export function createRenderer(options: RendererOptions): Renderer;
    ```
    **Create**, in this order:
    - `deviceScale(scale, 1)` first, so a bad scale throws before anything is made.
    - Make the canvas with the class `atomic-tui-canvas` and inline style `position:absolute; inset:0; width:100%;
      height:100%; display:block; pointer-events:none`. If the container's computed `position` is `static`, set it to
      `relative` inline and remember the old inline value. Append the canvas.
    - `getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })`.
      If null, undo the DOM changes and throw `Error("atomic-tui needs WebGL2, which this browser doesn't provide")`.
    - Measure once with `getBoundingClientRect()` and `snappedSize`, set the canvas size and `grid` from it without
      drawing, so the host can size its first buffers when the function returns. Keep the size in `deviceWidth` and
      `deviceHeight`. A hidden container gives 0x0, so a 1x1 grid until it is shown. Then make the GL resources and call `requestDraw()`.

    **GL resources** (`buildGl()`): the program, its uniform locations and `createGridTextures(gl)`. Also run on restore.

    **Resize** (`applySize(deviceWidth, deviceHeight)`):
    - Observe the **canvas** with a `ResizeObserver`, box `device-pixel-content-box`. If `observe` throws, observe it
      with the default box.
    - In the callback use `devicePixelContentBoxSize[0]` (inline = width, block = height). If missing, use
      `getBoundingClientRect()` and `snappedSize`.
    - If width or height is 0 (hidden container), return: keep the last size and grid, so buffers aren't shrunk.
    - Set `canvas.width` / `height` only if different (setting them clears the canvas). Compute the new grid with
      `deviceScale(scale, window.devicePixelRatio)`. If `!sameGrid`, store it and call the `onGridChange` listeners.
    - If anything changed, call `drawNow()`. It must not wait for the next frame: resize callbacks run after
      `requestAnimationFrame`, so a scheduled draw would show one empty frame.
    - Watch `matchMedia("(resolution: <dpr>dppx)")`. On `change`: make a new query for the new ratio, then `unobserve` and
      `observe` the canvas, which triggers the same callback.
    - `setScale`: validate, store, then `applySize(deviceWidth, deviceHeight)`. While hidden (0) it only stores the scale; the
      next resize uses it.

    **Who resizes the layers:** the owner of each buffer, never the renderer. The renderer only reports the new grid
    through `onGridChange`, before it draws. The host (later, the React root) resizes its full-screen buffers there;
    windows keep their size and may need moving back on screen. Listeners run in the order they were added.

    **Draw** (`draw()`, the scheduler task; `requestDraw` is `scheduler.request(draw, "draw")`):
    - Return if destroyed, the device size is 0, or `gl.isContextLost()`.
    - `syncAtlas`. Bind framebuffer null, viewport the full canvas, scissor off, clear to `0,0,0,0`.
    - Scissor on, set to `gridRect(grid)` (convert y: `targetHeight - y - height`), so nothing draws in the leftover
      strip. Blend on, `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`.
    - For each layer back to front: skip it when not `visible`, `opacity <= 0`, or its `layerRect` doesn't overlap
      `gridRect`. Otherwise `drawGrid(target, layer)`.
    - `prune` with the buffers of **all** layers in the stack, including hidden ones.

    **`drawGrid(target: DrawTarget, layer: Layer): void`**, internal, with
    `interface DrawTarget { framebuffer: WebGLFramebuffer | null; width: number; height: number }`: `syncCells`, return
    if null; bind the framebuffer; bind cells, lookup and sheet to units 0, 1 and 2; set the uniforms (`u_rect` and
    `u_origin` from `layerRect` of the layer's position, offsets and buffer size); `drawArrays(TRIANGLE_STRIP, 0, 4)`.

    **`drawNow`**: `scheduler.cancel(draw)`, then `draw(performance.now())`.

    **Scheduling:** subscribe to the layer stack and to the atlas; both listeners call `requestDraw()`. The stack already
    reports its visible buffers' changes, so don't subscribe to buffers.

    **Context loss:**
    - `webglcontextlost`: `preventDefault()` and `scheduler.cancel(draw)`. Resizing still updates the grid meanwhile.
    - `webglcontextrestored`: `buildGl()` (new, empty textures, so everything uploads again), then `requestDraw()`. The
      buffers and atlas live in CPU memory, so nothing is lost.

    **`destroy`** (safe to call twice): cancel the draw; drop all subscriptions, the observer, the media query and the
    canvas's listeners; delete the textures and program; call `gl.getExtension("WEBGL_lose_context")?.loseContext()` so
    remounting doesn't pile up contexts; remove the canvas; restore the container's inline `position`. The layers and
    atlas are the host's and stay usable. Afterwards `requestDraw`, `drawNow` and `setScale` do nothing.

12. **`src/core/index.ts`**: export `createRenderer`, `createFrameScheduler`, `frames` and the types `Renderer`,
    `RendererOptions`, `GridMetrics`, `PixelRect`, `FrameScheduler`, `FrameTask`, `FramePhase`, `FrameSource`.

13. **`demo/RendererDemo.tsx`**, shown by **`demo/App.tsx`** unless the URL has `?atlas` (glyph-atlas's debug view stays).
    Create everything in one `useEffect` and `destroy()` in its cleanup: `StrictMode` mounts twice, which also tests
    `destroy`. It shows a striped or picture CSS background on a full-window `<div>` standing in
    for the game, and over it:
    - a full-screen layer (resized in `onGridChange`) that is transparent apart from a line of text with the grid size;
    - an opaque box, and a half-see-through box with text overlapping it;
    - one registered full-colour glyph;
    - buttons (plain HTML, demo only) to move a box one cell, change its opacity, change one cell, replace the glyph,
      set the scale to 1, 2 or 3, and lose then restore the context with `WEBGL_lose_context`;
    - a count of frames drawn, shown in plain HTML. Count them by passing a scheduler that wraps `frames` and counts
      the draw tasks it runs.

14. **`DOCUMENTATION.md`**: see below.

## Public API / Documentation Changes
All new.
- **1. Overview:** a minimal mount: atlas, layer stack, `createRenderer`, a buffer sized from `renderer.grid`, and
  `onGridChange` resizing it.
- **2.3 Rendering and effects:** `createRenderer`, every option and member; what `scale` means (CSS size multiple, not
  device pixels) and that `grid.scale` is the device value; that the host resizes its own full-screen buffers; the
  centred grid; how colours, alpha, opacity and full-colour glyphs combine; the class `atomic-tui-canvas`; the WebGL2
  error; context loss; `destroy`.
- **2.4 Animation:** the frame scheduler: phases, one-shot tasks, `flush`.

## Compatibility
None needed. This is the first renderer.

## Tests
- **`frame.test.ts`** (fake `FrameSource`): one source request for many tasks; the same task runs once; updates run
  before paints and paints before draws; an update that requests a paint that requests a draw runs all three in one
  frame; an update requested by a paint waits for the next frame; an update requested by an update waits for the
  next; no request is left when idle; `cancel` of the only task cancels the handle; a task cancelled mid-frame is
  skipped; a throwing task doesn't stop the others and its error is rethrown; `flush` runs at once and drops the handle.
- **`geometry.test.ts`**:
  - `deviceScale(2, dpr)`: 1 → 2, 1.25 → 3, 1.5 → 3, 2 → 4; `(0.2, 1)` → 1; 0, -1 and NaN throw.
  - `computeGrid`: 1920x1080 at 2 → 106x33, left 6, top 12; 1366x768 at 2 → 75x24, left 8, top 0; 5x5 at 2 → 1x1,
    left 0, top 0.
  - `snappedSize`: `(0.5, 10, 1)` → 10; `(0, 100.4, 1.25)` → 126; negative length → 0.
  - `layerRect` with a fractional offset gives whole numbers; negative positions work.
  - `overlaps`: touching edges false, one shared pixel true.
  - `clientToCell`: first and last cell, null in the strip on each side, a canvas not at the page's origin, a ratio of
    2, a zero-size canvas. The centre of `cellToClient(x, y)` maps back to `x, y`.
- **`dirtyRanges.test.ts`**: none dirty, all dirty, first and last row, a gap of 2 joined, a gap of 3 split, `maxGap` 0.
- **`textures.test.ts`** (a small fake `gl` recording calls): first sync uploads all rows; no change uploads nothing;
  one changed row uploads just that row at the right offset; a resize makes a new texture and reads the new `cells`; an atlas change uploads only
  its rows; a taller atlas makes a new texture; `prune` deletes only dead buffers; an oversized buffer returns null.

The shaders and `renderer.ts` need a real browser, so they are checked in the demo.

## Edge Cases & Notes
- A grid smaller than one cell is still 1x1, and the canvas cuts it off.
- The container must have a size of its own: the canvas is absolutely positioned and gives it none.
- Without `device-pixel-content-box` support the canvas size can be a pixel off at fractional zoom, which would blur
  slightly. `snappedSize` avoids most cases.
- Two layers may share one buffer; they share its texture.
- The atlas sheet is at most 128 slot rows (8192 slots), so 576x2048 pixels, within WebGL2's guaranteed 2048 limit.
- Layer opacity applies to the finished layer, so its glyphs and backgrounds fade together. Colours blend in ordinary
  sRGB, as CSS does.
- A transparent foreground shows the cell's own background; it does not cut a hole through to the game.
- The dc-edit runtime scales by whole CSS pixels and this grid by whole device pixels, so at a devicePixelRatio of 1.25
  or 1.5 the two scales can differ. That is for the demo host plan, along with framing the game view.
- For later plans: effects redirect `drawGrid` to their own framebuffer and reuse `GLSL_CELLS`; animation uses the
  `"update"` phase and changes `offsetX` / `offsetY`; controls repaint in `"paint"`; input uses `clientToCell` with the
  stack's hit test.

## Testing Notes
In the demo:
1. Look closely at the text: every font pixel should be a sharp square. Repeat at browser zoom 110%, 125% and 150%,
   the case that blurs in dc-edit.
2. Resize the window slowly. The grid stays centred, the size text updates, and nothing flashes blank.
3. Check the background shows through empty cells, the see-through box and the strip around the grid.
4. Overlap the two boxes: both texts should show. Change the opacity.
5. Leave it alone: the frame count must stop. Change one cell: it goes up by one.
6. Replace the glyph: it changes everywhere at once and keeps its own colours.
7. Press the lose and restore context button: the picture comes back complete.
8. If you have two monitors with different densities, drag the window between them.
