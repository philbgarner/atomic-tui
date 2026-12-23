## Feature: Demo host
## Complexity: Moderate
## Recommended Model: sonnet

## Description
A page that runs this library over the dc-edit runtime: the game fills the window, with a frame, a health bar, a log and a
menu floating on top. It proves the two stay separate: the runtime is a built file read from disk by the dev server, and no
game code is imported or committed.

## Decided
- The game fills the window at the biggest whole scale, with the HUD floating on top of it. No side panel.
- A one-cell frame is drawn around the game (5x, 1600x1000 on a full 1920x1080 window), covering less than a cell of the picture on
  each axis. The HUD floats inside the frame, and outside it is black. Every game pixel stays sharp.
- On screens with no spare cell for the frame, such as 1920x1200, the game keeps its biggest scale. The frame sits on its edges and
  hides about 13 to 19 of its 200 rows.
- Phil exports a small level from the editor with a monster, a trap and a chest.
- It shows the framed view, a health bar, a log, a menu, a game-over dialog, and a small Options dialog with a CRT checkbox and a
  text size slider.
- The game pauses while a menu or dialog is open. Escape opens the menu. It runs only with `npm run dev` and is never published.

Technical decisions:
- The dev server serves the runtime and level from their own places on disk. Nothing is copied, so nothing goes stale or gets committed.
  The dc-edit repo is private and its bundle contains its tile art.
- The runtime loads as a `<script>` (IIFE). An `import()` would let Vite try to process it.
- The runtime keeps its built-in keys. Input already stops the keys the UI uses, so `keys: false` and `act()` aren't needed.

## Affected Files
New:
- `vite.game.ts`: dev server plugin that serves the game files
- `demo/host/placement.ts`, `placement.test.ts`: where the game and frame go, pure
- `demo/host/gameState.ts`, `gameState.test.ts`: runtime events to HUD state, pure
- `demo/host/loadGame.ts`: loads the script and starts the game
- `demo/host/usePlacement.ts`, `demo/host/useGame.ts`: hooks
- `demo/host/GameView.tsx`: the element the game's canvas goes in
- `demo/host/Hud.tsx`: everything drawn with this library
- `demo/HostDemo.tsx`: the page

Changed: `vite.config.ts`, `tsconfig.node.json`, `.gitignore`, `demo/App.tsx`, `README.md`.

## Run Order
Built last: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects, 7 react-layer, 8 input,
9 windows-and-text, 10 menus-and-buttons, 11 hud-pieces, 12 form-inputs, **13 demo-host**.

It uses these, checked against plans 9-12 (if the built names differ, use the built ones):

| From | Used |
|---|---|
| 9 | `createLog()` gives a `MessageLog`; `log.add(text, { color? })`; `<Log log={log} />`; `<Text>`, which wraps |
| 10 | `<Button onClick>`; `<Menu open items onSelect(id) onClose>`, which calls `onSelect` **and then** `onClose`; `<Dialog open title onClose>` with children. A dialog without `onClose` has no close button and ignores Escape |
| 11 | `<Bar value max label>` |
| 12 | `<Checkbox value onChange>CRT effect</Checkbox>`; `<Slider value min max step onChange onCommit>` |

From plans 6-8: `crt`; `TuiRoot` (`ref`, `scale`, `minCols`, `minRows`, `effects`), `Stack`, `Column`, `Row`, `Draw`, `useTheme`, `Tui`; `useShortcut`.

## Implementation Steps

### 1. `vite.game.ts`, `vite.config.ts`, `tsconfig.node.json`, `.gitignore`
```ts
export interface GameFiles { runtime: string; level: string; example: string }   // absolute paths
export function gameFiles(env: Record<string, string>, repoRoot: string): GameFiles
export function gamePlugin(files: GameFiles): Plugin
```
- `gameFiles`: each is `path.resolve(repoRoot, value)`:
  - `runtime`: `env.GAME_RUNTIME`, else `../roguelike-dc-edit/dist-runtime/Roguelike-runtime.iife.js`
  - `level`: `env.GAME_LEVEL`, else `demo/game/level.json`
  - `example`: `env.GAME_EXAMPLE`, else `../roguelike-dc-edit/examples/dungeon.json`
- `gamePlugin`: `name: 'demo-game-files'`, `apply: 'serve'`. In `configureServer`, `server.middlewares.use((req, res, next) => ...)`, added
  directly, not in a returned function, so it runs before Vite's page fallback. Take the path of `req.url` without its query.
  - `/game/runtime.js`, `/game/level.json`, `/game/example.json`: `readFile` the matching file on every request. Send it with `Cache-Control: no-store` and
    `Content-Type` `text/javascript; charset=utf-8` or `application/json; charset=utf-8`. Without the charset, dashes in the game's log turn to rubbish.
  - If reading fails: status 404 and the path as plain text. Never call `next()` for these three, or Vite may answer with the page's HTML.
  - Anything else: `next()`.
- `vite.config.ts`: `defineConfig(({ mode }) => ...)`. Get `env` with `loadEnv(mode, <demo folder>, 'GAME_')` and add `gamePlugin(gameFiles(env, <repo root>))` to
  `plugins`. Keep everything else.
- `tsconfig.node.json`: add `vite.game.ts` to `include`.
- `.gitignore`: add `demo/game/` and `demo/.env.local`.

### 2. `demo/host/placement.ts`
Pure. `GridMetrics` comes from `atomic-tui`. All results in device pixels, except the frame, which is in grid cells.
```ts
export const GAME_WIDTH = 320
export const GAME_HEIGHT = 200
export interface GamePlacement {
  scale: number                 // device pixels per game pixel, whole
  x: number; y: number          // the game's top left on the page
  frame: { x: number; y: number; cols: number; rows: number }       // in cells, border included
  clip: { left: number; top: number; right: number; bottom: number } // edges on the page; the game is only shown inside
}
export function placeGame(grid: GridMetrics, deviceWidth: number, deviceHeight: number): GamePlacement | null
export function samePlacement(a: GamePlacement | null, b: GamePlacement | null): boolean
```
With `cw = 9 * grid.scale` and `ch = 16 * grid.scale`:
1. `scale = Math.floor(Math.min(deviceWidth / 320, deviceHeight / 200))`. Return null if it is below 1, or `grid.cols < 3`, or `grid.rows < 3`.
2. `frame.cols = Math.min(Math.floor(320 * scale / cw) + 2, grid.cols)`; `frame.rows` the same with 200, `ch` and `grid.rows`.
3. `frame.x = Math.floor((grid.cols - frame.cols) / 2)`; `frame.y` the same with rows.
4. The hole: `holeX = grid.left + (frame.x + 1) * cw`, `holeW = (frame.cols - 2) * cw`; `holeY`, `holeH` the same with `grid.top` and `ch`.
5. `x = holeX + Math.floor((holeW - 320 * scale) / 2)`; `y = holeY + Math.floor((holeH - 200 * scale) / 2)`.
6. `clip`: the hole made bigger by half a cell on every side, `Math.floor(cw / 2)` and `Math.floor(ch / 2)`. Its edge is then under the opaque frame, and
   nothing of the game shows outside the frame.

`samePlacement`: every field equal; two nulls are equal.

Results at the default text size with the minimum of step 9 (computed while planning):

| Window, CSS px | Ratio | Text px | Grid | Game | `x`, `y` | Frame | Game px hidden, total w x h |
|---|---|---|---|---|---|---|---|
| 1920x1080 | 1 | 2 | 106x33 | 5x, 1600x1000 | 160, 40 | 90x33 at 8,0 | 3.2 x 1.6 |
| 1920x945 (with browser bars) | 1 | 2 | 106x29 | 4x, 1280x800 | 311, 72 | 73x27 at 16,1 | 0.5 x 0 |
| 1366x768 | 1 | 2 | 75x24 | 3x, 960x600 | 203, 84 | 55x20 at 10,2 | 2 x 8 |
| 2560x1440 | 1 | 2 | 142x45 | 7x, 2240x1400 | 160, 20 | 126x45 at 8,0 | 1.1 x 3.4 |
| 1536x864 (1080p at 125%) | 1.25 | 3 | 71x22 | 5x, 1600x1000 | 159, 40 | 61x22 at 5,0 | 1.4 x 8 |
| 2560x1440 (4K at 150%) | 1.5 | 3 | 142x45 | 10x, 3200x2000 | 320, 80 | 120x43 at 11,1 | 1.4 x 3.2 |
| **No spare cell:** 1920x1200 | 1 | 2 | 106x37 | 6x, 1920x1200 | 0, 0 | 106x37 at 0,0 | 8 x 13.3 |
| 1366x633 | 1 | 2 | 75x19 | 3x, 960x600 | 203, 16 | 55x19 at 10,0 | 2 x 18.7 |
| 1440x900 | 2 | 4 | 80x28 | 9x, 2880x1800 | 0, 0 | 80x28 at 0,0 | 8 x 15.1 |

### 3. `demo/host/gameState.ts`
```ts
export interface GameState { hp: number; maxHp: number; level: string; over: boolean }
export const NO_GAME: GameState                      // 0, 0, '', false
export type GameEvent =
  | { type: 'hp'; hp: number; maxHp: number }
  | { type: 'level'; name: string }
  | { type: 'over' }
export function nextGameState(state: GameState, event: GameEvent): GameState
export type LogTone = 'text' | 'textDim' | 'good' | 'warning' | 'danger' | 'info'   // keys of ThemeColors
export function logTone(kind: string): LogTone
```
- `hp` sets both numbers. `level` sets the name and `over: false`. `over` sets `over: true`. When nothing changes, return the same object.
- `logTone`: `damage` → `danger`; `monster` → `good`; `alert`, `engage`, `combat_initiative` → `warning`; `loot` → `info`; `combat`, `state`, `move`, `trigger` →
  `textDim`; anything else → `text`.

### 4. `demo/host/loadGame.ts`
The only file that knows the runtime. Its types are written here, for just what is used.
```ts
export interface GameApi {
  pause(): void; resume(): void; restart(): Promise<void>; destroy(): void
  getState(): { hp: number; maxHp: number; dead: boolean; levelName: string | null }
}
interface RuntimeEvents {
  hp: { hp: number; maxHp: number }
  levelchange: { name: string }
  log: { kind: string; text: string }
  partyremoved: object
  error: { error: unknown }
}
interface Runtime {
  load(source: unknown, options: { canvas: HTMLCanvasElement; sound: boolean;
    on: { [K in keyof RuntimeEvents]?: (event: RuntimeEvents[K]) => void } }): Promise<GameApi>
}
export interface StartedGame { game: GameApi; usedExample: boolean }
export function startGame(canvas: HTMLCanvasElement, onEvent: (event: GameEvent) => void,
  onLog: (kind: string, text: string) => void): Promise<StartedGame>
```
- **Script:** a module-level promise, so StrictMode adds it once. Append `<script src="/game/runtime.js">` to `document.head`. On `load`, resolve with
  `(window as { Roguelike?: Runtime }).Roguelike`. On `error`, or if that is undefined: clear the promise, so a later try works, and reject with
  `Error('The game runtime is missing. In the dc-edit repo run: npm run build:runtime')`.
- **Level:** `fetch('/game/level.json')`; if not `ok`, fetch `/game/example.json` and set `usedExample`. If that isn't `ok` either, reject with
  `Error('No level found. Save one as demo/game/level.json')`. Pass the parsed JSON to `load`.
- **`load`:** `sound: false`, handlers in `on` so the first events aren't missed. `hp` and `levelchange` go to `onEvent`, `log` to `onLog`, `error` to `onLog('damage', ...)`.
  `partyremoved` sends `{ type: 'over' }` only if the game is dead; keep the `GameApi` in a variable for that.
- After loading send one `hp` event from `getState()`: the runtime sends none at the start.

### 5. `demo/host/usePlacement.ts`
`export function usePlacement(tui: Tui | null): GamePlacement | null`
- State holds the placement; replace it only if `samePlacement` is false.
- An effect on `[tui]`: without a `tui`, set null. Otherwise `update` reads `tui.renderer.grid` and `tui.renderer.canvas.width` / `.height` and calls `placeGame`. Run it
  once, from `tui.renderer.onGridChange`, and one `requestAnimationFrame` after every window `resize`. The last catches a change of zoom that leaves the
  grid the same; at the `resize` event itself the canvas still has its old size. Clean up all three.

### 6. `demo/host/useGame.ts`
```ts
export interface GameHandle {
  state: GameState; log: MessageLog
  status: 'loading' | 'playing' | 'failed'; message: string
  game: GameApi | null
}
export function useGame(holder: RefObject<HTMLElement | null>, colors: ThemeColors): GameHandle
```
- One effect, run once. It makes a **new** `<canvas width=320 height=200>`, appends it to `holder.current` and calls `startGame`.
- `load` can't be cancelled: keep a `cancelled` flag. Cleanup sets it, destroys the game if there is one, and removes the canvas. If the promise resolves later, destroy the game at
  once. Ignore every event and error after `cancelled`.
- Log lines: `log.add(text, { color: colors[logTone(kind)] })`.
- With `usedExample`, add a `warning` line: `No level at demo/game/level.json, so this is the example level. Nothing in it can hurt you.`
- On an error: `status: 'failed'` with its message.

### 7. `demo/host/GameView.tsx`
`export function GameView(props: { placement: GamePlacement | null; ref: Ref<HTMLDivElement> }): ReactNode`
- One `<div>`: `position: absolute; inset: 0; touch-action: none`, and `visibility: hidden` while `placement` is null. It is black because the page is.
- A layout effect writes styles. With `d = window.devicePixelRatio`:
  - on the div: `clip-path: inset(top right bottom left)` in CSS pixels: `clip.top / d`, `innerWidth - clip.right / d`, `innerHeight - clip.bottom / d`, `clip.left / d`;
  - CSS variable `--game` on the div: `translate(${x / d}px, ${y / d}px) scale(${scale / d})`.
- The canvas gets, when `useGame` makes it: `position: absolute; left: 0; top: 0; width: 320px; height: 200px; image-rendering: pixelated;
  transform-origin: 0 0; transform: var(--game)`.
- **Use the transform; don't set the canvas's CSS width and height.** With sizes, 200-841 of the 64,000 game pixels came out uneven at zoom 110% and 150%. With the
  transform and the clip there were none at 110%, 125%, 150% and 200% (Chromium). Clicks and `hoverAt` land correctly through it.

### 8. `demo/host/Hud.tsx`
```ts
export interface HudProps {
  placement: GamePlacement; handle: GameHandle
  crt: boolean; onCrt(on: boolean): void
  textSize: number; onTextSize(size: number): void
}
export function Hud(props: HudProps): ReactNode
```
- **Frame:** a `<Draw>` with `x`, `y`, `width`, `height` from `placement.frame`. It draws a single-line box with `painter.box` in `border` on an **opaque** `surface`
  background, without filling the inside, and the level's name in `title` at the top left: `┌─ Level 1 ───┐`. `Draw` doesn't cover its empty cells, so
  the game gets clicks there. Memoise the `draw` function on the size, name and theme.
- **HUD:** a `<Stack>` over the inside (`frame.x + 1`, `frame.y + 1`, two less each way) with:
  - `<Bar at="top-left" width={24} passThrough>` with `HP`, only while playing;
  - `<Button at="top-right">Menu</Button>`, which opens the menu;
  - `<Log at="bottom-left" passThrough>`, `width="60%"`, `maxWidth={60}`, `height={5}`, on a `surface` background at about 80% opacity, so it reads over bright walls;
  - while `loading`, `Loading...` in the centre; when `failed`, the message there, wrapped, 40 wide, in `danger`.
- **One screen at a time:** `const [screen, setScreen] = useState<'none' | 'menu' | 'options'>('none')`; `shown = state.over ? 'over' : screen`.
- **Menu:** items `resume` Resume, `options` Options..., `restart` Restart (disabled without a game). Its `onClose` (also an outside click or Escape) is
  `setScreen((s) => (s === 'menu' ? 'none' : s))`. A plain `setScreen('none')` would undo Options, because `onClose` runs right after `onSelect`.
- **Options** (`Dialog`): `Checkbox` "CRT effect"; a `Label` "Text size" with a `Slider`, 1 to 3, step 1; a `Close` button. `Hud` keeps a draft value for the slider
  (`onChange` sets it) and calls `onTextSize` only from `onCommit`. Text size moves the slider itself, so applying it during a drag would put the pointer over
  another value and flip the size back and forth. Closing it gives `'none'`.
- **Game over** (`Dialog`): `You died.` and a `Try again` button. Give it no `onClose`, so Escape doesn't close it.
- **Restart** and **Try again**: `setScreen('none')`, then `game.restart()`. The `levelchange` it causes clears `over`. Report a rejection in the log.
- `useShortcut('Escape', () => setScreen('menu'))`, without `whileModal`: with something open, Escape closes that instead.
- **Pause:** an effect on `[game, shown]`: `shown === 'none' ? game.resume() : game.pause()`.

### 9. `demo/HostDemo.tsx`, `demo/App.tsx`
- `HostDemo`: state `tui` (set by `<TuiRoot ref={setTui}>`), `crt` (false) and `textSize` (2). `const placement = usePlacement(tui)`.
- It renders `<GameView>` first and `<TuiRoot>` after it, so the UI is on top. They are siblings: elements inside `TuiRoot` are never shown.
- `<TuiRoot scale={textSize} minCols={60} minRows={18} effects={crt ? CRT_ON : CRT_OFF}>`, with `CRT_ON = [crt]` and `CRT_OFF = []` made outside the component. `<Hud>` in it once
  `placement` isn't null.
- `App.tsx`: shown with `?host`, in `StrictMode`. The other pages stay.

### 10. `README.md`
A short "Demo with a game" section: `npm run build:runtime` in the dc-edit repo, where to save the level, the three `GAME_*` names for `demo/.env.local`, and `?host`.

## The level Phil exports
In the dc-edit editor choose **File > Export for game** and save the file as **`demo/game/level.json`** in this repo. That folder is git-ignored. To keep it
elsewhere, put `GAME_LEVEL=/path/to/file.game.json` in `demo/.env.local`.

It needs:
- **Player start**, HP 20 (the default).
- **A monster** a few cells away in sight: hostile, behaviour `chase`, hit dice about `2`, damage about `1d4`. It feeds the log and the bar.
- **A trap that hurts:** Spikes, not hidden, not linked, re-arm `always`, damage about `1d4`. An unlinked one goes off when the party steps on it. Re-arming
  lets you die on purpose, to see game over.
- **A chest**, unlocked, with some gold. It feeds the log.
- **The built-in textures.** The demo loads no texture pack and plays no sounds.

Until it exists the demo plays dc-edit's own example level and says so in the log. That level has no monsters, loot or damaging traps, so the
bar stays full. Nothing else depends on the exported level.

## Public API / Documentation Changes
None. `README.md` changes as in step 10.

## Compatibility
None needed. `npm run build` and the package don't contain the demo.

## Tests
- **`placement.test.ts`:** every row of the table: scale, `x`, `y` and frame, with `computeGrid`'s values written out as the grid. Too small gives null (300 pixels wide; 2 columns). And for widths
  320-3900 in steps of 7, heights 200-2200 in steps of 5 and text pixels 1-4:
  - the game always reaches every edge of the hole, so there is never a gap inside the frame;
  - when the frame isn't limited by the grid, less than one cell is hidden on each axis;
  - otherwise less than three cells are hidden on each axis;
  - the clip lies within the frame.
- **`gameState.test.ts`:** each event; a new level clears `over`; the same HP returns the same object; `logTone` for each group and an unknown kind.

The rest needs a browser, WebGL and the runtime, so it is checked by hand.

## Edge Cases & Notes
- **No spare cell for the frame.** This happens when the game fills the window on both axes or nearly so, as on 16:10 screens. The frame then sits on the outermost cells
  and hides more than a cell of the picture: up to 1.5 cells a side, 13 to 19 of the 200 game rows in the table. Phil chose this over a smaller game.
- In some window sizes the game reaches one device pixel past the window. That pixel is under the frame.
- **Text size** changes the frame and the HUD, never the game's scale. If 60x18 cells don't fit at the chosen size, the library uses a smaller one, so 3 looks like 2 on a 1366x768
  screen.
- **CRT** draws over the game too: dark lines and corners. It never reads the game's picture.
- **Keys:** the runtime listens on `document` without capture. Checked: a key stopped at the window in capture never reaches it, and it ignores keys while paused.
- **The runtime's own scaling isn't used:** it counts whole CSS pixels, so 3x at 125% is 3.75 real pixels, which is uneven.
- **Loading twice:** load, destroy, load works with a new canvas each time (checked). Two loads overlapping, as StrictMode may cause, was not tried.
- **Game over** waits for `partyremoved`, not `death`, so the party's death effect can finish. Pausing at `death` would freeze it.
- The bar and log let the mouse through, so the log can't be scrolled here. `?windows` shows scrolling.
- An export newer than the built runtime is refused with a clear error, which the page shows. Run `npm run build:runtime` again.
- **Precedent:** in dc-edit a clicked tab once kept the arrow keys from the game preview. Testing step 3 checks that here.
- **Local model:** steps 2 and 3 with their tests are self-contained enough to hand over.

## Testing Notes
Run `npm run build:runtime` in dc-edit, save the level as above, then `npm run dev` here and open `?host`.
1. The game fills the window in a frame, black outside it. Its pixels are even squares. Try browser zoom 110%, 125% and 150%, and resize the window slowly.
2. Walk with WASD or the arrows, fight the monster, step on the spikes, open the chest. The bar and log follow.
3. Click Menu, close it, and walk straight away: the keys still go to the game.
4. Hold W and press Escape: walking stops and the menu opens. Use it with the arrows and Enter; the party doesn't move. Escape closes it.
5. Click the monster or chest in the game, also through the log. With the menu open, clicking the game only closes the menu.
6. In Options turn CRT on, then drag Text size: it changes when you let go.
7. Die on the spikes: the dialog appears after the death, Escape doesn't close it, and Try again starts over with a full bar.
8. Rename `demo/game/level.json` and reload: the example level plays and the log says why. Rename the runtime file too: the page names the command to run.
9. On a 16:10 screen, or in a window that shape, the frame covers the game's edges and nothing important is hidden.
