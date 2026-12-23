## Feature: Project setup
## Complexity: Moderate
## Recommended Model: sonnet

## Description
Set up the `atomic-tui` package: TypeScript, a library build with a core entry and a React entry, tests, lint and an
empty demo page. A host app installs it as a git dependency and it builds itself on install.

## Decided
- The host gets the library as a git dependency with version tags, built on install by `prepare`. `dist/` is not in git.
  There is no GitHub remote yet; Phil must create it.
- The core is built as ESM and IIFE (`window.AtomicTui`). The React layer is ESM only.
- The library code has no licence yet (`UNLICENSED`, `private: true`). The font stays CC BY-SA 4.0.

## Affected Files
- `package.json`, `package-lock.json`: new package.
- `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `tsconfig.build.json`: type-check and declaration output.
- `vite.config.ts` (demo), `vite.lib.config.ts` (library), `vitest.config.ts`, `eslint.config.js`.
- `src/core/index.ts`, `src/core/index.test.ts`, `src/react/index.ts`.
- `demo/index.html`, `demo/main.tsx`, `demo/App.tsx`.
- `DOCUMENTATION.md`, `README.md`: install, entry points, commands.
- `.gitignore` already ignores `node_modules`, `dist` and `*.tsbuildinfo`; no change expected.

## Run Order
This plan is first of four: 1 project-setup, 2 text-buffer, 3 glyph-atlas, 4 shader-renderer. Each later plan adds its
exports to `src/core/index.ts`.

## Implementation Steps
Tool versions mirror the dc-edit repo (`~/repos/roguelike-dc-edit`, read only).

1. `package.json`:
   - `"name": "atomic-tui"`, `"version": "0.1.0"`, `"private": true`, `"license": "UNLICENSED"`, `"type": "module"`,
     `"engines": { "node": ">=22.12" }`.
   - `"exports"`:
     - `"."`: `{ "types": "./dist/types/core/index.d.ts", "import": "./dist/index.js" }`
     - `"./react"`: `{ "types": "./dist/types/react/index.d.ts", "import": "./dist/react.js" }`
     - `"./iife"`: `"./dist/atomic-tui.iife.js"`
     - `"./package.json"`: `"./package.json"`
   - `"files": ["dist", "DOCUMENTATION.md"]`. The glyph-atlas plan appends the font licence and credit here.
   - `"scripts"`:
     - `"dev": "vite"`
     - `"build": "tsc -b && npm run build:lib"`
     - `"build:lib": "vite build -c vite.lib.config.ts && vite build -c vite.lib.config.ts --mode iife && tsc -p tsconfig.build.json"`
     - `"prepare": "npm run build:lib"`
     - `"test": "vitest run"`
     - `"lint": "eslint ."`
     - The glyph-atlas plan adds `"bake:font"`. It must never be part of `build`, `build:lib` or `prepare`.
   - `"peerDependencies": { "react": "^19.0.0" }`,
     `"peerDependenciesMeta": { "react": { "optional": true } }`. No runtime `dependencies`.
   - `"devDependencies"`: `typescript ^6.0.3`, `vite ^8.0.1`, `vitest ^5.0.5`, `@vitejs/plugin-react ^6.0.1`,
     `eslint ^9.39.4`, `@eslint/js ^9.39.4`, `typescript-eslint ^8.73.0`, `globals ^17.4.0`,
     `eslint-plugin-react-hooks ^7.0.1`, `eslint-plugin-react-refresh ^0.5.2`, `react ^19.2.4`, `react-dom ^19.2.4`,
     `@types/react ^19.2.14`, `@types/react-dom ^19.2.3`, `@types/node ^24`.
2. TypeScript configs:
   - `tsconfig.json`: `{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }] }`.
   - `tsconfig.app.json`: `target` and `lib` ES2022 (plus `DOM`, `DOM.Iterable`), `module: "ESNext"`,
     `moduleResolution: "bundler"`, `jsx: "react-jsx"`, `strict`, `isolatedModules`, `moduleDetection: "force"`,
     `skipLibCheck`, `resolveJsonModule`, `noEmit`, `types: ["vite/client"]`,
     `tsBuildInfoFile: "./node_modules/.tmp/tsconfig.app.tsbuildinfo"`,
     `paths: { "atomic-tui": ["./src/core/index.ts"], "atomic-tui/react": ["./src/react/index.ts"] }`,
     `include: ["src", "demo"]`.
   - `tsconfig.node.json`: same module settings, `lib: ["ES2022"]`, `types: ["node"]`, `noEmit`, its own
     `tsBuildInfoFile`, `include: ["vite.config.ts", "vite.lib.config.ts", "vitest.config.ts"]`.
   - `tsconfig.build.json`: extends `./tsconfig.app.json`; `noEmit: false`, `declaration: true`,
     `emitDeclarationOnly: true`, `rootDir: "src"`, `outDir: "dist/types"`, `paths: {}`, `include: ["src"]`,
     `exclude: ["src/**/*.test.ts"]`.
3. `vite.lib.config.ts`: `defineConfig(({ mode }) => ...)`, `publicDir: false`, `build.sourcemap: true`,
   `build.outDir: "dist"`. Entry paths come from `fileURLToPath(new URL(..., import.meta.url))`.
   - `mode !== "iife"`: `emptyOutDir: true`; `lib.entry: { index: src/core/index.ts, react: src/react/index.ts }`;
     `formats: ["es"]`; `fileName: (_format, name) => name + ".js"`; externalise everything matching
     `/^react(-dom)?($|\/)/`. Both entries are built in one pass so that they share one copy of the core. Never build
     the React entry on its own: a second copy of the core would break any module-level state.
   - `mode === "iife"`: `emptyOutDir: false`; `lib.entry: src/core/index.ts`; `name: "AtomicTui"`; `formats: ["iife"]`;
     `fileName: () => "atomic-tui.iife.js"`; no externals.
4. `vite.config.ts` (demo only): `root: "demo"`, `plugins: [react()]`, `resolve.alias` as an array with exact matches:
   `{ find: /^atomic-tui$/, replacement: <src/core/index.ts> }` and
   `{ find: /^atomic-tui\/react$/, replacement: <src/react/index.ts> }`.
5. `vitest.config.ts`: `test: { include: ["src/**/*.test.ts", "scripts/**/*.test.ts"], environment: "node" }`.
   Standalone; it doesn't merge the demo config.
6. `eslint.config.js`: flat config modelled on dc-edit's.
   - `globalIgnores(["dist", ".cache", "node_modules"])`.
   - `**/*.{js,mjs}`: `js.configs.recommended`.
   - `**/*.{ts,tsx}`: `js.configs.recommended`, `tseslint.configs.recommended`; `no-unused-vars` as in dc-edit
     (`varsIgnorePattern: "^[A-Z_]"`, `argsIgnorePattern: "^_"`).
   - `src/react/**` and `demo/**`: add `reactHooks.configs.flat.recommended`; `demo/**` also
     `reactRefresh.configs.vite`. Don't copy dc-edit's rules downgraded to `warn`.
   - `*.config.{js,ts}` and `scripts/**/*.{js,mjs,ts}`: `globals.node`. `src/**` and `demo/**`: `globals.browser`.
   - `src/core/**/*.ts`: `no-restricted-imports` as an error, with
     `patterns: [{ group: ["react", "react/*", "react-dom", "react-dom/*", "**/react", "**/react/**"], message: "The core never imports React." }]`.
   - The existing `scripts/*.mjs` files must lint with 0 errors; prefer a config change to editing them.
7. `src/core/index.ts`: `export const VERSION: string = '0.1.0';`
8. `src/core/index.test.ts`: import `pkg` from `../../package.json` and `VERSION` from `./index`;
   `expect(VERSION).toBe(pkg.version)`.
9. `src/react/index.ts`: `export { VERSION } from '../core/index';`
10. `demo/index.html`: `<!doctype html>`, `lang="en"`, charset and viewport meta, title `atomic-tui demo`, a `<style>`
    with `html, body, #root { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }`,
    `<div id="root"></div>`, `<script type="module" src="./main.tsx"></script>`.
11. `demo/App.tsx`: `export function App(): null`, which sets `document.title` to `` `atomic-tui demo ${VERSION}` ``
    in a `useEffect` (`VERSION` from `atomic-tui`) and returns `null`.
12. `demo/main.tsx`: `createRoot` on `#root` (throw an `Error` if it is missing), render `<App />` in `<StrictMode>`.
13. `DOCUMENTATION.md` section 1 and `README.md`, as below. In `README.md` also change the "no code yet" status line.
14. Run `npm install`, `npm test`, `npm run lint`, `npm run build`. Check that `dist/` holds `index.js`, `react.js`,
    `atomic-tui.iife.js` and `types/{core,react}/index.d.ts`. Check the lint boundary once by adding
    `import 'react'` to the core entry, seeing lint fail, and removing it.
15. Check the git dependency install without committing in this repo: copy the tracked and new non-ignored files
    (`git ls-files --cached --others --exclude-standard`) to a temporary directory outside the repo, `git init` and
    commit there, then in a second temporary directory `npm init -y` and
    `npm install git+file:///<first directory>`. Confirm that `node_modules/atomic-tui/dist` exists,
    `node --input-type=module -e "import('atomic-tui').then(m => console.log(m.VERSION))"` prints `0.1.0`, and the
    same works for `atomic-tui/react` once `react` is installed.

## Public API / Documentation Changes
- New: `VERSION: string`, exported from `atomic-tui` and `atomic-tui/react`.
- `DOCUMENTATION.md` section 1: install line
  (`"atomic-tui": "github:philbgarner/atomic-tui#v0.1.0"`, marked as needing the remote and tag first); the three
  entry points (`atomic-tui`, `atomic-tui/react`, `atomic-tui/iife` giving `window.AtomicTui`); React 19 is an
  optional peer dependency needed only for `atomic-tui/react`; TypeScript hosts need
  `moduleResolution: "bundler"`; `VERSION`.
- `README.md`: the `npm run dev`, `test`, `lint` and `build` commands.

## Compatibility
None needed.

## Tests
- `src/core/index.test.ts`: `VERSION` equals the `package.json` version.

## Edge Cases & Notes
- A git install clones the repo, installs `devDependencies`, runs `prepare`, then keeps only what `files` lists. So the
  build may use any tracked file but nothing outside the repo. In particular it must not need the font pack in
  `~/Downloads`: the glyph-atlas plan has to commit its baked output.
- `private: true` stops publishing to npm but not git installs.
- Newer npm releases tighten git dependencies and their install scripts. If the host's install skips `prepare` or
  refuses the git URL, the host has to allow it in its own npm settings. Note what step 15 shows with npm 11.6.
- Don't create empty `buffer/`, `glyphs/`, `font/` or `render/` folders; the later plans create them.
- Releasing means bumping `version` and `VERSION` together (the test enforces it) and tagging `vX.Y.Z`. Don't create
  the tag or the remote while building this plan.

## Testing Notes
Run `npm run dev` and open the page: a plain black full-window page, the tab title `atomic-tui demo 0.1.0`, and no
console errors. Then `npm test`, `npm run lint` and `npm run build` should all pass. Before the host app can install
it, create the `philbgarner/atomic-tui` GitHub repo, push, and tag `v0.1.0`.
