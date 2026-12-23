#!/usr/bin/env python3
"""agent-usage.py — token usage of /run-planned-features build agents, from Claude Code transcripts.

    scripts/agent-usage.py                      # every build agent, plus per-model averages
    scripts/agent-usage.py --since 2026-12-20T20:00
    scripts/agent-usage.py --kind all           # scouts and reviews too
    scripts/agent-usage.py --kind scout --split 2026-12-21T16:00   # medians before and after a change
    scripts/agent-usage.py --bugs               # manual-testing bugs by month and by the step that missed them
    scripts/agent-usage.py --kind all --where   # where each kind's input tokens come from (tests, reads, diffs...)
    scripts/agent-usage.py --local              # barrow's own log: local model runs, time and tokens
    scripts/agent-usage.py --kind all --json > usage.jsonl   # every row with every field, for later analysis

Reads ~/.claude/projects/<project>/<session>/subagents/*.jsonl for this repo. Each API message is counted once (by message id). "cost" is input-equivalent tokens at Opus/Sonnet price
ratios: fresh input x1, cache writes x1.25, cache reads x0.1, output x5. Use it to compare runs, not as a bill.

"recall" counts scripts/recall.sh calls; "history" counts reads and greps of plans/completed/ and PROCESS_NOTES.md
by other means (Read, Grep, cat/sed/grep in Bash). Each shows calls and the ~tokens their results returned
(chars / 4, like doc-find.sh), so you can see whether agents search the past with recall or by reading it.
A Bash command's whole output counts, so one that also greps src/ overstates "history" a little.

For deciding what the local model could take on:
- "local" counts barrow / local-llm.sh calls, "localFiles" the files written by `barrow ask ... > file`, and
  "rework" the Claude edits to those files afterwards anywhere in the same session (main or subagent), with the
  tokens Claude wrote fixing them. Low rework means delegation paid; high rework means the step was a bad pick.
- "wrote" is the ~tokens Claude itself wrote into files: Write content, Edit new text, and the whole text of Bash
  commands that write (heredocs, sed -i, python write_text), which agents use far more than Write. "wroteTests" is
  the Write/Edit part in *.test.* files. That output is billed at x5 and is what a local model could write instead.
- The "res_*" fields (--where) split the tokens tool results fed back by category: tests, lint (tsc/eslint), docs
  (doc-find or DOCUMENTATION.md), recall, git, plans (plans/ and the feature/process notes), local, read (Read tool,
  or sed/cat/grep and other read commands, mostly source), search (Grep/Glob), shell (anything else). A command
  chaining several jobs counts once, in the first category it matches in that order. Big, mechanical
  categories such as test output are the ones a local summariser could shrink.
Main /run-planned-features and /plan-features sessions are rows of kind "main", since local delegation happens there.
"""
import argparse, glob, json, os, re, statistics
from datetime import datetime, timezone

PROJECTS = [os.path.abspath(os.path.join(os.path.dirname(__file__), "..")).replace("/", "-").replace(".", "-")]
HISTORY = re.compile(r"plans/completed|PROCESS_NOTES\.md")
# Not reading the past: diffing this run's own edits, archiving a plan, writing a new file.
NOT_READS = re.compile(r"\bgit (diff|show|log|mv)\b|(^|[;&|]\s*)mv\b|\bcat\s*>|\btee\b")


def tool_kind(name: str, inp: dict) -> str:
    """'recall', 'history' (reading the past another way) or '' for a tool call."""
    if name == "Bash":
        cmd = inp.get("command", "")
        if "recall.sh" in cmd:
            return "recall"
        return "history" if HISTORY.search(cmd) and not NOT_READS.search(cmd) else ""
    if name == "Read":
        return "history" if HISTORY.search(inp.get("file_path", "")) else ""
    if name == "Grep":
        return "history" if HISTORY.search(str(inp.get("path", "")) + str(inp.get("glob", ""))) else ""
    return ""


def result_chars(content) -> int:
    if isinstance(content, str):
        return len(content)
    if isinstance(content, list):
        return sum(len(x.get("text", "")) for x in content if isinstance(x, dict))
    return 0


RES_KINDS = ["tests", "lint", "docs", "recall", "local", "git", "plans", "read", "search", "shell"]
# Running the local model (not reading its script): barrow or local-llm.sh as a command, env assignments allowed.
LOCAL = re.compile(r"(^|[;&|({]\s*)(\w+=\S*\s+)*(\S*/)?(barrow|local-llm\.sh)\b(?!\.)", re.M)
# ... and its output redirected into a file: the delegated file.
REDIRECT = re.compile(r"(?:^|[;&|({]\s*)(?:\w+=\S*\s+)*(?:\S*/)?(?:barrow|local-llm\.sh)\b[^>;&|\n]*>\s*([^\s;&|]+)", re.M)
# Bash commands that write files: the agent's own output, like Write and Edit.
WRITES = re.compile(r"<<\s*'?\w+|write_text\(|\.write\(|\bsed -i\b|\btee\b")
HEREDOC = re.compile(r"<<-?\s*(['\"]?)(\w+)\1.*?^\s*\2\s*$", re.S | re.M)


def shell_part(cmd: str) -> str:
    """A command without its heredoc bodies, whose text is data (a script), not commands."""
    return HEREDOC.sub("<<heredoc", cmd)


READ_VERBS = {"sed", "cat", "grep", "rg", "head", "tail", "awk", "wc", "ls", "find", "nl", "diff"}


def result_kind(name: str, inp: dict) -> str:
    """Which res_* bucket a tool call's result goes in."""
    if name == "Read":
        return "read"
    if name in ("Grep", "Glob"):
        return "search"
    if name != "Bash":
        return ""
    cmd = re.sub(r"^\s*cd \S+ (&&|;)\s*", "", inp.get("command", ""))
    for kind, pattern in (("tests", r"\bvitest\b|npm (run )?test\b"), ("lint", r"\beslint\b|npm run lint|\btsc\b"),
                          ("docs", r"doc-find|DOCUMENTATION\.md"), ("recall", r"recall\.sh"), ("git", r"^\s*git\b"),
                          ("plans", r"plans/|PROCESS_NOTES|POTENTIAL_FEATURES|PLANNED_FEATURES")):
        if re.search(pattern, cmd):
            return kind
    if LOCAL.search(shell_part(cmd)):
        return "local"
    words = cmd.split()
    return "read" if words and words[0] in READ_VERBS else "shell"


def kind_of(prompt: str) -> str:
    if "You are implementing" in prompt or re.search(r"implement(ing)? (the |the editor part of )?(plan|`plans)", prompt, re.I):
        return "build"
    if "You are planning a feature" in prompt:
        return "scout"
    if "review" in prompt[:400].lower():
        return "review"
    return "other"


def scan(since):
    rows, delegated, edits = [], [], []  # delegated: (session, time, target); edits: (session, time, path, chars)
    base = os.path.expanduser("~/.claude/projects")
    for proj in PROJECTS:
        files = [(f, False) for f in glob.glob(os.path.join(base, proj, "*", "subagents", "*.jsonl"))]
        files += [(f, True) for f in glob.glob(os.path.join(base, proj, "*.jsonl"))]
        for f, main_session in files:
            session = os.path.basename(f)[:-6] if main_session else os.path.basename(os.path.dirname(os.path.dirname(f)))
            msgs, prompt, t0, t1, cmds = {}, None, None, None, []
            pending, past = {}, {"recall": [0, 0], "history": [0, 0]}  # kind: [calls, result chars]
            res_of, res = {}, dict.fromkeys(RES_KINDS, 0)  # tool id -> bucket; bucket -> result chars
            local, wrote, wrote_tests = 0, 0, 0
            for line in open(f, encoding="utf-8"):
                try:
                    d = json.loads(line)
                except ValueError:
                    continue
                ts = d.get("timestamp")
                if ts:
                    t = datetime.fromisoformat(ts.replace("Z", "+00:00"))
                    t0 = t0 or t
                    t1 = t
                m = d.get("message") or {}
                if d.get("type") == "user" and prompt is None:
                    c = m.get("content")
                    if isinstance(c, list):
                        c = " ".join(x.get("text", "") for x in c if isinstance(x, dict))
                    prompt = c or ""
                if d.get("type") == "user" and isinstance(m.get("content"), list):
                    for b in m["content"]:
                        if not (isinstance(b, dict) and b.get("type") == "tool_result"):
                            continue
                        chars = result_chars(b.get("content"))
                        if b.get("tool_use_id") in pending:
                            past[pending.pop(b["tool_use_id"])][1] += chars
                        if b.get("tool_use_id") in res_of:
                            res[res_of.pop(b["tool_use_id"])] += chars
                if d.get("type") == "assistant":
                    if m.get("usage") and m.get("id"):
                        msgs[m["id"]] = (m["usage"], m.get("model") or "")
                    for b in m.get("content") or []:
                        if not (isinstance(b, dict) and b.get("type") == "tool_use"):
                            continue
                        inp = b.get("input") if isinstance(b.get("input"), dict) else {}
                        name = b.get("name", "")
                        if name == "Bash":
                            cmd = inp.get("command", "")
                            cmds.append(cmd)
                            if LOCAL.search(shell_part(cmd)):
                                local += 1
                                for target in REDIRECT.findall(shell_part(cmd)):
                                    delegated.append((session, t1, target.strip("'\"")))
                            elif WRITES.search(cmd):
                                wrote += len(cmd)
                        if name in ("Write", "Edit", "MultiEdit"):
                            path = inp.get("file_path", "")
                            n = len(inp.get("content", "") or inp.get("new_string", "")) + sum(
                                len(e.get("new_string", "")) for e in inp.get("edits", []) if isinstance(e, dict))
                            wrote += n
                            wrote_tests += n if ".test." in path else 0
                            edits.append((session, t1, path, n))
                        elif name == "Bash" and WRITES.search(inp.get("command", "")) and not LOCAL.search(shell_part(inp.get("command", ""))):
                            for target in re.findall(r"[\w./-]+\.\w+", inp.get("command", "")):
                                edits.append((session, t1, target if target.startswith("/") else "/" + target.lstrip("./"), len(inp["command"])))
                        rk = result_kind(name, inp)
                        if rk and b.get("id"):
                            res_of[b["id"]] = rk
                        tk = tool_kind(b.get("name", ""), inp)
                        if tk and b.get("id") not in pending:
                            pending[b.get("id")] = tk
                            past[tk][0] += 1
            if not msgs or not t0 or (since and t0 < since):
                continue
            if main_session and not re.search(r"run-planned-features|plan-features", open(f, encoding="utf-8").read(200000)):
                continue  # only the skill sessions; other chats in this repo aren't runs
            inp = sum(u.get("input_tokens", 0) for u, _ in msgs.values())
            cw = sum(u.get("cache_creation_input_tokens", 0) for u, _ in msgs.values())
            cr = sum(u.get("cache_read_input_tokens", 0) for u, _ in msgs.values())
            out = sum(u.get("output_tokens", 0) for u, _ in msgs.values())
            model = next((mo for _, mo in msgs.values() if mo and not mo.startswith("<")), "")
            plan = re.search(r"plans/([a-z0-9-]+)\.md", prompt or "")
            rows.append(dict(
                session=session, file=os.path.basename(f),
                date=t0.astimezone().strftime("%Y-%m-%d %H:%M"), kind="main" if main_session else kind_of(prompt or ""),
                plan=plan.group(1) if plan else "", model=model.replace("claude-", "").replace("-5-5", ""),
                turns=len(msgs), mins=round((t1 - t0).total_seconds() / 60, 1),
                fresh=inp + cw, cache_read=cr, out=out,
                cost=round(inp + 1.25 * cw + 0.1 * cr + 5 * out),
                full_vitest=sum(1 for c in cmds if re.search(r"vitest run\s*($|[|2;&>])", c)),
                full_lint=sum(1 for c in cmds if "npm run lint" in c),
                recall=past["recall"][0], recall_tok=past["recall"][1] // 4,
                history=past["history"][0], history_tok=past["history"][1] // 4,
                local=local, wrote=wrote // 4, wrote_tests=wrote_tests // 4,
                **{f"res_{k}": v // 4 for k, v in res.items()},
            ))
    # Rework: Claude edits, anywhere in the session, to a file barrow wrote, after barrow wrote it.
    for r in rows:
        mine = [(t, target) for s, t, target in delegated if s == r["session"]]
        r["local_files"] = len({target for _, target in mine}) if r["kind"] == "main" else 0
        r["rework"] = r["rework_tok"] = 0
    for s, t, target in delegated:
        tail = "/" + target.lstrip("./")
        fixes = [(path, n) for s2, t2, path, n in edits if s2 == s and t2 and t and t2 > t and path.endswith(tail)]
        main = next((r for r in rows if r["session"] == s and r["kind"] == "main"), None)
        if main:
            main["rework"] += len(fixes)
            main["rework_tok"] += sum(n for _, n in fixes) // 4
    return sorted(rows, key=lambda r: r["date"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", help="local time, e.g. 2026-12-20T20:00")
    ap.add_argument("--kind", default="build", help="build, scout, review, other or all")
    ap.add_argument("--split", help="local time: print medians before and after it, e.g. when recall arrived")
    ap.add_argument("--bugs", action="store_true", help="summarise the manual testing feedback table and exit")
    ap.add_argument("--where", action="store_true", help="per kind: where input tokens come from, by tool category")
    ap.add_argument("--local", action="store_true", help="summarise barrow's own log of local model runs and exit")
    ap.add_argument("--json", action="store_true", help="print every row as a JSON line, every field included")
    a = ap.parse_args()
    if a.bugs:
        return bugs()
    if a.local:
        return local_log(a.since)
    since = datetime.fromisoformat(a.since).astimezone(timezone.utc) if a.since else None
    rows = [r for r in scan(since) if a.kind == "all" or r["kind"] == a.kind]
    if not rows:
        print(f"agent-usage: no {a.kind} agents" + (f" since {a.since}" if a.since else ""))
        return
    if a.json:
        for r in rows:
            print(json.dumps(r))
        return
    if a.where:
        return where(rows)
    for r in rows:
        print(f"{r['date']}  {r['kind']:<6} {r['model']:<7} {r['plan'][:32]:<32} turns {r['turns']:>3}  {r['mins']:>5}m  "
              f"fresh {r['fresh']:>8,}  cacheRead {r['cache_read']:>11,}  out {r['out']:>7,}  cost {r['cost']:>9,}  "
              f"fullVitest {r['full_vitest']}  fullLint {r['full_lint']}  "
              f"recall {r['recall']} (~{r['recall_tok']:,})  history {r['history']} (~{r['history_tok']:,})  "
              f"local {r['local']}" + (f" files {r['local_files']} rework {r['rework']} (~{r['rework_tok']:,})" if r["kind"] == "main" else "")
              + f"  wrote ~{r['wrote']:,} (tests ~{r['wrote_tests']:,})")
    print()
    for model in sorted({r["model"] for r in rows}):
        g = [r for r in rows if r["model"] == model]
        if g:
            print(f"{model or '?':<7} n={len(g):<3} median: {medians(g)}")
    if a.split:
        cut = datetime.fromisoformat(a.split).astimezone().strftime("%Y-%m-%d %H:%M")
        print()
        for label, g in (("before", [r for r in rows if r["date"] < cut]), ("after", [r for r in rows if r["date"] >= cut])):
            print(f"{label:<7} n={len(g):<3} median: {medians(g) if g else '-'}")


def medians(g: list) -> str:
    med = lambda k: round(statistics.median(r[k] for r in g))
    total = lambda k: sum(r[k] for r in g)
    return (f"turns {med('turns')}, fresh {med('fresh'):,}, cacheRead {med('cache_read'):,}, out {med('out'):,}, "
            f"cost {med('cost'):,}; recall {total('recall')} calls (~{total('recall_tok'):,} tok), "
            f"history {total('history')} reads (~{total('history_tok'):,} tok); local {total('local')} calls, "
            f"wrote ~{med('wrote'):,} (tests ~{med('wrote_tests'):,})")


def where(rows: list) -> None:
    """Per kind: median and total result tokens by category, and what Claude wrote."""
    for kind in sorted({r["kind"] for r in rows}):
        g = [r for r in rows if r["kind"] == kind]
        total = sum(r[f"res_{k}"] for r in g for k in RES_KINDS) or 1
        print(f"{kind} (n={len(g)}): tool results ~{total:,} tok in all, median per agent:")
        for k in sorted(RES_KINDS, key=lambda k: -sum(r[f"res_{k}"] for r in g)):
            t = sum(r[f"res_{k}"] for r in g)
            if t:
                print(f"  {k:<7} {round(statistics.median(r[f'res_{k}'] for r in g)):>8,}   {100 * t / total:>4.0f}% of results")
        print(f"  wrote   {round(statistics.median(r['wrote'] for r in g)):>8,}   (tests {round(statistics.median(r['wrote_tests'] for r in g)):,}),"
              f" billed as output\n")


def local_log(since_text) -> None:
    """barrow's delegation log: runs by kind and model, with local time and tokens."""
    path = os.path.expanduser(os.environ.get("BARROW_LOG", "~/.local/share/barrow/delegations.jsonl"))
    if not os.path.exists(path):
        print(f"agent-usage: no barrow log at {path}")
        return
    since = datetime.fromisoformat(since_text).timestamp() if since_text else 0
    groups = {}
    for line in open(path, encoding="utf-8"):
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if d.get("event") != "run" or d.get("ts", 0) < since:
            continue
        key = (d.get("kind") or ("ask" if d.get("source") == "cli" else "workbench"), d.get("model", "?"))
        g = groups.setdefault(key, dict(runs=0, seconds=0.0, prompt=0, reply=0))
        g["runs"] += 1
        g["seconds"] += d.get("seconds") or 0
        g["prompt"] += d.get("prompt_tokens") or 0
        g["reply"] += d.get("reply_tokens") or 0
    if not groups:
        print("agent-usage: no barrow runs" + (f" since {since_text}" if since_text else ""))
        return
    for (kind, model), g in sorted(groups.items()):
        print(f"{kind:<9} {model:<16} runs {g['runs']:>4}  local time {g['seconds'] / 60:>6.1f}m  "
              f"prompt {g['prompt']:>9,}  reply {g['reply']:>8,}")


def bugs() -> None:
    """Rows of the Manual testing feedback table, by month and by the step that should have caught them."""
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    text = open(os.path.join(root, "PROCESS_NOTES.md"), encoding="utf-8").read()
    rows = [line for line in text.splitlines() if re.match(r"\|\s*\d{4}-\d{2}-\d{2}\s*\|", line)]
    by_month, by_step = {}, {}
    for line in rows:
        cells = [c.strip() for c in line.strip("|").split("|")]
        month = cells[0][:7]
        step = re.match(r"[A-Za-z ]+", cells[-1]).group(0).strip().lower() if cells[-1] else "?"
        step = step.split(" (")[0]
        by_month[month] = by_month.get(month, 0) + 1
        by_step[step] = by_step.get(step, 0) + 1
    print(f"manual-testing bugs: {len(rows)}")
    print("by month: " + ", ".join(f"{m} {n}" for m, n in sorted(by_month.items())))
    print("missed by: " + ", ".join(f"{s} {n}" for s, n in sorted(by_step.items(), key=lambda x: -x[1])))


if __name__ == "__main__":
    main()
