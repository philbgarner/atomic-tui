# Process Notes

A log of how the feature pipeline (`/plan-features` → `/run-planned-features`) is working, so the skills improve
over time. The skills write the entries; Phil approves the proposals. The skills came from the dc-edit repo on
2026-12-22, and its history stays there.

- **Run entries** are added by each skill at the end of a run: what caused friction, and at most 3 proposals.
- **Manual testing feedback** records bugs Phil finds after a run, with the step that should have caught them.
- **Proposals** end with `[ Approved = NO ]`. Change it to `YES` to accept one. The next skill run applies approved
  proposals to the skill files and marks them `[ Applied YYYY-MM-DD ]`. Set `[ Rejected ]` to drop one.

Proposal rules: only propose a change when a problem was costly or has happened twice. Prefer rewording or deleting a
rule over adding one. Never edit a skill without an approved proposal.

## Token usage

`scripts/agent-usage.py` reads this repo's Claude Code transcripts and prints each agent's tokens. **cost** is
input-equivalent tokens: fresh input x1, cache writes x1.25, cache reads x0.1, output x5. Use it to compare runs, not
as a bill. Compare a run with `scripts/agent-usage.py --since <run start>`.

**Baseline, from dc-edit** (a much larger repo, so expect less here at first):

- Median cost per agent: opus build 2.2M, sonnet build 0.36M, scout 0.26M, medium code review 0.38M.
- **Reading the past, before recall:** about 1.5k tokens per scout.

## Manual testing feedback

| Date | Feature | Bug | Should have been caught by |
|------|---------|-----|----------------------------|

## Runs

### 2026-12-22: /run-planned-features, batch 7 (form inputs, demo host)

- **What happened**
  - No agent brought back a question. All 13 plans are built.
  - Form inputs: the plan relied on the browser's undo, which in Chromium undid text in another field of the page. The agent gave the
    controls an undo of their own.
  - **The form review found 10 problems; all are fixed.** Two came from my fixes to the HUD pieces. The last review found 2 more, both
    in my fixes for the form review. Those last two fixes have tests but no review.
  - Demo host: the plan missed that the game doesn't release its WebGL context, and that one frame after a resize is too early to
    measure. Afterwards I added a check so that other websites can't load the private game files from the dev server.
  - Timed browser scripts failed at random while the machine was busy. Longer waits and a frozen copy settled each case.
  - Tiers: form inputs Complex, opus, 26 min, 319k tokens, review 266k. Demo host Moderate, sonnet, 16 min, 230k, review 263k. Both fitted.
  - Untested: Firefox, Safari, real input methods, phone keyboards, a real GPU, and a level that Phil has exported.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:** none new.

### 2026-12-22: /run-planned-features, batch 6 (HUD pieces)

- **What happened**
  - No agent brought back a question. The agent improved the plan where it was wrong (a small loss during a gain made the bar jump) and
    named three limits. One is fixed: a scroll box now follows the cursor of a tall grid or list (`input.reveal`).
  - **The review found 6 problems, all fixed with tests.** Two were in my own fixes for batch 5: a long list left no room for a dialog's
    message, and a new message opened half-way down. **Fixes made after a review need a review of their own**; I put them in the next one.
  - One finding went against the plan: a drag began at the first cell, so a hand that shakes lost its click. Now a release in the slot
    that the pointer never left is a click.
  - **Browser checks broke when another agent saved files.** They pass on a frozen copy of `src/` and `demo/` in the scratchpad.
  - Tier: Complex, opus, 17 min, 289k tokens; review 225k. It fitted.
  - Untested: real touch, other browsers, a real GPU, how colours and timings feel.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:** none new.

### 2026-12-22: /run-planned-features, batch 5 (menus and buttons)

- **What happened**
  - No agent brought back a question. The agent merged the plan's order rules with the code that had changed since, and its own browser
    check found that the arrows skipped the page of a tabs control.
  - **The review found 7 real problems.** All are fixed with tests. Two were dialogs on a small screen, where buttons lost all their room
    but still answered Enter. The others: an old handler kept by a part, a second Enter before the next frame, a list that selects
    before the click, a disabled tabs control that changes page, a submenu that comes back.
  - Every plan so far had been checked on a roomy screen. The later agents are now told to try 40 x 12 too.
  - Tier: Complex, opus, 22 min. It fitted. No check was failing at hand-over.
  - The browser scripts fail now and then while another agent is working: they wait 30 ms, or the page reloads when a file is saved.
  - Untested: real touch, other browsers, a real GPU.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:** none new.

### 2026-12-22: /run-planned-features, batch 4 (windows and text)

- **What happened**
  - No agent brought back a question. The agent changed the plan where windows sit inside windows: events travel outwards through the
    tree, so a press on an inner window would have dragged or closed the outer one.
  - **The review found 9 real problems.** All are fixed with tests. Most came from following the plan's formula exactly: a thumb that
    jumps on a sideways move, a click on the title that unpins a window, arrows that scroll the focused control out of view, an offset
    limited by the last layout. The others: keys that reach a window while it closes, and a cancelled drag the host never hears of.
  - Tier: Complex, opus, 16 min. It fitted. No check was failing at hand-over.
  - Untested: a real GPU, other browsers, a pen, and how the animations feel.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:** none new.

### 2026-12-22: /run-planned-features, batch 3 (input and focus)

- **What happened**
  - No agent brought back a question. The agent did report one conflict between the plan's event table and a decision: touches that start
    on the UI still sent the game `touchmove` and `touchend`. The decision won, and they are now taken.
  - **The review found 11 real problems.** One, the side of a second finger, was already being fixed with the touch events. All are fixed
    with tests. They were about browser behaviour that the plan didn't mention: clicks made with the keyboard, pointer lock, AltGr on
    Windows, a release that the browser keeps to itself. The others were held keys when the keyboard changes hands twice, nested
    scrolling, and `owns` asked before the event was handled.
  - Tier: Complex, opus, 16 min. It fitted. No check was failing at hand-over.
  - Untested: Firefox, Safari, a real touch screen, pen or touchpad, alt-tab. Two fingers, pointer lock, AltGr and the swallowed release
    have unit tests only.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:** none new.

### 2026-12-22: /run-planned-features, batch 2 (animation, shader effects, React layer)

- **What happened**
  - No agent brought back a question. The React layer's paint pass had never been tried when it was planned. The agent built it with
    small additions only: hooks may change the tree several times within one pass, and new effects are added before old ones go.
  - **The reviews found 12 real problems the agents' checks missed, 6 in animation and effects and 6 in the control tree.** All are
    fixed with tests, except that effects on a layer far bigger than the screen still use a lot of GPU memory; when that memory runs
    out, the layer is now drawn without its effects instead of vanishing.
  - Most came from two gaps in the plans. One is what happens after host code throws in a callback. The other is several things
    meeting: a see-through container over a control, a layer inside an animated panel, a window inside a window, the host's own layers
    between ours. The plans describe each part alone.
  - `passThroughPainter` from the React layer plan is gone. The buffer now records which control drew each cell, in the word that was
    reserved for it.
  - Tiers: animation Moderate, sonnet; effects Complex, opus, 11 min; React layer Complex, opus, 14 min. All fitted. No check was
    failing at hand-over.
  - Untested: a real GPU, Firefox, Safari, device pixel ratios other than 1 with effects, and how the motion feels.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:** none new.
- **Token usage:** animation 0.48M, effects 0.60M, React layer 1.12M, reviews 0.44M and 0.55M: 3.19M in total.

### 2026-12-22: /run-planned-features, batch 1 (project setup, text buffer, glyph atlas, shader renderer)

Phil set a goal to build every plan, so the pick in Step 2 was skipped. The plans depend on each other, so the agents ran one after
another.

- **What happened**
  - **Local model:** `barrow ask --step N` sent the wrong text, because it only finds steps written as `N.` and the plans use `### N.`
    headings. Its three drafts were junk. Phil then said to stop using it: it is too small. None of its output was kept, and every step
    went to an agent.
  - No agent brought back a question. Deviations were small: Vite 8 calls the setting `rolldownOptions`, and `coverage()` of an emoji
    would have been `'exact'` by the plan's literal rule.
  - **The review found 7 real problems the agents' checks missed.** Three followed the plan's exact rule or a gap in it: `≰` shown as
    `≤`, invisible characters shown as `�`, and fonts that bake but don't load. The others: every baked font labelled CC BY-SA, spaces
    without a bitmap, two renderers in one container, and a wrong sentence about joined lines in the docs. All are fixed.
  - The renderer agent compared screenshots with a CPU drawing of the same layers, on software WebGL2. A real GPU, Firefox and
    Safari are untested.
  - Tiers: setup Moderate, sonnet, 2 min; buffer and atlas Moderate, sonnet, one agent, 7 min; renderer Complex, opus, 11 min. All
    fitted. No check was failing at hand-over.
- **Manual testing feedback:** none yet; Phil hasn't tested.
- **Proposals:**
  - Remove the local model from both skills: the split at the start of Step 4, and its lines in Steps 7 and 8, in
    `run-planned-features`; the 7B sentence in the Step 5 constraints of `plan-features`. `CLAUDE.md`'s "The local LLM" section needs the
    same edit, by Phil or on his word. `scripts/recall.sh` uses a different model and stays. [ Applied 2026-12-22 ]
- **Token usage:** setup 0.15M, buffer and atlas 0.69M, renderer 0.55M, review 0.34M: 1.73M in total, against dc-edit medians of
  0.36M for a sonnet build and 2.2M for an opus one.

### 2026-12-22: /plan-features, batch 3 (windows and text, menus and buttons, HUD pieces, form inputs, demo host)

- **What happened**
  - Windows and Menus each wanted a hook to place a floating control. The main session merged them into one, `placeFloat`.
  - The HUD scout found that parts of a control without `content()` never get laid out. The Menus plan fixes that in `layoutTree`.
  - Demo host was written before the four control plans, so its assumed names were corrected in Step 6. The check also found a
    bug: a menu calls `onSelect` and then `onClose`, so choosing Options would have opened and closed it at once.
  - The four control ideas were scouted as Moderate on sonnet and all came back Complex for the build. Demo host was scouted as
    Complex on opus and came back Moderate.
  - The Step 6 check was by reading. No code exists, so nothing was compiled or run against the plans.
- **Manual testing feedback:** none; nothing is built yet.
- **Proposals:** none.
- **Token usage:** the four control scouts on sonnet: 0.59M (12 turns), 0.81M (19), 0.82M (17) and 0.71M (13); demo host on opus:
  0.92M (16). Total 3.85M, median 0.81M, against the 0.26M median scout. 7 recalls (~8.4k) and 8 history reads (~14.2k), about 2.8k
  of history per scout against 1.5k. Nothing has been built here, so recall had no past plan or bug from this repo to find.

### 2026-12-22: /plan-features, batch 2 (animation, shader effects, React layer, input)

- **What happened**
  - The React layer and Input scouts each designed their own registry of controls. The main session chose one (the React
    layer's `UiNode` tree) before Phase 2, and both plans match it.
  - The Animation scout needed a third frame phase, `"paint"`, so the finished Shader renderer plan was edited. Planning
    in dependency batches made that a small edit instead of a conflict.
  - Animation's rule about comparing layer positions was sent to the React layer scout while it was still writing.
  - Scouts prototyped the risky parts (browser hover and drags, React child order, reading a WebGL canvas), which
    changed the designs. The paint pass in `ui.ts` is the main part that was not tried.
  - Animation was scouted as Complex and came back Moderate for the build.
  - `agent-usage.py --kind scout` missed these scouts: it recognises them by the start of the prompt, which was reworded.
- **Manual testing feedback:** none; nothing is built yet.
- **Proposals:** none.
- **Token usage:** all four on opus: 0.82M (15 turns), 0.60M (16), 0.40M (10) and 0.83M (20), median 0.71M; 7 recalls
  (~13.0k) and 8 history reads (~20.8k). Well above the 0.26M median scout and the 1.5k tokens of history per scout: they
  read four long plans and ran prototypes. The precedents they named came from dc-edit, not from this repo's recall.

### 2026-12-22: /plan-features, batch 1 (project setup, text buffer, glyph atlas, shader renderer)

Phil set a goal to plan every idea, so the pick in Step 2 was skipped and the ideas are planned in dependency order.

- **What happened**
  - The four plans depend on each other's types, so the main session wrote one shared contract (cell format, folders,
    layer, atlas and scheduler API) for Phase 2. All four matched it.
  - Fixed in Step 6: the renderer imported `CELL_W`/`CELL_H`, but the atlas exports `CELL_WIDTH`/`CELL_HEIGHT`.
  - A question to Phil was partly wrong: it said the font has no heart or tick, but it has `♥` and `✓`. The text buffer
    scout caught it; Phil was told and his answer (no extra glyphs) stands.
  - Text buffer and Glyph atlas were scouted as Complex on opus and came back Moderate for the build.
- **Manual testing feedback:** none; nothing is built yet.
- **Proposals:** none.
- **Token usage:** project setup sonnet, 8 turns, 0.24M, 1 recall (~2.1k), 1 history read (~2.5k). The other three on
  opus: 0.42M (13 turns), 0.32M (8 turns) and 0.49M (14 turns); 3 recalls (~2.5k) and 6 history reads (~12.0k) between
  them. That is above the 0.26M median scout and the 1.5k tokens of history per scout. No past plan exists in this repo
  for recall to find; the precedents named came from reading the dc-edit repo.
