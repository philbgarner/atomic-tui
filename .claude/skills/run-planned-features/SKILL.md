---
name: run-planned-features
description: List the plans waiting in plans/, let Phil pick which to build in chat, settle any open questions inline, implement each with one agent on its recommended model, review, then archive finished plans to plans/completed/. Use when Phil says "run planned features" or runs /run-planned-features. If Phil types a near-miss like "run-plan-features", check the state: plan files waiting in plans/ mean this skill; otherwise ideas in POTENTIAL_FEATURES.md mean plan-features.
---

# run-planned-features

You are building the planned features for `atomic-tui`, a text-mode UI library. Phil chooses which ones in
chat. Run this in the main session, because it asks Phil questions.

## Step 0: Apply approved process improvements

Read `PROCESS_NOTES.md`. For each proposal marked `[ Approved = YES ]` (case-insensitive):

1. Apply it to the skill files in `.claude/skills/` with small, exact edits. Keep the skills short: when a proposal
   replaces a rule, remove the old one.
2. Change its tag to `[ Applied YYYY-MM-DD ]`.

Tell Phil which proposals you applied, then continue. Leave `NO` and `Rejected` proposals alone.

## Step 1: List the plans

The plan files in `plans/*.md` (not `plans/completed/`) are the queue. `PLANNED_FEATURES.md` is only an index. If the
two disagree, go by the folder, and fix the table in Step 6.

For each plan, read its `## Feature`, `## Complexity`, `## Recommended Model` and `## Run Order` sections. Older plans
may give the model only in the table or in the Complexity line. Use Opus wherever a plan says Fable, and mention the swap
in the report. A plan whose sections are still `(pending)` is a stub:
list it but don't offer it, and say it needs `/plan-features` to finish it.

Show Phil a numbered list in chat: the feature name, one line on what it does, its complexity and model, and any run
order or dependency between plans.

If there are no plans, say so, offer to run `/plan-features`, and stop.

## Step 2: Phil picks

Ask which plans to build with `AskUserQuestion`, `multiSelect: true`:

- Give 4 plans per question, with up to 4 questions per call.
- If there's only 1 plan, ask a single yes/no question.
- If there are more than 16, ask Phil to reply with the numbers.
- If he picks nothing, stop.

If he picks a plan without one it depends on (per its Run Order), point that out and ask whether to add it.

## Step 3: Settle open questions

Read each picked plan in full. Its `## Decided` section, any `## Phil's Answers` section and any inline `[ ... ]`
answers (older plans) are final. For anything else left open (an `## Open Questions` list, or an "Open Question"
named in Edge Cases), ask Phil with `AskUserQuestion` before building:

- Name the feature in each question text, and use its short name as the header.
- Put the plan's default first, marked "(Recommended)". Keep each question self-contained: say what the choice
  changes in plain words.
- Up to 4 questions per call; make several calls if needed. Drop any an earlier answer already settles.
- If an answer to one plan implies a policy another picked plan decides differently, ask Phil which applies to both.

Then write his answers into each plan's `## Decided` section (create it if missing), fold them into the affected
sections, and remove the answered Open Questions, so the agent and the archived plan both have them.

## Step 4: Implement

First, split off what the local model can do. Skip this split, and give every step to the agent, if
`LOCAL_LLM.md` is missing (local only, not in git) or `barrow --check` fails. Otherwise read `LOCAL_LLM.md`. For
each picked plan, go through its `## Implementation Steps` and pick out
steps that are **one self-contained job in one new file**: a pure function from a spec the plan spells out, a vitest
file for a function the plan gives in full, or boilerplate that copies an entry the plan shows. Only take a step
whose imports already exist in the tree, so it doesn't wait on another step. Leave everything else to the agent —
any step that edits an existing file, spans files, needs the rest of the repo read, or changes the
public API.

For each qualifying step, check the target file doesn't exist yet, then run
`barrow ask --plan plans/<slug>.md --step N > path/to/new-file.ts` (redirect, don't paste — pasting costs
more tokens than writing the file yourself). Never redirect onto an existing file: it would replace the whole file.
Then run `npx tsc -b`. If it needs more than one correction, delete the file and give that step to the agent instead.

Tell the agent which steps you already did and what you changed, so it doesn't redo them.

Then group the plans before spawning anything. Two plans whose `## Affected Files` both name a core file
(the text buffer, the renderer, input, or any file over ~500 lines) go to
**one agent that implements both in order**, not one agent each. Every agent that reads
a big file pays for all of it again, so two agents sharing it cost twice what one agent doing both jobs
costs. Group by shared core file, keep each group's plans in their Run Order, and run the groups in parallel.
`DOCUMENTATION.md` alone doesn't group plans: agents edit it by section through `scripts/doc-find.sh`, so parallel
edits rarely collide.

Spawn one `general-purpose` agent per group, using the highest recommended model among that group's plans, in the
background.

Each agent's prompt must say:

- Which plan file or files to implement, in Run Order for a group. Each plan's Decided section is final.
- Which other agents are editing the same working tree, and which files they're likely to touch. Agents must re-read a
  file before editing it, use small exact-match edits, and never revert or overwrite changes they didn't make.
- If it hits a design question the plan doesn't answer and no sensible default covers, it should stop and report the
  question with 2–4 options, not guess. Ask Phil with `AskUserQuestion`, then `SendMessage` his answer back to that
  agent (and add it to the plan's Decided section).
- Add or update the vitest tests the plan lists, next to the code (`*.test.ts`). Don't add dev or debug keys, because
  Phil tests manually in the demo.
- The core never imports React, and nothing imports or is named after a game or its runtime. Only the demo host may
  load a game bundle. Controls are drawn with glyphs in the text buffer, never with CSS borders, SVG or DOM text.
- **Read narrow, not whole.** Never read a file over ~500 lines whole. Use `grep -n <symbol>` to find the
  region, then `sed -n 'A,Bp'` (or the Read tool's offset/limit) for about 40 lines around it. Read a whole
  file only when it is small or you genuinely need all of it.
- Any change to the public API (methods, events, components or exported types) must be reflected in
  `DOCUMENTATION.md`, so the host has no hidden members or methods. **Don't read `DOCUMENTATION.md` whole once it is
  long.** Run `scripts/doc-find.sh <symbol>` to find where a thing is documented, then
  `scripts/doc-find.sh --section <number>` for just the part you need to edit.
- Don't commit, and don't edit `PLANNED_FEATURES.md` or `POTENTIAL_FEATURES.md`.
- Robustness rules for anything that handles authored or host-supplied data:
  - Never execute strings: no `eval`, `new Function` or string `setTimeout`. Parse authored text such as conditions
    into data, and evaluate the data.
  - Dictionaries keyed by user text (names, ids, theme keys) use a `Map`, or build objects with
    `Object.fromEntries` and test membership with `Object.prototype.hasOwnProperty.call`. Never `obj[userKey] = v`
    on a plain object, or `key in obj`, because of `__proto__`, `constructor` and `toString`.
  - Validate host input at the library's boundary (options, public methods) and throw readable `Error`s.
- Run the checks scoped to the files you changed — a full `npx vitest run` prints ~5,700 tokens and a full
  `npm run lint` ~6,700 every time:
  - `npx tsc -b` (always full; silent when clean).
  - `npx vitest run <the test files for the files you changed>`, e.g.
    `npx vitest run src/core/buffer.test.ts` — include any new test files you created.
  - `npx eslint <the .ts/.tsx files you changed>` — include new files from `git ls-files --others --exclude-standard`.
  - `npm run build`.
  Lint must report 0 errors; don't add new warnings in files you touch. Then report the files changed, the check
  output, any deviations from the plan, what you couldn't cover with tests (for example anything that
  needs a canvas or WebGL), and a manual test checklist.

## Step 5: Verify and review

Once every agent has reported, run `npm run build`, then the checks scoped to the combined diff:
`git diff --name-only HEAD` plus `git ls-files --others --exclude-standard` for new files. Run `npx eslint` on the
changed `.ts`/`.tsx` files, and `npx vitest run` on the changed test files plus any test file next to a changed source
file. If a core file changed (the text buffer, the renderer, input, or any file over ~500 lines) or the scoped set is empty, run the full `npx vitest run` once instead. Fix or report any
errors. Lint must report 0 errors.

Then invoke the `code-review` skill at `medium` on the working tree. Check its findings, and the robustness rules from
Step 4, against the new code. Fix confirmed correctness findings yourself and re-run the checks. Report any you leave
unfixed, with the reason.

A feature counts as **completed** only if its agent finished the plan, the combined checks pass, and no confirmed
correctness finding is left unfixed. If it failed, was only partly done, or broke the build or tests, it isn't
completed: leave it in place and report why.

## Step 6: Archive and tidy

For each completed feature:

1. Move its plan into `plans/completed/` with the same filename. Use `git mv` if the file is tracked, otherwise
   plain `mv`.
2. Remove its row from `PLANNED_FEATURES.md`.
3. If its idea is still in `POTENTIAL_FEATURES.md`, delete the whole entry. Match by meaning, not exact wording, and
   ask Phil if you're unsure.

Make sure the `PLANNED_FEATURES.md` table matches the plans left in `plans/`. It has 4 columns:
`| Feature | Plan MD | Complexity | Model |`. If it's empty, leave a single `| No plans yet. | | | |` row.

## Step 7: Retrospective

Before the final report, add a dated entry under `## Runs` in `PROCESS_NOTES.md`, newest first, in the format the
existing entries use:

1. **What happened**: short bullets on friction in this run. Draw on:
   - each agent's deviations from its plan (a sign the plan was wrong or unclear);
   - questions agents had to bring back mid-build (a sign planning missed them);
   - the Step 5 review findings (what the agents' own checks missed);
   - anything the agents couldn't test;
   - anything you had to improvise because this skill didn't cover it;
   - which steps you gave the local model, and how much you had to fix afterwards (if it needed more than one
     correction, say so — that's a signal to narrow what this skill delegates);
   - for each feature: its tier, model and rough duration, whether that model fitted, and any failed checks.
   If the run had no friction, say so in one line.
2. **Manual testing feedback**: check `git log` since the previous entry for commits that fix features from earlier
   runs (their plans are in `plans/completed/`). Add a row to the Manual testing feedback table for each fix not
   already logged, with the step that should have caught it: plan, tests, review or agent rules.
3. **Proposals**: at most 3 skill changes, each tagged `[ Approved = NO ]`. Only propose when a problem was costly
   or appears twice (in this entry, an earlier entry, or the feedback table); run `scripts/recall.sh` on the problem
   to see whether it happened before. Prefer rewording or deleting a rule
   over adding one. Write ideas that are code, not process, as feature ideas instead.

Don't edit the skill files in this step.

## Step 8: Report to Phil

- Each feature implemented, and which model did it.
- Which steps the local model did, and what you had to correct.
- The decisions Phil made in Step 3 and mid-build, by feature.
- The key changes, including public API and `DOCUMENTATION.md` changes, and any deviations from the plan.
- The results of the build, test and lint checks, and the review findings (fixed or left).
- Anything the agents couldn't cover with tests.
- A combined manual test checklist for the demo.
- The plans moved to `plans/completed/`, and the entries removed from `PLANNED_FEATURES.md` and
  `POTENTIAL_FEATURES.md`.
- Anything left incomplete, and why.
- A one-line commit message with no newlines and no double quotes, ready to use.
- Any process proposals added in Step 7, and any applied in Step 0.

Don't commit unless Phil asks.
