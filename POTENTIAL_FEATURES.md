# Potential Features

Each top-level bullet under **Ideas** is one idea, in the order they build on each other. The sections before it apply
to all of them.

## Decided (Phil, 2026-12-22)

- **Name:** `atomic-tui`, in its own repo.
- **Cells:** a 9×16 grid of glyphs, each with a foreground and a background colour, either of which can be transparent.
- **Rendering:** shaders, driven by the text buffer, with custom shaders possible on top.
- **Controls** are drawn with ASCII glyphs, not CSS or SVG lines.
- **API:** a framework-free core plus a thin React layer (`<Window>`, `<Button>` and so on).
- **Host:** a separate React app, later, in its own repo. It holds the theme and root component and mounts this
  library's bundle and the dc-edit runtime bundle as children. This repo only has a small demo host.
- **Screen:** one full-screen grid over the game. Transparent cells let the game show through.
- **Pointer pass-through:** where the grid is transparent, clicks and hover both reach the game underneath.
- **Movement:** whole cells by default. A single animation can opt in to gliding between cells.
- **Custom glyphs:** both one-colour 9×16 shapes tinted by the foreground, and full-colour 9×16 tiles that keep their
  own colours. Bigger art can span several cells.
- **Sizing:** fill the window. Glyphs stay crisp at a whole-number scale, and columns and rows follow the window size.
- **First version's controls:** windows and text, menus and buttons, game HUD pieces, and form inputs.

## Proposed defaults (not decided; change them while planning)

- **Raw WebGL2, not three.js.** The grid is a few data textures and one full-screen shader, so the bundle stays small.
  The dc-edit runtime already bundles its own three.js, and a second copy would be dead weight.
- **Font:** IBM VGA 9×16, the one the dc-edit editor uses, baked into an atlas at build time. The pack is in
  `~/Downloads/oldschool_pc_font_pack_v2.2_FULL`. It is CC BY-SA 4.0, so ship its licence and a credit.
- **Tools:** TypeScript, Vite, Vitest and ESLint, as in dc-edit. ESM and IIFE builds, with React as a peer dependency
  of the React layer only.

## Known problems to solve

- **The game view doesn't line up with the grid.** It is 320×200, and a cell is 9×16, so at equal scale it covers
  35.6 × 12.5 cells. A frame around it has to overlap its edges, or the view needs cropping or its own scale.
- **Clicks and hover on see-through cells must reach the game.** A canvas on top takes every pointer event, whatever it
  draws. One way: give the grid's canvas `pointer-events: none`, so the browser sends events to the game by itself, and
  have the library listen on the window in the capture phase, where it can stop the events over its own cells
  before the game sees them.
  - Moving from the game onto a window must end the game's hover (and the other way round), so nothing stays lit.
  - A drag belongs to whichever side it started on until the button is released.
  - The mouse cursor follows whichever side is under the pointer.
  - A see-through cell inside a window, such as a gap in its text, still belongs to the window unless it says otherwise.
- **Both sides want the keyboard.** The runtime can turn its keys off (`keys: false`, then `act()`), so one place in the
  host can decide who gets a key.
- **Canvas text is invisible to screen readers and can't be selected.** Decide how much of that matters for a game UI.

## Ideas

- **Split the documentation into small files with an index.** Phil: organise `DOCUMENTATION.md` better, so that nobody has to grep or
  read the whole thing, maybe a `documentation/index.md` with subfolders, or a better way. It will grow, so finding something must not
  cost more as it does.
  - **Now** (2026-12-22, 3 plans still to build): one file of 1,750 lines, about 22,000 tokens. The core and controls chapters are 9,000 to
    11,000 each. `scripts/doc-find.sh` already prints one section or finds a word, so an agent rarely reads it whole. But the section
    list itself grows with every control, most sections have no number to ask for, and a person on GitHub just gets one long page.
  - **Suggested shape:** a `documentation/` folder, one level of subfolders at most, one topic per file:
    - `index.md`: one line per file saying when to read it. No API details, so it stays under about 60 lines.
    - `getting-started.md`, `theme.md`, `layout.md`, `writing-controls.md`.
    - `core/`: `text-buffer.md`, `glyphs.md`, `rendering.md`, `effects.md`, `animation.md`, `input.md`.
    - `controls/`: one file per control or close family (`window.md`, `list.md`, `menu.md`, `dialog.md`, ...), each with its props, events,
      style keys and an example. A new control adds a file and one index line, and makes no other file longer.
    - `react.md`: only what differs in React, with links to the controls.
  - **Finding things without a scan:** `doc-find.sh` searches the folder and answers with `file | lines | ~tokens`, never whole text, and an
    exact symbol lists the place that defines it first. The usual path is then the index or one lookup, plus one small file: about
    1,000 to 2,000 tokens, however big the docs get.
  - **Keeping it that way:** a test fails when a file goes over a limit (say 300 lines), when a file is missing from the index, when a link
    between files is broken, or when something exported from `src/core/index.ts` or `src/react/index.ts` is documented nowhere.
  - **Also changes:** `files` in `package.json`, the link in `README.md`, `CLAUDE.md` ("Reading the docs"), and the lines about
    `DOCUMENTATION.md` in both skills. `DOCUMENTATION.md` either goes or becomes a short pointer to the index. Archived plans keep the old name.
  - **When:** after the plans that are waiting now, because each of them still edits `DOCUMENTATION.md`. Move the text as it is
    first and reword later, so that a review can see nothing was lost.
  - **To ask Phil:** keep a `DOCUMENTATION.md` pointer or not, and whether the published package should include the whole folder.
