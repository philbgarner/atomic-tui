## Feature: Shader effects
## Complexity: Complex
## Recommended Model: opus
## Description
Custom shaders over the finished UI: on the whole screen, on a rectangle of cells, or on one window. An effect is one
GLSL function with a few settings. CRT, glow, wave and dissolve are included.

## Decided
- Effects touch only the UI. They never read the game's picture, but they can paint over it (scanlines, tint, darkness).
- The ready-made effects are CRT, glow, wave and dissolve.
- CRT is flat: scanlines, slight glow and darker corners. No bend.
- Mixed style: wave and dissolve move in whole font pixels, so text stays sharp. Glow and scanlines are smooth.

Technical decisions: effects never change hit testing. Animated effects ignore reduced motion; a host that wants them
stopped sets `effectsEnabled = false`. With no enabled effect, the renderer makes the same GL draw calls as before.

## Affected Files
- `src/core/effects/effect.ts`, `effect.test.ts` (new): types, validation, settings, GLSL assembly
- `src/core/effects/builtins.ts`, `builtins.test.ts` (new): the four ready-made effects
- `src/core/effects/attachments.ts`, `attachments.test.ts` (new): which effects are on what, and their handles
- `src/core/render/shaders.ts`: `EFFECT_LIBRARY`, `EFFECT_MAIN`, `COPY_FRAGMENT`
- `src/core/render/geometry.ts`, `geometry.test.ts`: `padRect`
- `src/core/render/targets.ts`, `targets.test.ts` (new): reusable offscreen textures
- `src/core/render/effectPasses.ts` (new): compiles and runs effects
- `src/core/render/renderer.ts`: the new draw path, `addEffect`, `effectsEnabled`
- `src/core/index.ts`: exports
- `demo/shader-check/index.html`, `demo/shader-check/main.ts`, `scripts/shader-check.mjs` (new), `package.json`: the shader check
- `demo/EffectsDemo.tsx` (new), `demo/App.tsx`: the demo page
- `DOCUMENTATION.md`: 2.3; `README.md`: the check command

## Run Order
Built 6th: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, **6 shader-effects**,
7 react-layer, 8 input. It changes the renderer that shader-renderer creates. If the built names differ from that plan,
use the built ones.

## Implementation Steps

Two rules hold in every step:
- **Every picture is premultiplied**: each offscreen texture, what an effect reads, and what it returns.
- **Positions are y down.** `GRID_VERTEX` flips y, so the top row of a picture is the *last* row of its texture. Only
  `picture()`, `EFFECT_MAIN` and `COPY_FRAGMENT` deal with that.

### 1. `src/core/effects/effect.ts`
Pure. Imports only `toColor`, `unpackColor` from `../buffer/color`, `CELL_WIDTH`, `CELL_HEIGHT` from `../glyphs/shapes` and
the strings from `../render/shaders`.
```ts
export type EffectValue = number | string | readonly number[]; // float | hex colour (vec4) | vec2-vec4
export type EffectParams = Readonly<Record<string, EffectValue>>;
export interface EffectDef {
  readonly name: string;
  readonly glsl: string;                                   // must define: vec4 effect(vec2 pos)
  readonly params?: EffectParams;                          // defaults; each one becomes a uniform of that name
  readonly margin?: number | ((params: EffectParams) => number); // font pixels drawn outside a layer; default 0
  readonly animated?: boolean;                             // redraw every frame; default false
}
export function defineEffect(def: EffectDef): EffectDef;
export function uniformValue(value: EffectValue): readonly number[];
export function mergeParams(def: EffectDef, current: EffectParams, changes: EffectParams): EffectParams;
export function effectMargin(def: EffectDef, params: EffectParams): number;
export function effectFragment(def: EffectDef): string;
```
- `uniformValue`: a number gives `[n]`. A string goes through `unpackColor(toColor(text))` and gives
  `[r / 255, g / 255, b / 255, a]`, straight alpha. An array is copied. Throw `RangeError` if any number is not finite
  or an array's length is not 2, 3 or 4.
- `defineEffect`: checks and returns the same object. Throw `Error`, naming the effect, when:
  - a param name does not match `/^[a-z][A-Za-z0-9]*$/`, or is one of `effect`, `picture`, `cellAt`, `over`, `screen`,
    `random`, `halo`, `main`, `unpackColour`, `premultiply`, `glyphColour`, `gridColour`;
  - `glsl` does not match `/\bvec4\s+effect\s*\(/`.
  - Also call `uniformValue` on every default, so a bad one throws here.
- `mergeParams`: start from `current`. For each key of `changes`: skip `undefined`; throw `Error` for a key not in
  `def.params`; throw `Error` if the length of its `uniformValue` differs from the default's. If every `uniformValue`
  equals the current one, return `current` itself; otherwise a new object.
- `effectMargin`: the number, or the function's result. Return `0` if it is not finite or below 0, otherwise
  `Math.min(64, Math.ceil(m))`.
- `effectFragment`: join with newlines, in this order: `GLSL_HEADER`, `GLSL_CELLS`, `EFFECT_LIBRARY`, one
  `uniform float|vec2|vec3|vec4 <name>;` per param (from the length of `uniformValue`), `#line 1`, `def.glsl`,
  `EFFECT_MAIN`. `#line 1` makes line numbers in compile errors match the author's own code.

### 2. `src/core/render/shaders.ts`
`GLSL_HEADER`, `GLSL_CELLS`, `GRID_VERTEX` and `GRID_FRAGMENT` stay as they are. `GRID_FRAGMENT` already takes its origin and
target height as uniforms, so it can draw into a smaller target unchanged. Add three strings. The 9.0 and 16.0 come from
the cell constants. The effect library and the four effects in step 3 compiled and gave the expected pictures in headless Chromium 151;
`COPY_FRAGMENT` has only been compiled.
```glsl
// EFFECT_LIBRARY
uniform sampler2D u_picture;
uniform vec2 u_inset;   // device pixels from the picture's top left to pos (0, 0)
uniform float u_scale;  // device pixels per font pixel
uniform vec2 u_size;    // the target's size in font pixels, without margin or leftover strip
uniform float u_time;   // seconds since the effect was added
out vec4 outColour;
vec4 picture(vec2 pos) {
  ivec2 size = textureSize(u_picture, 0);
  ivec2 p = ivec2(floor(pos * u_scale + u_inset));
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) return vec4(0.0);
  return texelFetch(u_picture, ivec2(p.x, size.y - 1 - p.y), 0);
}
uvec4 cellAt(vec2 pos) {
  ivec2 cell = ivec2(floor(pos / vec2(9.0, 16.0)));
  ivec2 size = textureSize(u_cells, 0);
  if (cell.x < 0 || cell.y < 0 || cell.x >= size.x || cell.y >= size.y) return uvec4(0u);
  return texelFetch(u_cells, cell, 0);
}
vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1.0 - top.a); }
vec4 screen(vec4 a, vec4 b) { return a + b - a * b; }
float random(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334677u;
  n ^= n >> 15u; n *= 2246822519u; n ^= n >> 13u;
  return float(n >> 8u) / 16777216.0;
}
vec4 halo(vec2 pos, float radius) {
  vec4 sum = vec4(0.0); float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float r = sqrt((float(i) + 0.5) / 32.0);
    float a = float(i) * 2.3999632;
    float w = 1.0 - r * r * 0.8;
    vec4 c = picture(pos + vec2(cos(a), sin(a)) * r * radius);
    sum += c * smoothstep(0.25, 0.7, max(c.r, max(c.g, c.b))) * w;
    total += w;
  }
  vec4 s = sum / total;
  return vec4(s.rgb, max(s.r, max(s.g, s.b)));
}

// EFFECT_MAIN
void main() {
  vec2 p = vec2(gl_FragCoord.x, float(textureSize(u_picture, 0).y) - gl_FragCoord.y);
  vec4 c = clamp(effect((p - u_inset) / u_scale), 0.0, 1.0);
  outColour = vec4(min(c.rgb, c.a), c.a);
}

// COPY_FRAGMENT (after GLSL_HEADER; not part of an effect)
uniform sampler2D u_picture;
uniform ivec2 u_origin;      // target pixel where the picture's top left lands, y down; may be negative
uniform int u_targetHeight;
uniform float u_opacity;
out vec4 outColour;
void main() {
  ivec2 size = textureSize(u_picture, 0);
  ivec2 p = ivec2(int(gl_FragCoord.x), u_targetHeight - 1 - int(gl_FragCoord.y)) - u_origin;
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) { outColour = vec4(0.0); return; }
  outColour = texelFetch(u_picture, ivec2(p.x, size.y - 1 - p.y), 0) * u_opacity;
}
```
`min(c.rgb, c.a)` keeps the result valid premultiplied colour. Without it, browsers show different things over the game.

**Painting where the UI is transparent** needs nothing special: every pass covers its whole target, and
`over(vec4(0.0, 0.0, 0.0, k), picture(pos))` gives black with alpha `k` there, which darkens the game by exactly as much
as it darkens the UI's own pixels.

### 3. `src/core/effects/builtins.ts`
Four constants made with `defineEffect`. Defaults are starting values, to be tuned by eye.

| Export | Params | margin | animated |
|---|---|---|---|
| `crt` | `scanlines: 0.25, glow: 0.4, corners: 0.35` | 0 | no |
| `glow` | `strength: 1, radius: 5` | `p => Number(p.radius) + 1` | no |
| `wave` | `amplitude: 2, waveLength: 48, speed: 0.5` | `p => Math.abs(Number(p.amplitude))` | yes |
| `dissolve` | `progress: 0, edge: 0.15, edgeColor: '#ffb333'` | 0 | no |

`radius`, `amplitude` and `waveLength` are font pixels; `speed` is waves per second; the rest are 0 to 1 (`strength` may go higher).
```glsl
// crt
vec4 effect(vec2 pos) {
  float period = u_scale < 2.0 ? 2.0 : 1.0;
  float line = scanlines * (0.5 - 0.5 * sin(6.2831853 * pos.y / period));
  vec2 q = pos / u_size * 2.0 - 1.0;
  float corner = corners * smoothstep(0.4, 1.1, dot(q, q) * 0.5);
  float dark = 1.0 - (1.0 - line) * (1.0 - corner);
  vec4 lit = screen(picture(pos), halo(pos, 2.0) * glow);
  return over(vec4(0.0, 0.0, 0.0, dark), lit);
}
// glow
vec4 effect(vec2 pos) { return screen(picture(pos), min(halo(pos, radius) * strength, 1.0)); }
// wave
vec4 effect(vec2 pos) {
  float phase = floor(pos.y) / waveLength - u_time * speed;
  return picture(pos + vec2(floor(amplitude * sin(6.2831853 * phase) + 0.5), 0.0));
}
// dissolve
vec4 effect(vec2 pos) {
  float n = random(pos);
  if (n < progress) return vec4(0.0);
  vec4 c = picture(pos);
  float width = edge * 4.0 * progress * (1.0 - progress);
  return n < progress + width ? mix(c, premultiply(edgeColor) * c.a, edgeColor.a) : c;
}
```
- `sin`, not `cos`, in the CRT: at 2x the two pixel rows of a font pixel sit at 0.25 and 0.75, where `cos` is 0 for both
  and the scanlines vanish. At 1x a line needs two font pixels, hence `period`.
- Dissolve is exactly the untouched picture at 0 and empty at 1.

### 4. `src/core/effects/attachments.ts`
Pure bookkeeping, no GL.
```ts
export interface CellRect { readonly x: number; readonly y: number; readonly cols: number; readonly rows: number }
export type EffectTarget = "screen" | { readonly layer: Layer } | CellRect;
export interface EffectHandle {
  readonly params: EffectParams;
  enabled: boolean;                      // default true
  set(params: EffectParams): void;       // changes only the given ones
  remove(): void;                        // safe to call twice
}
export interface Attachment {
  readonly def: EffectDef; readonly target: EffectTarget; readonly handle: EffectHandle;
  startedAt: number | null;              // ms, set by the first draw
}
export interface Attachments {
  add(def: EffectDef, target: EffectTarget, params?: EffectParams): EffectHandle;
  forLayer(layer: Layer): readonly Attachment[];
  regions(): readonly Attachment[];
  screen(): readonly Attachment[];
  dropMissing(layers: readonly Layer[]): void;
  clear(): void;
}
export function createAttachments(changed: () => void): Attachments;
```
- One array in the order added. `forLayer`, `regions` and `screen` return only enabled ones, in that order.
- `add`: params are `mergeParams(def, def.params ?? {}, params ?? {})`. For a rectangle, copy it with every number floored;
  throw `RangeError` if one is not finite. Call `changed()`.
- `set`: `mergeParams`; if the same object comes back, do nothing; otherwise store it and call `changed()`.
- `enabled`: setting the same value does nothing; otherwise `changed()`.
- `remove`: take it out and call `changed()`. Afterwards `set`, `enabled` and `remove` do nothing visible.
- `dropMissing`: remove attachments whose layer is not in `layers`, without calling `changed()`. `clear`: remove all, likewise.

### 5. `src/core/render/geometry.ts`
Add `export function padRect(rect: PixelRect, by: number): PixelRect`: `x - by`, `y - by`, `width + 2 * by`, `height + 2 * by`.
A region's rectangle is `layerRect({ ...rect, offsetX: 0, offsetY: 0 }, grid)`.

### 6. `src/core/render/targets.ts`
```ts
export interface DrawTarget {
  framebuffer: WebGLFramebuffer | null;  // null: the canvas
  x: number; y: number;                  // where its top left is, in canvas device pixels, y down
  width: number; height: number;
}
export interface PictureTarget extends DrawTarget { framebuffer: WebGLFramebuffer; texture: WebGLTexture }
export interface TargetPool {
  acquire(x: number, y: number, width: number, height: number): PictureTarget | null;
  release(target: PictureTarget): void;
  endFrame(): void;
  destroy(): void;
}
export function createTargetPool(gl: WebGL2RenderingContext): TargetPool;
```
- `DrawTarget` moves here from `renderer.ts` and gains `x` and `y`.
- `acquire`: reuse a free target of exactly this size, with its `x` and `y` replaced. Otherwise make one: an `RGBA8` texture
  with `texStorage2D`, one level, `NEAREST`, `CLAMP_TO_EDGE`, attached to a new framebuffer. Bind the texture on unit 3, then
  go back to `gl.activeTexture(gl.TEXTURE0)`, because `textures.ts` relies on unit 0. Its content is undefined: the caller
  clears or covers it. Return null when a side is below 1 or over `MAX_TEXTURE_SIZE` (read once).
- `release`: mark it free. `endFrame`: delete every target not acquired since the previous `endFrame`. `destroy`: delete all.

### 7. `src/core/render/effectPasses.ts`
```ts
export interface PassInput {
  insetX: number; insetY: number;        // device pixels
  scale: number;                         // grid.scale
  fontWidth: number; fontHeight: number; // u_size
  cells: WebGLTexture | null; lookup: WebGLTexture | null; sheet: WebGLTexture | null;
  time: number;                          // the frame's time in ms
}
export interface EffectPasses {
  compile(def: EffectDef): void;
  run(source: PictureTarget, chain: readonly Attachment[], input: PassInput): PictureTarget;
  copy(source: PictureTarget, target: DrawTarget, opacity: number, blend: boolean, scissor: PixelRect | null): void;
  destroy(): void;
}
export function createEffectPasses(gl: WebGL2RenderingContext, pool: TargetPool): EffectPasses;
```
- **Programs:** a `Map<string, { program, locations } | null>` keyed by `effectFragment(def)`, so equal definitions share one
  and reopening a window doesn't compile again. Programs live until `destroy`. Vertex shader: `GRID_VERTEX`. Compile the copy
  program at creation.
- `compile`: `createProgram` for a source not in the map. It throws on a GLSL error; rethrow with the effect's name in front.
  When it returns null (lost context), store nothing.
- **An empty cells texture:** 1x1 `RGBA32UI`, all zero, bound whenever `input.cells` is null, so `cellAt` gives 0.
- **`run`** takes ownership of `source` and returns the target holding the result; the caller releases that. For each attachment:
  1. Get its program. If missing, `compile` in a `try`; on an error `console.error` once and store null. No program: skip it.
  2. `next = pool.acquire(source.x, source.y, source.width, source.height)`. If null, skip it.
  3. Bind `next.framebuffer`, viewport `0, 0, width, height`, scissor off, **blend off** (each pass replaces the picture, so
     alpha is never applied twice).
  4. Units: cells 0, lookup 1, sheet 2, `source.texture` 3. Set every sampler uniform that exists to its unit, always:
     samplers of different types left on the same unit make the draw fail.
  5. `u_rect = 0, 0, width, height`, `u_target = width, height`, then `u_inset`, `u_scale`, `u_size`. If `startedAt` is null,
     set it to `input.time`. `u_time = (input.time - startedAt) / 1000`. Set each param with `uniform1f` to `uniform4fv`
     from `uniformValue`. A location is null when the shader doesn't use the uniform; that is fine.
  6. `drawArrays(TRIANGLE_STRIP, 0, 4)`, release `source`, and `source = next`.
  - Finish with `activeTexture(TEXTURE0)`.
- **`copy`**: bind the target's framebuffer, viewport its full size. Scissor from `scissor` (canvas pixels: subtract `target.x`,
  `target.y`, then flip y with `target.height - y - height`), or off when null. Blend on with
  `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)` or off. `u_origin` and `u_rect` from `source.x - target.x`, `source.y - target.y` and
  the source's size. Texture on unit 3. Draw, then `activeTexture(TEXTURE0)`.

### 8. `src/core/render/renderer.ts`
**Interface.** Add to `Renderer`:
```ts
addEffect(effect: EffectDef, target?: EffectTarget, params?: EffectParams): EffectHandle; // default "screen"
effectsEnabled: boolean; // default true
```
- Keep `attachments = createAttachments(requestDraw)` **outside** the GL resources, so effects survive a lost context.
- `addEffect`: throw `Error` if the target is a layer that is not in `layers.layers`. Then `passes.compile(effect)` unless the
  context is lost, so a GLSL error throws at the call and nothing is attached. Then `attachments.add`.
- `effectsEnabled`: setting a new value calls `requestDraw()`. When false, treat all three lists as empty.

**`buildGl()`**, at creation and on `webglcontextrestored`: also create `pool = createTargetPool(gl)` and
`passes = createEffectPasses(gl, pool)`. On restore the old objects are dead, so replace them without calling `destroy`.
Effect programs compile again at their next draw.

**`drawGrid(target: DrawTarget, layer: Layer, opacity: number)`** changes:
- It sets the viewport to `0, 0, target.width, target.height` itself.
- `r = layerRect(layer...)`. `u_rect` and `u_origin` use `r.x - target.x` and `r.y - target.y`. `u_target` and
  `u_targetHeight` come from the target. `u_opacity` is the new argument, not `layer.opacity`.
- It does not touch blend or scissor; the caller sets them.
- After `passes` has run, the grid program and its texture units are no longer bound, so bind all of them on every call.

**`draw(time)`**, replacing the old body after its early returns:
1. `syncAtlas`, then `attachments.dropMissing(layers.layers)`. Read `regions` and `screen`. `animating = false`.
2. `canvasTarget = { framebuffer: null, x: 0, y: 0, width, height }`. If `regions` or `screen` is not empty, `scene =
   pool.acquire(0, 0, width, height)`, otherwise null. `main = scene ?? canvasTarget`. If the acquire failed, skip steps 5 and 6.
3. Scissor off, then clear the canvas to `0,0,0,0`, and `scene` too if there is one.
4. For each layer back to front, skipping hidden ones and `opacity <= 0`:
   - `chain = attachments.forLayer(layer)`; `pad` = the sum of `effectMargin` over the chain, times `grid.scale`;
     `rect = padRect(layerRect(...), pad)`. Skip the layer if `rect` doesn't overlap `gridRect`.
   - `own = chain.length > 0 ? pool.acquire(rect.x, rect.y, rect.width, rect.height) : null`. If a chain exists but `own` is
     null, `console.error` once per layer; the layer is then drawn without effects.
   - **Without `own`:** set scissor to `gridRect` (y flipped), blend on with `ONE, ONE_MINUS_SRC_ALPHA`, bind
     `main.framebuffer`, `drawGrid(main, layer, layer.opacity)`. Set this state for every layer, because an effect on the
     layer before it will have changed it.
   - **With `own`:** bind `own.framebuffer`, scissor off, clear to `0,0,0,0`, blend on, `drawGrid(own, layer, 1)`. Then
     `result = passes.run(own, chain, { insetX: pad, insetY: pad, scale, fontWidth: cols * 9, fontHeight: rows * 16,
     cells: textures.syncCells(layer.buffer), ... })`, `passes.copy(result, main, layer.opacity, true, gridRect)`, and
     release `result`. Opacity is applied once, here. The scissor keeps margins out of the leftover strip.
     `animating ||= chain.some(a => a.def.animated)`.
5. **Regions**, in order: `rect` from `layerRect` (step 5 above), skipped when it doesn't overlap `gridRect`. `own = pool.acquire(rect)`; if
   null, skip. `passes.copy(scene, own, 1, false, null)`, `run` with inset 0 and the region's size, then
   `passes.copy(result, scene, 1, false, gridRect)`: blend is **off**, since the result replaces that part of the scene.
   Release `result`. The margin is not used: a region's effect stops at its edge. `cells` is null.
6. **Screen:** `result = screen.length > 0 ? passes.run(scene, screen, { insetX: grid.left, insetY: grid.top, scale, fontWidth:
   grid.cols * 9, fontHeight: grid.rows * 16, cells: null, ... }) : scene`. Then `passes.copy(result, canvasTarget, 1, false,
   null)`: **no scissor**, so scanlines and darkness also cover the leftover strip. Release `result`.
7. `pool.endFrame()`, `textures.prune(...)` as before. If `animating`, or a drawn region or screen effect is animated, call
   `requestDraw()`. A task requested in its own phase runs in the next frame, so this gives one draw per frame, and it
   stops by itself when the effect is removed, disabled or hidden.

**`destroy`** also calls `attachments.clear()`, `passes.destroy()` and `pool.destroy()`, before `loseContext()`. Afterwards
`addEffect` returns a handle that does nothing, and handles already given out do nothing.

### 9. `src/core/index.ts`
Export `defineEffect`, `crt`, `glow`, `wave`, `dissolve` and the types `EffectDef`, `EffectParams`, `EffectValue`, `EffectTarget`,
`EffectHandle`, `CellRect`.

### 10. The shader check: `demo/shader-check/index.html` and `main.ts`
Vitest runs in Node, which has no WebGL, so nothing there can compile GLSL. This page runs the real renderer in a real
browser and reads the pixels back. It imports the library as the demo does and has no React.
- A `<div>` of 440x230 CSS pixels, scale 2. At a device pixel ratio of 1 that is a 24x7 grid with a strip of 4 px left and
  right and 3 px top and bottom. One layer with an opaque box holding bright text, transparent around it.
- `pixels()`: `renderer.drawNow()`, then in the same task bind framebuffer null and `readPixels` the canvas. Later the canvas
  is empty.
- Checks, each `{ name, ok, detail }`; an exception makes that check fail:
  1. A pass-through effect (`return picture(pos);`) on the layer, on a region, and on the screen each give exactly the
     picture without effects. Repeat for the layer at opacity 0.5, allowing a difference of 1 per channel.
  2. Each ready-made effect on each kind of target: no throw, `gl.getError()` is 0, no channel is above its alpha, and the
     picture differs from the plain one (`dissolve` at 0.5).
  3. `dissolve` at 0 equals the plain picture; at 1 the layer is fully transparent.
  4. A screen effect returning `over(vec4(0.0, 0.0, 0.0, 0.5), picture(pos))` gives alpha 127 or 128 in an empty cell **and** in the
     strip. The same effect on a region changes nothing outside it.
  5. `glow` on the layer lights pixels outside its box; none are in the strip.
  6. `cellAt` on a layer: an effect that paints white where `cellAt(pos).r != 0u` hits the right cell.
  7. Broken GLSL throws from `addEffect`, with the effect's name in the message, and the picture stays as it was.
  8. `wave` keeps asking for frames (a counting scheduler, as in `RendererDemo`); after `remove()` it stops.
  9. Lose and restore the context with an effect attached: the picture is the same as before.
- Put the results in the page as text, and `fetch('/__shader-check', { method: 'POST', body })` with the results and one PNG
  (`canvas.toDataURL()` straight after `drawNow()`) per ready-made effect. Ignore a failed fetch, so the page also works
  opened by hand at `/shader-check/`.

### 11. `scripts/shader-check.mjs`, and `"check:shaders": "node scripts/shader-check.mjs"` in `package.json`
No new dependency: it uses Vite and an installed Chromium.
- Browser: `process.env.CHROME_PATH`, else the first that exists of the newest
  `~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`, then `google-chrome`, `chromium`, `chromium-browser` on the `PATH`. None:
  say so and exit 2.
- `createServer` with `vite.config.ts`, host `127.0.0.1`, port 0, and an inline plugin whose `configureServer` handles the POST.
- Start the browser with `--headless=new --no-sandbox --no-first-run --enable-unsafe-swiftshader
  --force-device-scale-factor=1 --user-data-dir=<new temp dir>` and the page's URL.
- On the POST: write the PNGs to `.cache/shader-check/`, print one line per check, exit 0 if all passed, otherwise 1. After 60 s
  without a POST: exit 1. Always kill the browser it started, close the server and delete the temp dir.
- It is not part of `npm test` or `prepare`, because a machine may have no browser. **Run it at the end of this plan, look at the
  PNGs, and run it again after any later change to `src/core/render/` or `src/core/effects/`.** The README's command list says so.

### 12. `demo/EffectsDemo.tsx`, shown by `demo/App.tsx` for `?effects`
Same frame as `RendererDemo`: one `useEffect`, `destroy()` in the cleanup, a striped background standing in for the game. Two
overlapping windows and some text. Plain HTML controls: CRT, glow and wave on or off; each on the screen, one window or a
rectangle; a slider for each number setting; a dissolve button that runs `progress` 0 to 1 and back with the animator's `play()`;
the `effectsEnabled` switch; the frame count.

### 13. `DOCUMENTATION.md` and `README.md`
See below.

## Public API / Documentation Changes
All new, in **2.3 Rendering and effects**:
- `renderer.addEffect`, the three targets, the order (each layer's effects, then regions, then the screen; within one target in the
  order added), `EffectHandle`, `effectsEnabled`.
- The four ready-made effects with every setting, default and range.
- Writing an effect: `effect(vec2 pos)` with `pos` in font pixels from the target's top left (fractional; `floor(pos)` is one font
  pixel); premultiplied colours in and out; each helper (`picture`, `cellAt`, `over`, `screen`, `random`, `halo`, plus `unpackColour`
  and `premultiply`); the uniforms `u_size`, `u_scale`, `u_time`; settings as uniforms; `margin` and `animated`. One full example.
- The limits: UI only; clicks use the undistorted cells; `cellAt` is 0 except on a layer; margins only on layers; errors throw from
  `addEffect`; an effect goes away with its layer; reduced motion is the host's choice through `effectsEnabled`.
- `README.md`: `npm run check:shaders`.

## Compatibility
None needed. `Renderer` only gains members, and nothing changes until an effect is added.

## Tests
- **`effect.test.ts`**: each `EffectValue` kind converts; `'#ff000080'` gives `[1, 0, 0, 128 / 255]`; bad names, a reserved name, a missing
  `effect` function, NaN and a 5-long array throw. `mergeParams`: unknown key and changed length throw, equal values return the same
  object, `undefined` is skipped, the defaults are never changed. `effectMargin`: number, function, negative, NaN, over 64.
  `effectFragment`: starts with `#version 300 es`, declares each type, and `#line 1` comes just before the author's code.
- **`builtins.test.ts`**: the four pass `defineEffect`; glow's and wave's margins follow their settings; only wave is animated.
- **`attachments.test.ts`**: order kept; disabled ones left out; `changed` fires once per real change and not for equal values; `remove`
  twice; `dropMissing` drops only missing layers and is silent; region numbers floored; NaN throws.
- **`geometry.test.ts`**: `padRect` with 0 and with a positive number.
- **`targets.test.ts`** (a fake `gl` as in `textures.test.ts`): a released target of the same size is reused with the new position; another
  size makes a new one; two held at once are different; unused ones are deleted at `endFrame`; oversized and zero sizes give null; the
  active texture unit ends at 0.
- **`npm run check:shaders`** covers the GLSL, `effectPasses.ts` and the renderer's draw path.

## Edge Cases & Notes
- The canvas is cleared by the browser after each frame, so an effect always redraws the whole picture. There is no partial redraw.
- A window growing during its open animation makes a new texture each time its size changes. That is a few per opening.
- Cost: glow and CRT read 32 pixels per pixel. A still screen costs nothing, but `wave` with a full-screen CRT runs both each frame.
- A half-see-through window gets its effect first and its opacity after, so glow fades with it.
- A dissolved window still takes clicks until its owner closes it.
- `glow` lights only bright pixels, so a dark panel gives no halo.
- An effect on a hidden layer costs nothing and asks for no frames.
- Two effects on one layer add their margins, since the second can move what the first spilled.
- **For the react-layer plan:** the `effects` prop should create handles after the layer exists, use `set` when only settings change, and
  not call `remove` for a layer already gone (it is harmless if it does).
- **For animation:** `play()` drives `handle.set({ progress })` in `"update"`, and the draw follows in the same frame.

## Testing Notes
Run `npm run check:shaders` first, then open the demo with `?effects`:
1. CRT on the screen: thin lines and darker corners over the UI **and** the background, with no bend. Try scale 1, 2 and 3.
2. Glow on one window: bright text glows softly, a little beyond the window's edge if it is near. Text itself stays sharp.
3. Wave on one window: letters shift in whole font pixels and never blur.
4. Dissolve: the window breaks up into font pixels with an amber edge and is completely gone at the end.
5. Turn everything but wave off, then wave off: the frame count must stop.
6. Move a window with an effect on: the effect moves with it. Clicks in later demos should still land on the undistorted cells.
7. Tune the default strengths by eye and say which to change.
