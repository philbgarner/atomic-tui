# atomic-tui

A text-mode UI library: a plain TypeScript core (text buffer, WebGL shaders, controls) with a thin React layer.
`README.md` has the idea and `POTENTIAL_FEATURES.md` the decisions and the list of work.

Phil decides in chat. Don't commit unless he asks.

- **No game code here.** Nothing may import from, or be named after, the dc-edit runtime or any game. Only the demo
  host may load the runtime, as a built bundle.
- **The core never imports React.** The React layer may import the core, never the other way round.
- **Controls are drawn with glyphs** in the text buffer, never with CSS borders, SVG or DOM text.

## Workflow

- `/plan-features` turns ideas in `POTENTIAL_FEATURES.md` into plans in `plans/`.
- `/run-planned-features` builds the plans, then archives them to `plans/completed/`.
- `PROCESS_NOTES.md` holds the run retrospectives and the process proposals.

## Reading the docs

`DOCUMENTATION.md` is the public API. Once it is long, don't read it whole; use `scripts/doc-find.sh`:

```bash
scripts/doc-find.sh --toc              # sections, line ranges, real token cost
scripts/doc-find.sh createBuffer       # where a symbol is documented
scripts/doc-find.sh --section 2.1      # just that subsection
```

Always read the real section; never trust a summary of an API contract.

## Past plans and process notes

Before grepping `plans/completed/` or `PROCESS_NOTES.md`, ask `scripts/recall.sh` a vague question in your own words:

```bash
scripts/recall.sh "clicks passing through windows"        # 8 best matches as pointers
scripts/recall.sh "glyph atlas fallback" --top 3
```

Each line is `path | lines S-E | ~tokens | score | title`. Read only the lines you need (`sed -n 'S,Ep' path`). It
needs llmhost; if it exits 2, fall back to grep.

## The local LLM

A 7B model runs on a LAN box (free, separate from the Claude quota) for self-contained grunt work. `barrow --check`
verifies it. **Read `LOCAL_LLM.md` (local only, not in git) before delegating anything to it.** In short:

- It has **no tools and no file access**, and a 16k context. It only knows what you paste.
- It is good at one small pure function from a precise spec, a vitest file for a function you paste, and boilerplate
  that copies a visible pattern.
- It is bad at anything spanning files, async state, shaders, design decisions and API changes.
- **It obeys the spec exactly, including a wrong one**, and its output is **a draft, never a merge**. Redirect it into
  a new file, then type-check, test, lint and review it.

```bash
barrow ask --plan plans/x.md --step 3 > src/new-file.ts
```

If the box is down, do the work yourself. It is an optimisation, never a dependency.
