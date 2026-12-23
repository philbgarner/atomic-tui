## Feature: Form inputs
## Complexity: Complex
## Recommended Model: opus

## Description
Text field, multi-line text area, checkbox, radio group, slider, dropdown and colour picker, all drawn with glyphs. Text is
typed into a hidden DOM `<input>` or `<textarea>`, so paste, accents, IME and mobile keyboards come from the browser.

## Decided
- Text fields use a hidden DOM input: paste, accents and IME come from the browser, and mobile keyboards work (best effort until
  Phil has tried a phone).
- The colour picker is a colour square, a hue strip and a hex field.
- Sliders are a line and knob, `├──────■───┤ 70`, moving in whole cells.
- A radio group (`(•) Easy  ( ) Hard`) and a multi-line text area are included.
- Entries in lists and dropdowns are a data array (`items={[{ id, label }]}`).
- Coloured text is a list of spans in the core and `<Span>` in React.

Defaults chosen here, easy to change:
- The checkbox is `[✓] Sound` / `[ ] Sound`. The closed colour picker is `██ #ffb000 ▼`. No alpha channel.
- Text `onChange` fires on every edit; Enter calls `onSubmit` (Ctrl+Enter or Cmd+Enter in a text area, where Enter is a new line).
- Tab leaves a text area; it can't be typed. The text caret is a steady block.
- The mouse wheel doesn't change a slider, so it still scrolls the panel around it.
- A radio group is one focus stop: arrows along it change the choice, and at the ends they move on.

Font limit: only characters the font has can be shown. Chinese or Japanese text appears as `�` unless the host adds glyphs.

## Affected Files
New in `src/core/`, each with a `*.test.ts` beside it unless noted:
- `controls/editModel.ts`: offsets, rows, caret and scroll maths
- `controls/colorMath.ts`: hex and HSV
- `controls/textCommon.ts`: what the field and area share (tested through them)
- `controls/textField.ts`, `textArea.ts`, `checkbox.ts`, `radioGroup.ts`, `slider.ts`, `popupPanel.ts`, `dropdown.ts`,
  `colorPicker.ts`
- `input/field.ts`: `DomField` types (no test)
- `input/domField.ts`: the hidden element

Changed in `src/core/`:
- `ui/control.ts`: `onKey` may return `'native'`
- `input/controller.ts`, `controller.test.ts`: `'native'`, `openField`
- `input/input.ts`, `input.test.ts`: the field factory
- `ui/testControl.ts`: fake field
- `theme/theme.ts`, `index.ts`

Also: `src/react/controls.ts`, `src/react/index.ts`, `demo/FormsDemo.tsx` (new), `demo/App.tsx`, `DOCUMENTATION.md`.

## Run Order
1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer, 5 animation, 6 shader-effects, 7 react-layer, 8 input,
9 windows-and-text, 10 menus-and-buttons, 11 hud-pieces, **12 form-inputs**, 13 demo-host.

Uses, from the built code:
- windows-and-text: `RichText`, `plainText`, `wrapText`, `lineCols`, `paintLine`, `truncateLine`, `paintFrame`,
  `scrollbarStyle`, `paintScrollbar`, `scrollbarGrab`, `scrollbarTarget`, `scrollbarDrag`, `ControlDef.placeFloat`,
  `controlComponent`'s `rich` option.
- input: `isActivateKey`, `nodeOrigin`, `nodeArea` (`input/hit.ts`), `UiInput`, `Controller`.
- menus-and-buttons: `ListItem`, `list` (`items`, `defaultValue`, `hoverSelects`, `activateOnClick`, `onActivate`),
  `ControlDef.parts`, `part`, `keepParts`, `PartSpec` (`ui/parts.ts`), `placePopup`, `anchorRect` (`ui/popup.ts`),
  `LAYER_ORDER.popup`, and its layout rule that a box with parts and no `content()` still lays them out.

## Implementation Steps
Nothing in `src/core/` may import React. Colours, frames and glyphs come from `c.style`. `onX` props are called through `c.props`.
A **cell offset** counts code points of an NFC string (one cell each). A **DOM offset** counts UTF-16 units, as
`selectionStart` does.

### 1. `src/core/controls/editModel.ts` (pure)

```ts
export interface TextRow { start: number; end: number }   // cell offsets; end is past the last cell drawn on the row
export function cleanText(text: string, multiline: boolean): string
export function cellCount(text: string): number
export function offsetToCell(value: string, offset: number): number
export function cellToOffset(value: string, cell: number): number
export function textRows(value: string, width: number): TextRow[]
export function rowOf(rows: readonly TextRow[], cell: number): number
export function scrollToShow(scroll: number, pos: number, view: number, total: number): number
export function wordAt(value: string, cell: number): { start: number; end: number }
export function limitInsert(previous: string, next: string, caret: number, max: number | undefined): { value: string; caret: number }
```
- `cleanText`: replace `\r\n` and `\r` with `\n`; if not multiline remove every `\n`; then `.normalize('NFC')`.
- `cellCount`: `toGlyphIds(text).length` (a newline counts 1).
- `offsetToCell`: clamp `offset` to `0..value.length`. If it falls between the two halves of a surrogate pair, subtract 1.
  Return `cellCount(value.slice(0, offset))`. This is also right for a value that isn't NFC yet (mid composition).
- `cellToOffset`: walk `value` by code point, adding 2 units for code points above 0xFFFF and 1 otherwise, `cell` times or to
  the end; return the units passed. Negative `cell` gives 0.
- `textRows`: `width = max(1, floor(width))`. Split `value` on `'\n'` into paragraphs; `base` is the cell offset of each (previous
  base + its cell count + 1). For each, `cells = Array.from(paragraph)` and `lines = wrapText(paragraph, width)`. With `pos = 0`,
  for each line: `len = lineCols(line)`, row `{ start: base + pos, end: base + pos + len }`, `pos += len`; then, if the line holds
  a character that isn't a space and `cells[pos]` is `' '` or `'\t'`, advance `pos` past all spaces and tabs (wrapText dropped
  them there). An empty value gives one row `{ 0, 0 }`; a trailing newline gives a last empty row.
- `rowOf`: the last row with `start <= cell`, else 0. So dropped spaces and the newline belong to the row before them.
- `scrollToShow`: if `pos < scroll`, `pos`; else if `pos >= scroll + view`, `pos - view + 1`; else `scroll`. Then clamp to
  `0..max(0, total - view)`.
- `wordAt`: word characters are `/[\p{L}\p{N}_]/u`. If the cell (or, at the end, the one before) is a word character, extend both
  ways; otherwise `{ cell, min(cell + 1, count) }`.
- `limitInsert`: `n = cellCount(next)`. With `max` undefined or `n <= max`, or `n <= cellCount(previous)`, return `next` and `caret`.
  Else `k = min(n - max, caret)`; remove the `k` cells ending at `caret`, then keep the first `max` cells; caret `min(caret - k, max)`.

### 2. `src/core/controls/colorMath.ts` (pure)

```ts
export interface Hsv { h: number; s: number; v: number }   // h 0-360, s and v 0-1
export function parseHex(text: string): string | null      // '#rrggbb' lower case
export function hsvToHex(c: Hsv): string
export function hexToHsv(hex: string): Hsv                // hex as parseHex returns it
export function contrastOn(hex: string): string           // '#000000' or '#ffffff'
```
- `parseHex`: trim; match `/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i`; double the digits of the short form; else null.
- Standard HSV conversion; channels `Math.round`ed. Grey gives `h: 0`; black gives `s: 0`.
- `contrastOn`: `0.299r + 0.587g + 0.114b > 128` gives black, else white.

### 3. `src/core/input/field.ts` (types only)

```ts
export interface FieldOptions {
  multiline: boolean
  password: boolean
  onChange(): void                 // value, selection or composing changed by the user
}
export interface DomField {
  readonly value: string
  readonly selectionStart: number          // DOM offsets
  readonly selectionEnd: number
  readonly selectionDirection: 'forward' | 'backward' | 'none'
  readonly composing: boolean
  setValue(value: string): void            // never calls onChange
  setSelection(start: number, end: number, direction?: 'forward' | 'backward' | 'none'): void   // never calls onChange
  place(col: number, row: number): void    // the caret's grid cell, for the IME window
  reopen(): void                           // blur and focus again, to raise a mobile keyboard
  close(): void                            // remove it; safe twice
}
```

### 4. `src/core/input/domField.ts`

```ts
export interface DomFieldEnv {
  host: HTMLElement
  cellRect(col: number, row: number): { x: number; y: number; width: number; height: number }   // client pixels
}
export function createDomField(env: DomFieldEnv, options: FieldOptions): DomField
```
- Make a `textarea` if multiline, else an `input` with `type` `'password'` or `'text'`, in `env.host.ownerDocument`.
- Attributes: `data-atomic-tui-field=""`, `autocomplete="off"`, `autocorrect="off"`, `autocapitalize="off"`,
  `spellcheck="false"`, `aria-label="text field"`.
- Style: `position:absolute; left:0; top:0; width:2px; height:1em; opacity:0; padding:0; border:0; margin:0; outline:none;
  resize:none; overflow:hidden; caret-color:transparent; pointer-events:none; font-size:16px` (below 16px, iOS zooms the page).
- Append to `env.host` and call `focus({ preventScroll: true })`.
- **Reporting:** keep the last `(value, selectionStart, selectionEnd, selectionDirection, composing)`. `check()`: if any differs,
  store and call `onChange()`. Call it on the element's `input`, `keyup`, `select`, `selectionchange`, `compositionstart`,
  `compositionupdate` and `compositionend`, and on the document's `selectionchange`. `composing` is true from `compositionstart`
  until `compositionend` (set it before `check`).
- The element's `keydown`, `keyup` and `keypress` call `stopPropagation()`. The library's window capture listener has already run;
  this keeps typed keys, also composing ones, from the game.
- `setValue` and `setSelection` write the element (only if different) and update the stored tuple.
- `place`: `r = env.cellRect(col, row)`, `h = env.host.getBoundingClientRect()`; `left = r.x - h.x`, `top = r.y - h.y` in px.
- `reopen`: `blur()` then `focus({ preventScroll: true })`.
- `close`: remove the document listener and the element. Nothing reports afterwards.

### 5. `src/core/ui/control.ts`
`onKey?(c, event): boolean | 'native' | void`, method syntax kept. Comment: `'native'` = the key is the UI's, but the browser still
does its default action (typing into a hidden field).

### 6. `src/core/input/controller.ts`
- `UiInput` gains `openField(node: UiNode, options: FieldOptions): DomField | null`.
- `createController` options gain `createField?: (options: FieldOptions) => DomField | null`.
- State `open: { node: UiNode; field: DomField } | null`.
- `openField`: null if destroyed, `focused !== node`, or no `createField`. Close any open field, call `createField(options)`, store
  it with the node, return it.
- Wherever the focused node changes (`focus`, `focus(null)`, modal changes, `sync`): after the old node's `onBlur`, if `open.node`
  is the old node, `open.field.close()` and `open = null`. `destroy` closes it too.
- `key()`, step 1: while bubbling `onKey`, a return of `'native'` stops the bubbling and `key` returns `'blocked'` at once: no
  navigation, no shortcuts. `true` still gives `'used'`.

`input.ts` already treats `'blocked'` as take without `preventDefault` and records the held key as the UI's, so repeats keep typing
and the keyup is swallowed.

### 7. `src/core/input/input.ts`
- Pass to `createController`: `createField: (o) => { const host = renderer.canvas.parentElement; return host ?
  createDomField({ host, cellRect: (col, row) => renderer.cellToClient(col, row) }, o) : null }`.
- `Input.openField` delegates to the controller.
- No change to the listeners or the keyboard rules: the field has `data-atomic-tui-field`, so its keys are dispatched, and
  `onKeyboardTaken` doesn't blur it.

### 8. `src/core/ui/testControl.ts`
- `class FakeField implements DomField`, also with `options`, `closed`, `reopened`, `placed: { col, row } | null`,
  `type(text)` (replace the selection, caret after it, call `onChange`), `compose(text)` (the same with `composing` true, keeping
  the composed range to replace next time) and `endComposition()`.
- Pass `createField` to the controller. `TestControl` gains `readonly field: FakeField | null` (the newest not closed) and
  `screen(): string`: every visible layer composed back to front into one text grid (spaces for empty cells), so popups can be read.

### 9. `src/core/controls/textCommon.ts`

```ts
export interface TextValueProps {
  value?: string; defaultValue?: string; placeholder?: string; maxLength?: number
  onChange?(value: string): void
  onSubmit?(value: string): void
}
export interface TextEditState {
  value: string                       // used when value isn't given
  field: DomField | null
  anchor: number                      // cell offsets
  start: number; end: number; backward: boolean
  goal: number | null                 // column kept by up and down
  reveal: boolean                     // scroll to the caret
  off: (() => void) | null            // the afterUpdate subscription
}
export interface FieldStyle {
  text: Color; background: Color; focusBackground: Color; placeholder: Color; disabledText: Color
  selectionText: Color; selectionBackground: Color; caretText: Color; caretBackground: Color
}
export function fieldStyle(theme: Theme): FieldStyle
export type TextView = ControlView<TextValueProps & { password?: boolean }, TextEditState, FieldStyle>
export function textState(props: TextValueProps): TextEditState
export function shownText(c: TextView, multiline: boolean): string            // cleanText(currentValue(c), multiline)
export function focusField(c: TextView, multiline: boolean): void
export function blurField(c: TextView): void
export function select(c: TextView, multiline: boolean, anchor: number, head: number): void
export function textPointer(c: TextView, multiline: boolean, e: UiPointerEvent, cell: number): true | void
export function typingKey(e: UiKeyEvent): boolean
export function paintCells(painter: CellPainter, c: TextView, chars: readonly string[], from: number, to: number, x: number, y: number): void
```
- `fieldStyle`: text `colors.text`, background `surfaceRaised`, focusBackground `hover`, placeholder `textDim`, disabledText
  `disabled`, selection `accentText` on `accent`, caret `surface` on `textStrong`.
- `focusField`: `f = c.ui?.input?.openField(c.node, { multiline, password: !!props.password, onChange: () => changed })`; return if
  null. `f.setValue(v = shownText)`, selection to the end; state `field`, `anchor = start = end = cellCount(v)`, `reveal: true`;
  `off = c.ui.afterUpdate(() => reconcile)`.
- **changed** (internal): `raw = f.value`. If `!f.composing`: `clean = cleanText(raw, multiline)`, then `limitInsert(shownText(c),
  clean, offsetToCell(raw, f.selectionEnd), maxLength)`; if the result differs from `raw`, `f.setValue` it and set the caret. Read
  `start` and `end` with `offsetToCell(f.value, ...)`, `backward` from the direction; set them with `goal: null, reveal: true`; `anchor`
  = `backward ? end : start`. Then, if `cleanText(f.value, multiline) !== shownText(c)`, `changeValue` with it.
- **reconcile** (internal): nothing without a field or while composing. `v = shownText(c)`. If `f.value !== v` (the host refused or
  changed the value): `f.setValue(v)`, clamp `start`/`end` to its length, `f.setSelection`, store them if changed.
  Then `f.place(...)` at the caret's grid cell (`nodeOrigin(c.node)` plus the cell it is painted at, from step 10 or 11).
- `blurField`: `off?.()`, then `setState({ field: null, off: null, goal: null })`. The controller closes the element.
- `select`: clamp both to `0..count`; `field.setSelection(cellToOffset(v, min), cellToOffset(v, max), head < anchor ? 'backward' :
  'forward')`; set `anchor, start, end, backward`, `goal: null, reveal: true`. Without a field only the state is set.
- `textPointer`: `'down'`, button 0: `clicks >= 3` selects all; `clicks === 2` selects `wordAt`; with shift `select(anchor, cell)`;
  else `select(cell, cell)`; return true. `'move'`: `select(anchor, cell)`, true. `'click'` with `kind === 'touch'`:
  `field.reopen()` (browsers raise a phone's keyboard only for a focus made as the finger lifts).
- `typingKey`, true for keys the hidden field must get:
  - `key.length === 1`, not meta, and (not ctrl, or alt: AltGr is ctrl+alt);
  - `'Dead'`, `'Process'`, `'Unidentified'`, `'Compose'` (accents and phone keyboards);
  - `Backspace`, `Delete`, `Insert`, `ArrowLeft`, `ArrowRight`, `Home`, `End`, with any modifiers;
  - ctrl or meta with `a c v x z y` (compare in lower case).
- `paintCells`: draw cells `from..to` of `chars` from (x, y): password shows `•` for each; a selected cell (focused) in the
  selection colours; with `start === end` and focused, the caret cell (also one past the last) in the caret colours.

Both controls: `focusOnPress: true`, `focusable: () => true`, `onFocus` → `focusField`, `onBlur` → `blurField`, `mounted` returns a
function calling `c.state.off?.()`.

### 10. `src/core/controls/textField.ts`
`TextFieldProps extends TextValueProps { password?: boolean }`; `textField` named `'textField'`, style `fieldStyle`.
- `measure`: `{ cols: 20, rows: 1 }`.
- **View scroll:** a module `WeakMap<UiNode, number>` of the last painted scroll (a paint cache, not state). Not focused: 0. Focused:
  `scrollToShow(last, caret, c.cols, count + 1)` when `state.reveal`, else `last`. Caret = `backward ? start : end`.
- `paint`: fill row 0 with the background (focusBackground when focused). Empty value and not focused: placeholder, truncated.
  Else `paintCells` from the view scroll, then store it. An empty focused field shows the caret, then the placeholder after it.
- `onPointer`: `cell = clamp(e.x + (last painted scroll), 0, count)`, then `textPointer`. So a press on an unfocused long field
  lands on the character shown there, although focusing moved the caret to the end.
- `onKey`: if `typingKey(e)` → `'native'`. `Enter`, not repeat, no ctrl, alt or meta: with `onSubmit`, call it with the value and
  return true; else false (a dialog may want it). Anything else false, so Tab, Up, Down and Escape behave as usual.

### 11. `src/core/controls/textArea.ts`
`textArea` named `'textArea'`, props `TextValueProps`, style `FieldStyle & ScrollbarStyle` (`fieldStyle` plus `scrollbarStyle`),
state `TextEditState & { top: number; grab: number | null }`.
- `measure`: `{ cols: 30, rows: 4 }`; hosts use `width` and `height`.
- Wrap width `w = max(1, c.cols - 2)`: one column for the scrollbar, one so the caret fits after a full row. `rows = textRows(value, w)`.
- **View top:** as in step 10, with a painted-top `WeakMap`. Focused and `reveal`: `scrollToShow(last, rowOf(rows, caret), c.rows,
  rows.length)`; else `state.top` clamped to `0..max(0, rows.length - c.rows)`.
- Caret column on its row: `min(caret - row.start, w)`.
- `paint`: fill the background; placeholder (wrapped with `wrapText`) when empty and not focused; else one `paintCells` per visible
  row. `selected` cells are those between `start` and `end`, so a selected newline shows nothing. When `rows.length > c.rows`,
  `paintScrollbar(painter, c.cols - 1, 0, c.rows, { total: rows.length, view: c.rows, offset: top }, c.style)`.
- `onPointer`: on the scrollbar column with a bar shown, as `scrollBox` does (grab, target, drag), setting `top` and `reveal:
  false`; return true. Else the row is `clamp(painted top + e.y, 0, rows.length - 1)`, `cell = min(row.start + max(0, e.x), row.end)`,
  then `textPointer`. Dragging above or below the box scrolls, through `reveal`.
- `onWheel`: `next = clamp(top + e.rows, 0, max)`; unchanged → false; else `{ top: next, reveal: false }`, true.
- `onKey`, in order:
  1. `Enter` with ctrl or meta, not repeat: `onSubmit?.(value)`; true. Other `Enter` → `'native'` (new line).
  2. Vertical and line keys, computed here because the hidden element wraps differently. `head` = caret, `r = rowOf(rows, head)`.
     - `ArrowUp`/`ArrowDown` without ctrl, alt, meta: target row `r ∓ 1`. `PageUp`/`PageDown`: `r ∓ max(1, c.rows - 1)`,
       clamped. `col = goal ?? head - rows[r].start`; new head `min(rows[t].start + col, rows[t].end)`; keep `goal = col`.
     - At the first row, ArrowUp: with shift go to 0, true; without, false (focus moves on). At the last row, ArrowDown: the same
       with the end.
     - `Home`/`End` (and meta with ArrowLeft/ArrowRight): the row's `start`/`end`; with ctrl or meta on Home/End, 0 or the end.
     - Move with `select(shift ? anchor : new, new)`, then restore `goal` for up, down and paging. Return true.
  3. `typingKey(e)` → `'native'`.
  4. False (Tab and Escape behave as usual).

### 12. `src/core/controls/checkbox.ts`
`CheckboxProps { label: RichText; value?: boolean; defaultValue?: boolean; onChange?(value: boolean): void }`, named `'checkbox'`.
Style: `text, mark, bracket, hoverBackground, focusText, disabledText: Color; tick: Glyph` (colors `text, accent, textDim, hover,
accent, disabled`; `glyphs.tick`). `covers` default. Measure `{ cols: 4 + lineCols of the first line, rows: 1 }`. Paint: hover background
across the row; `[`, tick or space, `]`, a space, the label (`paintLine`, truncated); focused and disabled colour the label.
`onPointer`: `'down'` button 0 → true; `'click'` → toggle. `onKey`: `isActivateKey` → toggle, true. `focusable: () => true`.

### 13. `src/core/controls/radioGroup.ts`
`RadioGroupProps { items: readonly ListItem[]; value?: string; defaultValue?: string; direction?: 'row' | 'column';
onChange?(id: string): void }`, named `'radioGroup'`, default `'column'`. State `{ value: string; hover: number | null }` (`''` =
none). Style as the checkbox, with `bullet: Glyph` (`glyphs.bullet`).
- Only `id`, `label` and `disabled` are used; separators are skipped.
- Each entry is `(•) label` or `( ) label`: `4 + label` cells. Column: widest by `items.length` rows. Row: entries two spaces apart,
  one row.
- Paint: hovered entry on `hoverBackground`; disabled items in `disabledText`; when focused, the chosen entry (or the first enabled
  one if none) has its label in `focusText`.
- `onPointer`: `'move'`/`'enter'` set `hover` to the entry under (x, y), `'leave'` clears it; `'down'` button 0 → true; `'click'`
  picks the entry under the pointer if enabled.
- `onKey` (no modifiers): Up/Down in a column, Left/Right in a row. With nothing chosen, pick the first enabled, true. Else pick the
  next enabled entry that way, true; none → false. Space with nothing chosen picks the first enabled; Space returns true. Else false.

### 14. `src/core/controls/slider.ts`
```ts
export interface SliderProps {
  value?: number; defaultValue?: number
  min?: number; max?: number; step?: number        // 0, 100, 1; step <= 0 counts as 1
  showValue?: boolean                              // default true
  format?(value: number): string                   // default String
  onChange?(value: number): void                   // every change, also during a drag
  onCommit?(value: number): void                   // once when a drag or click ends, and after each key change
}
export function snap(value: number, min: number, max: number, step: number): number
```
State `{ value: number; from: number | null; last: number }`. `init` value `defaultValue ?? min`. Named `'slider'`. Style: `line, knob,
focusLine, text, hoverBackground, disabled: Color; left, track, right, knobGlyph: Glyph` (border, accent, textDim, text, hover,
disabled; `├ ─ ┤ ■`).
- `snap`: `max <= min` → `min`; `value >= max` → `max`; else `min + round((value - min) / step) * step`, rounded to the larger
  decimal count of `min` and `step`, clamped to `min..max`.
- `measure`: `{ cols: 20, rows: 1 }`. `format` isn't named `on…`, so a new one repaints.
- `vw` = longer of `format(min)` and `format(max)`; the line is `c.cols - vw - 1` wide with `showValue`, else `c.cols`; `inner` =
  line width - 2. If `inner < 1`, paint only the value.
- Paint: `├`, `inner` of `─`, `┤`; the knob at `1 + round((clamped - min) / (max - min) * (inner - 1))` (0 when `max <= min`); the value
  right-aligned at the end. Hovered or pressed: hover background on the line.
- **Set** (internal): `v = snap(...)`; if it equals `currentValue`, false; else `changeValue`, `setState({ last: v })`, true.
- `onPointer`: `'down'` button 0 on the line (`e.x` < line width): `from = currentValue`, `last` the same, set from `i = clamp(e.x - 1,
  0, inner - 1)` as `min + i / (inner - 1) * (max - min)` (`min` if `inner === 1`); true. `'move'`: set the same way; true. `'up'`: if
  `from !== null && last !== from`, `onCommit?.(last)`; `from: null`. `'cancel'`: `from: null`, no commit.
- `onKey`, no modifiers: Left/Right ∓ `step`; PageDown/PageUp ∓ `max(step, snap-rounded (max - min) / 10)`; Home `min`; End `max`.
  Always return true for these; when the value changed, `onChange` (through `changeValue`) then `onCommit`. Other keys false.
- No `onWheel`. `focusable: () => true`.

### 15. `src/core/controls/popupPanel.ts`
```ts
export interface PopupPanelProps { anchor: UiNode; specs: readonly PartSpec[]; minCols?: number; gap?: number; onDismiss(): void }
export const popupPanel: ControlDef<PopupPanelProps>   // name 'popupPanel', not exported from the index
```
- `layer: LAYER_ORDER.popup`. Style `{ frame: BorderStyle; border: Color; background: Color }` (`frames.window`, `colors.border`,
  `colors.surface`), the same as a menu. It appears at once, with no animation, as menus do.
- `parts`: `keepParts(c.node, c.props.specs)`. `measure`: `{ cols: minCols ?? 0, rows: 0 }`.
- `content`: `{ direction: 'column', gap: gap ?? 0, align: 'stretch', insets: 1 on all sides }`.
- `paint`: `box(0, 0, cols, rows, { border: frame, fg: border, bg: background, fill: ' ' })`.
- `placeFloat(c, size, screen)`: `r = anchorRect(c.props.anchor)`; null → null; else `placePopup(r, size, screen)`, which flips above
  the anchor and shrinks the rows when there isn't room below.
- `modal`: `{ dismissOnOutside: true, onDismiss: () => c.props.onDismiss() }`.

The dropdown and colour picker list it in their own `parts` only while open. `parts` may not call `setState`; the handlers inside
the specs do, when they run later.

### 16. `src/core/controls/dropdown.ts`
`DropdownProps { items: readonly ListItem[]; value?: string; defaultValue?: string; placeholder?: string; maxRows?: number;
onChange?(id: string): void }`, named `'dropdown'`; `maxRows` default 8. `hint` and the `►` of nested `items` are drawn by the list but do nothing here, so hosts
leave them out. State
`{ value: string; open: boolean }` (`''` = nothing chosen).
- Closed: `label ▼` on `surfaceRaised`; focused label in accent; hover background. Unknown or empty value shows the placeholder in
  `textDim`. `measure`: longest label or placeholder + 3, one row. `glyphs.down` for the arrow. Style: `text, background, hover,
  focusText, placeholder, disabledText: Color; arrow: Glyph`.
- Click (`'down'` button 0 returns true, `'click'` opens) or `isActivateKey` sets `open: true`.
- `parts`: `[]` when closed, else `keepParts(c.node, [part('panel', popupPanel, { anchor: c.node, minCols: c.cols, maxHeight:
  (maxRows ?? 8) + 2, onDismiss: close, specs: [part('list', list, { items, defaultValue: current || undefined, hoverSelects: true,
  activateOnClick: true, onActivate: (id) => { changeValue(c, id); close() } })] })])`. `defaultValue`, not `value`: a `value`
  would stop the highlight from moving. The list is new at each opening, so it starts at the current choice.
- `close`: `setState({ open: false })`. Input then returns the focus to where it was: the dropdown if it had the keyboard,
  otherwise the game.
- `changed`: close if now `disabled`.
- Up and Down on a closed dropdown are not used, so they move between controls.

### 17. `src/core/controls/colorPicker.ts`
`ColorPickerProps { value?: string; defaultValue?: string; onChange?(hex: string): void }`, named `'colorPicker'`. State
`{ value: string; open: boolean; hsv: Hsv; draft: string }`. Current hex = `parseHex(currentValue(c)) ?? '#000000'`;
`defaultValue` default `'#ffffff'`; `init` sets `hsv` and `draft` from it.
- Closed: `██` in the colour, a space, the hex, a space, `▼`: 13 cells. Opens as the dropdown does.
- `parts` when open: a `popupPanel` (`gap: 1`) with three specs:
  1. `colorSquare` (20 x 8; props `hsv`, `onPick(s, v)`, `onDone()`),
  2. `hueStrip` (20 x 1; props `hue`, `onPick(h)`, `onDone()`),
  3. `textField` (`width: 9`, `maxLength: 7`, `value: draft`, `onChange`, `onSubmit`).
- Picking: set `hsv`, `draft = hsvToHex(hsv)` and `changeValue`. Typing: `draft = text`; if `parseHex(text)` gives a colour other than
  the current one, also `hsv = hexToHsv` of it and `changeValue`. `onSubmit`: `draft` = current hex. `changed`: if the current hex
  differs from `hsvToHex(state.hsv)`, set `hsv` and `draft` from it. So the hue survives picking black or grey.
- **Square:** cell (x, y) is `▀` with fg `hsv(h, x/(cols-1), 1 - 2y/(2*rows-1))` and bg the same with `2y+1`. The marker is at
  `x = round(s*(cols-1))`, `y = floor(round((1-v)*(2*rows-1)) / 2)`: `○` in `contrastOn`, on the chosen colour. Press and drag:
  `s = x/(cols-1)`, `v = 1 - y/(rows-1)`, clamped. Keys: Left/Right `s` by `1/(cols-1)`, Up/Down `v` by `1/(rows-1)`; at an edge
  return false, so arrows move on. Enter calls `onDone` (closes).
- **Strip:** cell i has bg `hsv(i/cols*360, 1, 1)`; the chosen one (`min(cols-1, floor(h/360*cols))`) shows `■` in `contrastOn`.
  Press and drag pick. Left/Right step `360/cols`, clamped, returning true. Enter calls `onDone`.
- Both are focusable; the square is first, so it gets the focus. Focused: the marker is drawn in the theme's accent.
- The square and strip are internal, not exported.

### 18. `src/core/theme/theme.ts`, `src/core/index.ts`
- `ControlStyles` gains `textField?`, `textArea?`, `checkbox?`, `radioGroup?`, `slider?`, `dropdown?`, `colorPicker?`, `popupPanel?`,
  each `Partial<...Style>` (type-only imports).
- Export `textField`, `textArea`, `checkbox`, `radioGroup`, `slider`, `dropdown`, `colorPicker`, their props and style types,
  `FieldStyle`, `DomField`, `FieldOptions`. Everything else is internal.

### 19. `src/react/controls.ts`, `index.ts`
```ts
export const TextField = controlComponent(textField)
export const TextArea = controlComponent(textArea)
export const Checkbox = controlComponent(checkbox, { textProp: 'label', rich: true })   // <Checkbox>Sound</Checkbox>
export const RadioGroup = controlComponent(radioGroup)
export const Slider = controlComponent(slider)
export const Dropdown = controlComponent(dropdown)
export const ColorPicker = controlComponent(colorPicker)
```
Export them and their prop types.

### 20. `demo/FormsDemo.tsx`, `demo/App.tsx`
Shown with `?forms`. A window holding one of each: a text field, a password field, a controlled field that upper-cases its text, a
text area with `maxLength` 300, checkboxes, both radio directions, two sliders (one 0-1 by 0.05), a dropdown with 20 items, a colour
picker that recolours a title; a disabled copy of each; a game stand-in that lists the keys it receives; a button opening a dialog
with a field and a dropdown.

### 21. `DOCUMENTATION.md`
See below.

## Public API / Documentation Changes
- **3 Controls:** each new control with every prop, style key, its keys and mouse actions; `onKey`'s `'native'`; how `value` and
  `defaultValue` behave; a controlled text field must update `value` in `onChange`.
- **2.5 Input and pass-through:** `UiInput.openField`, `DomField`, `FieldOptions`; how to write a control that takes text; that keys
  typed in a field never reach the game, including ones the field doesn't use; Alt shortcuts that type a character don't fire
  while a field has focus.
- **4 React layer:** the seven components.
- **Font limit** (under the text field): characters the font lacks show as `�`.

## Compatibility
`ControlDef.onKey` may return one more value and `UiInput` gains `openField`. A host that implements `UiInput` itself (none
should) must add it. Nothing else changes.

## Tests
- **`editModel.test.ts`:** `cleanText` with `\r\n`, newlines in one line, decomposed `é`. `offsetToCell`/`cellToOffset` with an emoji (2
  units, 1 cell), inside a surrogate pair, decomposed text, past the ends. `textRows`: empty, trailing newline, a space break, a long
  word cut, several spaces at a break, leading spaces wider than the width, trailing spaces; every cell offset has one `rowOf`.
  `scrollToShow`, `wordAt`, each branch of `limitInsert` (paste in the middle of a full field).
- **`colorMath.test.ts`:** parse forms and bad input; round trips of primaries, grey, black; contrast.
- **`controller.test.ts`:** `'native'` gives `'blocked'`, runs no shortcut or navigation; `openField` refused when not focused; closed on
  blur, on removal of the node, on a new modal and on `destroy`.
- **`input.test.ts`:** a `'native'` key isn't prevented and its keyup is swallowed; the field lands in the canvas's parent and is
  removed; its key events don't reach `document`.
- **`domField.test.ts`** (`// @vitest-environment happy-dom`): attributes; `onChange` once per change and never from the setters;
  composing flag; `close` twice.
- **`textField.test.ts`:** typing, controlled and uncontrolled; a host that keeps the old value restores the field; `maxLength`; nothing
  rewritten while composing; password; placeholder; horizontal scroll; press, drag, double and triple click on a scrolled and on an
  unfocused long field; emoji before the caret; `onSubmit`; each key class returns the right result; touch click reopens.
- **`textArea.test.ts`:** wrapping picture; up and down keep the column; leaving at the first and last row; Home/End on a wrapped row;
  Enter and Ctrl+Enter; wheel then typing scrolls back; scrollbar press.
- **`checkbox`, `radioGroup` tests:** click, release outside, keys, disabled items, pictures.
- **`slider.test.ts`:** `snap` with decimals and an uneven step; picture at both ends; drag gives several `onChange` and one `onCommit`; a
  click without a change commits nothing; cancel; each key calls `onChange` then `onCommit`.
- **`popupPanel`, `dropdown`, `colorPicker` tests:** open, pick, outside click, Escape, focus returns, flipping near the bottom edge;
  disabled while open; hex typing partial then valid; hue kept through black.

## Edge Cases & Notes
- **Offsets:** the field's value is rewritten to NFC after each edit outside composition, so one code point is one cell. During
  composition it is left alone, and `offsetToCell` still gives the right caret.
- **Emoji** show as one `�`; an emoji made of several code points shows several, and the browser's caret steps over them together.
- **`maxLength`** counts cells, not UTF-16 units, so it is enforced here and not by the element's attribute.
- **Right-to-left text** is shown in logical order. Not supported.
- **The browser's own context menu** isn't available over a field (the canvas takes the right click); paste with the keyboard.
- **Phones** are untested. The on-screen keyboard may cover the field; that is left to the browser and the host.
- **A host's controlled field** that changes the text (upper case) keeps the caret at the same cell offset.
- **A field inside a `Scroll`:** focusing it scrolls it into view through `onReveal`.
- **For demo-host:** it uses `Slider`'s `onCommit`.
- **Local model:** steps 1 and 2 are self-contained enough to hand over, and 12 to 14 if the style types are pasted in. The rest are not.

## Testing Notes
Run `npm run dev` and open `?forms`:
1. Type, select with the mouse, double-click a word, copy, paste, undo. Type an accent with a dead key or compose key.
2. While typing "wasd m", the game stand-in receives nothing. Press Escape: it receives keys again.
3. In a long field, scroll with Home and End, then click into the middle: the caret lands where you clicked.
4. In the text area, move up and down over wrapped lines, and arrow out at the top and bottom. Scroll with the wheel.
5. Drag each slider and use its keys.
6. Open the dropdown near the bottom of the window: it flips up. Click outside, and press Escape. Do the same inside the dialog.
7. In the colour picker, drag in the square and the strip, then type a hex value. Does the square look smooth enough?
8. On a phone, tap a field: does the keyboard come up, also on a second tap after closing it?
