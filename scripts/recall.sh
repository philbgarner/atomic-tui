#!/usr/bin/env bash
# recall.sh — search past plans and process notes by meaning, without reading them whole.
#
#   scripts/recall.sh "clicks passing through windows"     # best 8 matches as pointers
#   scripts/recall.sh "glyph atlas fallback" --top 3        # fewer matches
#   scripts/recall.sh "resize drops the last row" --json     # one JSON object per match
#   scripts/recall.sh "focus" --per-file 0                  # all matches from one plan too (default 2)
#   scripts/recall.sh --status                              # what is indexed, what is stale
#   scripts/recall.sh --build                               # re-embed everything from scratch
#
# Each match is "path | lines S-E | ~N tokens | score | title": read the lines you need with
# sed -n 'S,Ep' path. Searches PROCESS_NOTES.md and plans/completed/*.md; changed files are
# re-embedded before each search. Embeddings: nomic-embed-text in Ollama on llmhost, on its CPU.
#
# Exit: 0 found, 1 nothing found, 2 usage/error.
exec node "$(dirname "$0")/recall.mjs" "$@"
