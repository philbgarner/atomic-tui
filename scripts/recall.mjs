#!/usr/bin/env node
// recall.mjs — search past plans and process notes by meaning; prints pointers, never text.
// Run it through scripts/recall.sh. The embeddings come from Ollama on the local LLM host
// (nomic-embed-text, on its CPU); the index is .cache/recall/index.json (git-ignored).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  chunkNotes,
  chunkPlan,
  decodeVector,
  diffFiles,
  encodeVector,
  formatHit,
  formatHitsJson,
  normalise,
  rank,
  splitLines,
  tokensFor,
} from "./recall-lib.mjs";

const INDEX_VERSION = 1;
const BATCH = 16;
const EMBED_CTX = 2048; // nomic-embed-text's trained context; recall-lib.mjs keeps chunks inside it
const SAVE_EVERY = 10; // files: an interrupted build keeps what it has embedded

const repoRoot = () => {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  } catch {
    return process.cwd();
  }
};

const root = process.env.RECALL_ROOT || repoRoot();
const host = (process.env.RECALL_HOST || "http://llmhost.local:11434").replace(/\/$/, "");
const model = process.env.RECALL_MODEL || "nomic-embed-text";
const cacheDir = process.env.RECALL_CACHE || join(root, ".cache", "recall");
const indexPath = join(cacheDir, "index.json");

class UsageError extends Error {}
class HostError extends Error {}

function sources() {
  const files = [];
  if (existsSync(join(root, "PROCESS_NOTES.md"))) files.push("PROCESS_NOTES.md");
  const done = join(root, "plans", "completed");
  if (existsSync(done)) {
    for (const name of readdirSync(done).sort()) if (name.endsWith(".md")) files.push(`plans/completed/${name}`);
  }
  return files;
}

const read = (path) => readFileSync(join(root, path), "utf8");
const sha1 = (text) => createHash("sha1").update(text).digest("hex");

function chunksOf(path, text) {
  const chunks = path === "PROCESS_NOTES.md" ? chunkNotes(path, text) : chunkPlan(path, text);
  const lines = splitLines(text);
  return chunks.map((chunk) => ({ ...chunk, tokens: tokensFor(lines, chunk.start, chunk.end) }));
}

async function embed(texts, truncate = false) {
  let response;
  try {
    response = await fetch(`${host}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model,
        input: texts,
        truncate,
        keep_alive: "10m",
        options: { num_gpu: 0, num_ctx: EMBED_CTX },
      }),
    });
  } catch {
    throw new HostError(`cannot reach ${host} — is llmhost awake?`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new HostError(`${host}: ${body.error || response.statusText}`);
  return body.embeddings.map((vector) => normalise(vector));
}

const tooLong = (error) => error instanceof HostError && /context|length|too long|exceed/i.test(error.message);

/**
 * Embed chunks in batches. recall-lib.mjs sizes chunks to fit, so a context error is rare: the
 * batch is retried one chunk at a time, and a chunk that still doesn't fit is embedded truncated.
 */
async function embedChunks(chunks) {
  const out = [];
  for (let i = 0; i < chunks.length; i += BATCH) {
    const batch = chunks.slice(i, i + BATCH);
    try {
      const vectors = await embed(batch.map((chunk) => chunk.text));
      batch.forEach((chunk, j) => out.push({ ...chunk, vector: vectors[j] }));
    } catch (error) {
      if (!tooLong(error)) throw error;
      for (const chunk of batch) {
        try {
          const [vector] = await embed([chunk.text]);
          out.push({ ...chunk, vector });
        } catch (inner) {
          if (!tooLong(inner)) throw inner;
          const [vector] = await embed([chunk.text], true);
          out.push({ ...chunk, vector, truncated: true });
          process.stderr.write(`recall: ${chunk.path} lines ${chunk.start}-${chunk.end} embedded truncated\n`);
        }
      }
    }
  }
  return out;
}

function loadIndex() {
  if (!existsSync(indexPath)) return null;
  try {
    const index = JSON.parse(readFileSync(indexPath, "utf8"));
    if (index.version !== INDEX_VERSION || index.model !== model) return null;
    index.chunks = index.chunks.map((chunk) => ({ ...chunk, vector: decodeVector(chunk.vector) }));
    return index;
  } catch {
    return null;
  }
}

function saveIndex(index) {
  mkdirSync(cacheDir, { recursive: true });
  const stored = {
    ...index,
    chunks: index.chunks.map((chunk) => {
      const { text: _text, ...rest } = chunk;
      return { ...rest, vector: encodeVector(chunk.vector) };
    }),
  };
  writeFileSync(`${indexPath}.tmp`, JSON.stringify(stored));
  renameSync(`${indexPath}.tmp`, indexPath);
}

/** Bring the index up to date: embed added and changed files, drop removed ones. Saves as it goes. */
async function update(index, { quiet = false, progress = false } = {}) {
  const current = {};
  const texts = {};
  for (const path of sources()) {
    texts[path] = read(path);
    current[path] = sha1(texts[path]);
  }
  const base = index ?? { version: INDEX_VERSION, model, dims: 0, built: "", files: {}, chunks: [] };
  const { added, changed, removed } = diffFiles(base.files, current);
  const todo = [...added, ...changed];
  if (!todo.length && !removed.length && index) return index;
  const drop = new Set([...changed, ...removed]);
  const files = Object.fromEntries(Object.entries(base.files).filter(([path]) => !drop.has(path)));
  let chunks = base.chunks.filter((chunk) => !drop.has(chunk.path));
  const snapshot = () => ({
    version: INDEX_VERSION,
    model,
    dims: chunks[0]?.vector.length ?? 0,
    built: new Date().toISOString(),
    files: { ...files },
    chunks: [...chunks].sort((a, b) => a.path.localeCompare(b.path) || a.start - b.start),
  });
  for (const [n, path] of todo.entries()) {
    chunks = [...chunks, ...(await embedChunks(chunksOf(path, texts[path])))];
    files[path] = current[path]; // only once its chunks are in: a crash re-embeds it next time
    if (progress) process.stderr.write(`\rrecall: ${n + 1}/${todo.length} files`);
    if ((n + 1) % SAVE_EVERY === 0) saveIndex(snapshot());
  }
  if (progress && todo.length) process.stderr.write("\n");
  const next = snapshot();
  saveIndex(next);
  if (!quiet && todo.length + removed.length) {
    process.stderr.write(`recall: updated ${todo.length + removed.length} files\n`);
  }
  return next;
}

function parseArgs(argv) {
  const opts = { top: 8, perFile: 2, json: false, noUpdate: false, build: false, status: false, query: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--top") {
      opts.top = Number(argv[++i]);
      if (!Number.isInteger(opts.top) || opts.top < 1) throw new UsageError("--top needs a whole number");
    } else if (arg === "--per-file") {
      opts.perFile = Number(argv[++i]);
      if (!Number.isInteger(opts.perFile) || opts.perFile < 0) throw new UsageError("--per-file needs a whole number (0 = no limit)");
    } else if (arg === "--json") opts.json = true;
    else if (arg === "--no-update") opts.noUpdate = true;
    else if (arg === "--build") opts.build = true;
    else if (arg === "--status") opts.status = true;
    else if (arg.startsWith("-")) throw new UsageError(`unknown option ${arg}`);
    else opts.query.push(arg);
  }
  if (!opts.build && !opts.status && !opts.query.length) throw new UsageError("give a question to search for");
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.build) {
    const started = Date.now();
    const index = await update(null, { quiet: true, progress: process.stderr.isTTY });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.log(`recall: indexed ${Object.keys(index.files).length} files, ${index.chunks.length} chunks in ${seconds}s`);
    return 0;
  }
  let index = loadIndex();
  if (opts.status) {
    if (!index) {
      console.log("recall: no index yet — run scripts/recall.sh --build");
      return 1;
    }
    const current = Object.fromEntries(sources().map((path) => [path, sha1(read(path))]));
    const { added, changed, removed } = diffFiles(index.files, current);
    console.log(`recall: ${Object.keys(index.files).length} files, ${index.chunks.length} chunks, built ${index.built}`);
    const stale = [...added, ...changed, ...removed];
    if (stale.length) console.log(`stale (updated on the next search): ${stale.join(", ")}`);
    return 0;
  }
  if (!opts.noUpdate || !index) index = await update(index);
  if (!index.chunks.length) {
    process.stderr.write("recall: nothing indexed\n");
    return 1;
  }
  const [query] = await embed([`search_query: ${opts.query.join(" ")}`]);
  const hits = rank(query, index.chunks, opts.top, opts.perFile);
  if (!hits.length) return 1;
  console.log(opts.json ? formatHitsJson(hits) : hits.map(formatHit).join("\n"));
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    if (error instanceof UsageError) {
      process.stderr.write(`recall: ${error.message}\nusage: scripts/recall.sh "question" [--top N] [--per-file N] [--json] [--no-update] | --build | --status\n`);
      process.exit(2);
    }
    process.stderr.write(`recall: ${error instanceof HostError ? error.message : error.stack || error}\n`);
    process.exit(2);
  },
);
