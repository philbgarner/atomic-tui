---
name: plan-features
description: List the ideas in POTENTIAL_FEATURES.md in chat, let Phil pick which to plan, ask him the design questions inline, then write plan files to plans/ and index them in PLANNED_FEATURES.md. Use when Phil says "plan features" or runs /plan-features, or asks to revise an existing plan. If Phil types a near-miss like "run-plan-features", check the state: plan files waiting in plans/ mean run-planned-features; otherwise ideas in POTENTIAL_FEATURES.md mean this skill.
---

# plan-features

You are turning Phil's ideas into implementation plans for `atomic-tui`, a text-mode UI library for the
web: a plain TypeScript core (text buffer, WebGL shaders, controls) with a thin React layer, used by a separate React
host app that also mounts a game's bundle.

Phil chooses in chat, not by editing files: you list the ideas, he picks, you ask him the design questions, and then
the plans get written. Run this in the main session, not as a subagent. Only the main session can ask Phil questions.

## Step 0: Apply approved process improvements

Read `PROCESS_NOTES.md`. For each proposal marked `[ Approved = YES ]` (case-insensitive):

1. Apply it to the skill files in `.claude/skills/` with small, exact edits. Keep the skills short: when a proposal
   replaces a rule, remove the old one.
2. Change its tag to `[ Applied YYYY-MM-DD ]`.

Tell Phil which proposals you applied, then continue. Leave `NO` and `Rejected` proposals alone.

## Step 1: List the ideas

Read `POTENTIAL_FEATURES.md`. Each top-level `- ` bullet under `## Ideas` is one idea, including the indented lines
under it. The sections above it (Decided, Proposed defaults, Known problems) apply to every idea and aren't ideas. Ignore
any `[ Approved For PLANNED_FEATURES = ... ]` tags: approval happens in chat, so every entry is a candidate.

Then check `plans/*.md` (not `plans/completed/`). If an idea already has a plan file, don't offer it. List it under
"Already planned" and offer to delete its entry from `POTENTIAL_FEATURES.md`.

Show Phil a numbered list in chat: one short line per idea in plain words, plus your size guess (Simple / Moderate /
Complex, see Step 3). Note ideas that depend on each other.

## Step 2: Phil picks

Ask which ideas to plan with `AskUserQuestion`, `multiSelect: true`:

- Each question allows 2 to 4 options, and each call allows up to 4 questions. Give 4 ideas per question, up to 16 per
  call, with headers like "Ideas 1-4", "Ideas 5-8".
- If there's only 1 idea, ask a single yes/no question.
- If there are more than 16, show the list and ask Phil to reply with the numbers.
- If he picks nothing, stop.

## Step 3: Scout each picked idea

First note the time (`date +%Y-%m-%dT%H:%M`); Step 8 measures the scouts from it. For each picked idea, spawn a `general-purpose` agent in the background, all in parallel, on the model for its size:

| Size | Model | Signals |
|------|-------|---------|
| Simple | haiku | One mechanic, touches 1–2 files, no new public API or core system |
| Moderate | sonnet | A new control or effect, a new public method or event, several files, or needs existing systems read to plan correctly |
| Complex | opus | A new core system, an architectural change, a change to the buffer format or the library ↔ host contract, a major integration across systems |

Don't use Fable: Opus stands in for it until Phil says otherwise.

Scout prompt (fill in the brackets):

> You are planning a feature for `atomic-tui` (the current repo): a text-mode UI library for the web, with a plain
> TypeScript core (text buffer, WebGL shaders, controls) and a thin React layer, used by a separate React host app that
> also mounts a game's bundle. Its public API is documented in `DOCUMENTATION.md`. Read `README.md`, `CLAUDE.md` and
> the Decided, Proposed defaults and Known problems sections of `POTENTIAL_FEATURES.md` first. Decided is final; if a
> proposed default affects this idea, confirm it or ask about it.
> The idea, in Phil's words: **[ENTRY TEXT]**
>
> [If other ideas are being planned in the same run: Other features are being planned alongside this one: [ONE LINE
> EACH]. Don't plan their work, but note where yours touches the same systems (events and payloads, control
> props, theme keys, shared helpers, input handling).]
>
> Phase 1, now: read the code this idea touches until you know how you'd build it. Run `scripts/recall.sh` with the
> idea in your own words and read the 2–3 best matches. Don't write any files yet. Reply with:
> 1. A short summary of how you'd build it and which files it touches. Name any past plan or manual-testing bug
>    that touched the same systems.
> 2. The design questions only Phil can answer: behaviour, numbers, scope, how it looks, the public API shape,
>    how it interacts with existing mechanics, and anything that breaks code already using the library. Leave out
>    anything the code or a sensible default settles. For each question give 2–4 concrete options, mark the one you'd
>    recommend, and say in one line why it matters. Aim for 0–4 questions, never more than 6.
>
> Phase 2 comes later: I'll send you Phil's answers, and then you'll write the plan.

## Step 4: Ask Phil the questions inline

Once all scouts have replied, compare their summaries first (the Step 6 checks): where two scouts would make
conflicting choices for the same kind of thing, turn that into one question for Phil naming both features.

Then ask the questions with `AskUserQuestion`, up to 4 per call:

- Each question stands on its own: name the feature in the question text, and use its short name as the header.
- Put the recommended option first, with "(Recommended)" at the end of its label.
- Make several calls if needed. Drop duplicates, and any an earlier answer already settles.

If Phil's "Other" answer is vague or opens a new question, ask a follow-up. Don't guess. Phil's answers are final:
write them into the plan exactly as given, and don't offer the default again.

## Step 5: Write the plans

Use `SendMessage` to send each scout Phil's answers (plus any cross-plan decisions that affect it), with:

> Phase 2: write `plans/[slug].md` (kebab-case from the feature name) in the format below. Plan only: don't change
> any code. If a new question comes up that only Phil can answer, don't guess: stop and reply with the question and
> its options, without writing the file.
>
> Constraints the plan must respect:
> - The core never imports React, and nothing imports or is named after a game or its runtime. Only the demo host may
>   load a game bundle.
> - Controls are drawn with glyphs in the text buffer, never with CSS borders, SVG or DOM text.
> - Any change to the public API (methods, events, components, exported types) must update `DOCUMENTATION.md`, so the
>   host has no hidden members or methods.
> - Logic stays in pure, framework-free modules with vitest tests next to them (`*.test.ts`).
> - Each `## Implementation Steps` entry is one file's worth of work, with signatures, return types and every branch
>   spelled out. `/run-planned-features` may hand a self-contained step to a local 7B model that follows a spec
>   exactly and cannot read the repo, so a vague step costs more than a detailed one.
>
> ```markdown
> ## Feature: [Name]
> ## Complexity: [Simple | Moderate | Complex]
> ## Recommended Model: [haiku | sonnet | opus]
> ## Description
> [1–3 sentences, in plain words]
>
> ## Decided
> - [each of Phil's answers, as a plain statement]
>
> ## Affected Files
> - `path/to/file.ts`: why it's touched
>
> ## Implementation Steps
> 1. ...
>
> ## Public API / Documentation Changes
> [New or changed methods, events and types, and which DOCUMENTATION.md sections to update. "None" if none.]
>
> ## Compatibility
> [What existing users of the library must change, if anything. "None needed" if nothing breaks.]
>
> ## Tests
> [The vitest cases to add or change.]
>
> ## Edge Cases & Notes
> ...
>
> ## Testing Notes
> Phil tests manually in the demo. Say what to try in a quick session.
> ```
>
> Reply with the file path when done.

If a scout comes back with a new question, ask Phil and send his answer back to it. Repeat until every plan is written.

## Step 6: Cross-plan consistency check

Read this run's plans together with the other plans still in `plans/`. Check:

- **Shared conventions:** event names and payload fields, control props, theme keys, shared helpers, and how
  input is claimed or passed through. The same kind of thing behaves the same way in
  every plan.
- **Overlapping files:** where plans edit the same core files (the text buffer, the renderer, input, or any file over ~500 lines), add a `## Run Order` section to each naming the order, so
  `/run-planned-features` runs them one after another. Sharing only `DOCUMENTATION.md` needs no Run Order.
- **Facts:** spot-check that the files and functions each plan names exist where it says.

Fix plain mistakes directly. A real design conflict goes to Phil with `AskUserQuestion`, then into both plans'
Decided sections.

## Step 7: Index the plans and clear the ideas

For each plan written:

1. Add a row to the table in `PLANNED_FEATURES.md`: `| Feature | [plans/slug.md](plans/slug.md) | Complexity | Model |`,
   with the run order in the feature name where there is one. If the table holds the `| No plans yet. | | | |`
   placeholder, replace it.
2. Delete the idea's whole entry from `POTENTIAL_FEATURES.md`, including its indented lines. Leave every other entry
   as it is.

Also add rows for any plan files in `plans/` that have no row yet, so the table matches the folder.

## Step 8: Retrospective

Before the final report, add a dated entry under `## Runs` in `PROCESS_NOTES.md`, newest first, in the format the
existing entries use:

1. **What happened**: short bullets on friction in this run: scouts that misread the code, plans fixed in Step 6,
   conflicts between plans, questions that should or shouldn't have been asked, anything this skill didn't cover,
   and whether each size and model fitted. If the run had no friction, say so in one line.
2. **Manual testing feedback**: check `git log` since the previous entry for commits that fix features from earlier
   runs (their plans are in `plans/completed/`). Add a row to the Manual testing feedback table for each fix not
   already logged, with the step that should have caught it: plan, tests, review or agent rules.
3. **Proposals**: at most 3 skill changes, each tagged `[ Approved = NO ]`. Only propose when a problem was costly
   or appears twice (in this entry, an earlier entry, or the feedback table). Prefer rewording or deleting a rule
   over adding one. Write ideas that are code, not process, as feature ideas instead.
4. **Token usage**: run `scripts/agent-usage.py --kind scout --since <the Step 3 time, minus 5 minutes>` (it matches
   an agent by its first transcript timestamp, which can be earlier than the time you noted). Add one bullet per
   scout: model, turns, cost, `recall` calls and `history` reads with their tokens. Then one line comparing them with
   the "Reading the past, before recall" baseline under `## Token usage`, and say whether each scout named a past plan
   or bug that recall found.

Don't edit the skill files in this step.

## Step 9: Report

Keep it short:
- Each plan written: its path, model, and one line on the approach.
- The decisions Phil made, grouped by feature, and any run order.
- Entries removed from `POTENTIAL_FEATURES.md`.
- Any process proposals added in Step 8, and any applied in Step 0.
- The Step 8 token usage line: the scouts' total cost and their recall and history counts against the baseline.
- An offer to run `/run-planned-features`.

Don't commit unless Phil asks.

## Revising an existing plan

When Phil answers a plan's questions or adds requirements after planning, revise the plan yourself rather than
re-running a scout:

1. Read the whole plan, including any `## Phil's Answers` section and inline `[ ... ]` answers (older plans).
2. Add each answer or requirement to its `## Decided` section (create it if missing).
3. Fold each one into every affected section, so no section contradicts another. Remove answered Open Questions; if
   a change raises a new question, ask Phil with `AskUserQuestion` rather than writing a default.
4. Re-run the Step 6 check against the other plans in `plans/`.
5. Re-rate the complexity; if the tier changes, update the plan header and the table row's model.
6. Tell Phil what changed.
