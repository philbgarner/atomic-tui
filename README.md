# atomic-tui

A text-mode UI library for the web. It looks and works like an ASCII console, with true colour, custom glyphs and
shaders. `npm run dev` shows it, and `POTENTIAL_FEATURES.md` has what may come next.

## The idea

- The screen is a grid of **9×16 px character cells**. Each cell has a glyph, a foreground colour and a background
  colour, and either colour can be transparent.
- A **text buffer** is the data model. Controls write cells into it, and a shader draws it.
- Everything is **drawn with glyphs**: borders, buttons and sliders are characters, not CSS or SVG.
- **Shaders** do the drawing, so custom ones can be added on top for any effect.
- **Animation** is built in. Things move cell by cell by default.
- The font comes from the DOS fonts in the Ultimate Oldschool PC Font Pack.

## Screenshots

The dungeon map in the background stands in for a game. It is drawn with the library too.

### Windows

Drag them by the title and resize them by the corner. The text wraps again to fit, and scrolls when there is too much.

![A window opens, is dragged, resized and closed](docs/screenshots/windows.gif)

### Animation

Fading in and out, opening, typing, moving cell by cell or gliding, and fading in steps.

![A map fades in, a message types itself out, moves and fades, and everything fades out](docs/screenshots/animation.gif)

### Shader effects

`glow`, `wave`, `crt` and `dissolve` are ready-made, for one window or the whole screen. You can write your own.

![A sign with each of the four effects in turn](docs/screenshots/effects.gif)

### Game HUD

Bars that show what was lost, a message log, and item grids with drag and drop.

![A health bar drops, and a potion is dragged from the bag to the hotbar](docs/screenshots/inventory.gif)

### Menus and lists

Menus with submenus, tabs, lists and dialogs, for the mouse and the keyboard.

![An open menu with a submenu, over a window with tabs](docs/screenshots/menus.png)

### Form inputs

Text fields, dropdowns, radio buttons, checkboxes, sliders and a colour picker.

![A character form and an open colour picker](docs/screenshots/forms.png)

### Themes

Colours, frames and glyphs come from a theme.

![The same window in three themes](docs/screenshots/themes.png)

## Where it fits

    React host app (separate repo): theme + root component
    ├── atomic-tui bundle: the UI, on top, see-through where nothing is drawn
    └── dc-edit runtime bundle: the game view

The host mounts both and passes data between them. atomic-tui knows nothing about the game, and the game engine knows
nothing about the UI.

## Commands

Needs Node 22.12 or newer. Run `npm install` first.

```bash
npm run dev     # the demo page
npm test        # the tests
npm run lint    # ESLint
npm run build   # type-check, then build the library into dist/
npm run check:shaders   # run the shaders in a headless Chromium; pictures go to .cache/shader-check/
npm run screenshots     # render the pictures above again, from demo/Showcase.tsx; needs ffmpeg
```

The tests cannot run shaders, so run `check:shaders` after any change to `src/core/render/` or `src/core/effects/`, and look
at the pictures. That and `screenshots` need an installed Chrome or Chromium; `CHROME_PATH` picks one.

`DOCUMENTATION.md` says how a host app installs and imports the library.

## Demo with a game

`npm run dev`, then open `?host`: this library over the dc-edit game runtime. It runs on the dev server only, which
reads the game files from where they are; none of them are copied or committed.

1. In the dc-edit repo, run `npm run build:runtime`. Again after it changes.
2. In the dc-edit editor, choose **File > Export for game** and save the file as `demo/game/level.json` here (git-ignored).
   Without it the page plays dc-edit's example level, where nothing can hurt you.
3. If the level uses your own textures, choose **Textures… > Export pack** and save its files in `demo/game/` too, as
   `Roguelike-tiles.png`, `Roguelike-tiles.json` and, if there is one, `Roguelike-tiles.height.png`. The level only names
   its textures; without the pack the game draws stand-ins.

Files elsewhere can be named in `demo/.env.local`, as paths from this folder or absolute:

```bash
GAME_RUNTIME=../roguelike-dc-edit/dist-runtime/Roguelike-runtime.iife.js
GAME_LEVEL=demo/game/level.json
GAME_EXAMPLE=../roguelike-dc-edit/examples/dungeon.json
# The texture pack's files, without .png, .json or .height.png
GAME_PACK=demo/game/Roguelike-tiles
```

## Credits and licence

The library's own code is under the MIT licence: see [`LICENSE`](LICENSE).

The built-in font is the IBM VGA 9x16 font from the Ultimate Oldschool PC Font Pack v2.2 by VileR
(<https://int10h.org/oldschool-pc-fonts/>), licensed CC BY-SA 4.0. It is adapted here into
`src/core/font/ibmVga9x16.ts`, under the same licence: see [`assets/fonts/LICENSE-IBM-VGA.txt`](assets/fonts/LICENSE-IBM-VGA.txt).

An app that ships the built-in font has to credit it and keep it under that licence. The MIT licence doesn't cover it.
