// Pure helpers for scripts/recall.mjs (no file or network access), so tests can use them.
//
// Chunks follow the documents' own units, never single lines: a plan section, a run entry in
// PROCESS_NOTES.md, a manual-testing bug row. Every chunk keeps its 1-based inclusive line range,
// so a search result is a pointer the caller can read with `sed -n 'S,Ep'`.

// nomic-embed-text was trained on 2,048 tokens. Its tokenizer counts markdown and code at roughly
// 3–4 chars a token, so ~1,200 of our 4-char tokens keeps every chunk inside the window.
export const MAX_CHUNK = 1200;
const LARGE_SECTION = MAX_CHUNK; // split bigger sections at their numbered steps / bullets
const BOUNDARIES = [/^\d+\. /, /^[-*] /, /^\s*$/, /^\s+[-*] /];

/**
 * Real token cost of lines start..end (1-based, inclusive): the same ~4 chars per token over the
 * whole range as `tokens_for` in scripts/doc-find.sh, so both tools quote comparable costs.
 * @param {string[]} lines
 * @param {number} start
 * @param {number} end
 */
export function tokensFor(lines, start, end) {
  let chars = 0;
  for (let i = start; i <= end && i <= lines.length; i++) chars += lines[i - 1].length + 1;
  return Math.floor(chars / 4);
}

/** @param {string} text */
export function splitLines(text) {
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * @typedef {{ path: string, start: number, end: number, kind: string, title: string, text: string }} Chunk
 */

/**
 * @param {string} path
 * @param {string[]} lines
 * @param {number} start
 * @param {number} end
 * @param {string} kind
 * @param {string} title
 * @returns {Chunk}
 */
function makeChunk(path, lines, start, end, kind, title) {
  const body = lines.slice(start - 1, end).join("\n");
  return { path, start, end, kind, title, text: `search_document: ${title}\n${body}` };
}

/**
 * Split [start, end] before every line matching `pattern`, keeping the lead-in with the first piece.
 * @param {string[]} lines
 * @param {number} start
 * @param {number} end
 * @param {RegExp} pattern
 * @returns {Array<[number, number, string]>} [start, end, label of the piece's first line or ""]
 */
function splitAt(lines, start, end, pattern) {
  /** @type {Array<[number, number, string]>} */
  const pieces = [];
  let from = start;
  let label = "";
  for (let n = start + 1; n <= end; n++) {
    const match = pattern.exec(lines[n - 1]);
    if (!match) continue;
    if (n - 1 >= from) pieces.push([from, n - 1, label]);
    from = n;
    label = match[1] ?? "";
  }
  pieces.push([from, end, label]);
  return pieces;
}

/**
 * Pieces of [start, end] that each fit in `max` tokens, cut at the best boundary available:
 * numbered steps, then bullets, then blank lines, then sub-bullets, then plain line count.
 * A single line longer than `max` stays one piece (the caller embeds it truncated).
 * @param {string[]} lines
 * @param {number} start
 * @param {number} end
 * @param {number} max
 * @param {number} level
 * @returns {Array<[number, number]>}
 */
export function fit(lines, start, end, max = MAX_CHUNK, level = 0) {
  if (tokensFor(lines, start, end) <= max || start === end) return [[start, end]];
  const pattern = BOUNDARIES[level];
  /** @type {Array<[number, number]>} */
  const pieces = [];
  let from = start;
  let cut = 0; // the last boundary line seen in the current piece
  for (let n = start + 1; n <= end; n++) {
    const boundary = pattern ? pattern.test(lines[n - 1]) : true;
    if (tokensFor(lines, from, n) > max && cut > from) {
      pieces.push([from, cut - 1]);
      from = cut;
    } else if (!pattern && tokensFor(lines, from, n) > max) {
      pieces.push([from, n - 1]);
      from = n;
    }
    if (boundary) cut = n;
  }
  pieces.push([from, end]);
  if (!pattern) return pieces;
  return pieces.flatMap(([s, e]) =>
    tokensFor(lines, s, e) <= max ? [[s, e]] : fit(lines, s, e, max, level + 1),
  );
}

/**
 * Split any chunk over MAX_CHUNK into parts titled "(part N)".
 * @param {string} path
 * @param {string[]} lines
 * @param {Chunk[]} chunks
 * @returns {Chunk[]}
 */
function fitChunks(path, lines, chunks) {
  return chunks.flatMap((chunk) => {
    const pieces = fit(lines, chunk.start, chunk.end);
    if (pieces.length === 1) return [chunk];
    return pieces.map(([s, e], i) =>
      makeChunk(path, lines, s, e, chunk.kind, `${chunk.title} (part ${i + 1})`),
    );
  });
}

/**
 * A completed plan: one chunk per `## ` section. Heading-only lines merge into the next one; a
 * section over ~1,500 tokens splits at its top-level numbered steps.
 * @param {string} path
 * @param {string} text
 * @returns {Chunk[]}
 */
export function chunkPlan(path, text) {
  const lines = splitLines(text);
  const featureLine = lines.find((line) => line.startsWith("## Feature:"));
  const feature = featureLine
    ? featureLine.slice("## Feature:".length).trim()
    : (path.split("/").pop() ?? path).replace(/\.md$/, "");
  /** @type {Array<[number, number, string]>} */
  const sections = [];
  let start = 1;
  let heading = sectionName(lines[0] ?? "");
  for (let n = 2; n <= lines.length; n++) {
    if (!lines[n - 1].startsWith("## ")) continue;
    sections.push([start, n - 1, heading]);
    start = n;
    heading = sectionName(lines[n - 1]);
  }
  if (lines.length) sections.push([start, lines.length, heading]);

  /** @type {Chunk[]} */
  const chunks = [];
  let carry = 0; // first line of tiny sections waiting to merge into the next one
  sections.forEach(([s, e, name], index) => {
    const from = carry || s;
    const last = index === sections.length - 1;
    if (!last && e === s) {
      // a heading-only line ("## Complexity: Moderate") joins the next section
      carry = from;
      return;
    }
    carry = 0;
    const title = `${feature} — ${name}`;
    if (tokensFor(lines, from, e) <= LARGE_SECTION) {
      chunks.push(makeChunk(path, lines, from, e, "plan", title));
      return;
    }
    for (const [ps, pe, step] of splitAt(lines, from, e, /^(\d+)\. /)) {
      chunks.push(makeChunk(path, lines, ps, pe, "plan", step ? `${title} (step ${step})` : title));
    }
  });
  return fitChunks(path, lines, chunks);
}

/**
 * "## Feature: Drain caps" → "Feature"; "## Implementation Steps" → "Implementation Steps".
 * @param {string} line
 */
function sectionName(line) {
  return line.replace(/^#+\s*/, "").replace(/:.*$/, "").trim() || "(top)";
}

/**
 * PROCESS_NOTES.md: under "## Runs" one chunk per `### ` entry (long ones split at `- **`
 * bullets), one chunk per manual-testing table row, and one per other `## ` section.
 * @param {string} path
 * @param {string} text
 * @returns {Chunk[]}
 */
export function chunkNotes(path, text) {
  const lines = splitLines(text);
  /** @type {Array<[number, number, string]>} */
  const sections = [];
  let start = 1;
  let heading = "(top)";
  for (let n = 2; n <= lines.length; n++) {
    if (!lines[n - 1].startsWith("## ")) continue;
    sections.push([start, n - 1, heading]);
    start = n;
    heading = lines[n - 1].slice(3).trim();
  }
  if (lines.length) sections.push([start, lines.length, heading]);

  /** @type {Chunk[]} */
  const chunks = [];
  for (const [s, e, name] of sections) {
    if (/^runs\b/i.test(name)) chunks.push(...runEntries(path, lines, s, e));
    else if (/manual testing/i.test(name)) chunks.push(...bugRows(path, lines, s, e, name));
    else chunks.push(makeChunk(path, lines, s, e, "notes", name === "(top)" ? "Process notes" : name));
  }
  return fitChunks(path, lines, chunks);
}

/**
 * @param {string} path
 * @param {string[]} lines
 * @param {number} start
 * @param {number} end
 * @returns {Chunk[]}
 */
function runEntries(path, lines, start, end) {
  /** @type {Chunk[]} */
  const chunks = [];
  const entries = splitAt(lines, start, end, /^### (.*)$/);
  for (const [s, e, title] of entries) {
    if (!title) continue; // the "## Runs" heading line itself
    if (tokensFor(lines, s, e) <= LARGE_SECTION) {
      chunks.push(makeChunk(path, lines, s, e, "run", title));
      continue;
    }
    splitAt(lines, s, e, /^- \*\*(.+?)\*\*/).forEach(([ps, pe, label]) => {
      chunks.push(makeChunk(path, lines, ps, pe, "run", label ? `${title} — ${label}` : title));
    });
  }
  return chunks;
}

/**
 * @param {string} path
 * @param {string[]} lines
 * @param {number} start
 * @param {number} end
 * @param {string} name
 * @returns {Chunk[]}
 */
function bugRows(path, lines, start, end, name) {
  /** @type {Chunk[]} */
  const chunks = [];
  let header = true;
  let introEnd = 0;
  for (let n = start; n <= end; n++) {
    const line = lines[n - 1];
    if (!line.startsWith("|")) {
      if (!chunks.length && header) introEnd = n;
      continue;
    }
    if (header) {
      header = !/^\|\s*-/.test(line); // still in the header until the |--- separator
      continue;
    }
    const cells = line.split("|").map((cell) => cell.trim());
    chunks.push(makeChunk(path, lines, n, n, "bug", `${cells[1] ?? ""} ${cells[2] ?? ""}`.trim()));
  }
  if (introEnd >= start) chunks.unshift(makeChunk(path, lines, start, introEnd, "notes", name));
  return chunks;
}

/**
 * Which files to (re-)embed: compare path → content hash maps.
 * @param {Record<string, string>} indexed
 * @param {Record<string, string>} current
 */
export function diffFiles(indexed, current) {
  const added = [];
  const changed = [];
  const removed = [];
  for (const [path, hash] of Object.entries(current)) {
    if (!(path in indexed)) added.push(path);
    else if (indexed[path] !== hash) changed.push(path);
  }
  for (const path of Object.keys(indexed)) if (!(path in current)) removed.push(path);
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}

/** @param {number[] | Float32Array} vector */
export function normalise(vector) {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const length = Math.sqrt(sum) || 1;
  return Float32Array.from(vector, (value) => value / length);
}

/** @param {Float32Array} vector */
export function encodeVector(vector) {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString("base64");
}

/** @param {string} text */
export function decodeVector(text) {
  const bytes = Buffer.from(text, "base64");
  const copy = new Uint8Array(bytes); // aligned copy for the Float32Array view
  return new Float32Array(copy.buffer, 0, copy.byteLength / 4);
}

/**
 * Best matches first. Vectors are normalised, so the dot product is the cosine similarity.
 * @template {{ path: string, start: number, vector: Float32Array }} T
 * @param {Float32Array} query
 * @param {T[]} chunks
 * @param {number} top
 * @param {number} perFile most matches from one file (0 = no limit), so one plan can't fill the list
 * @returns {Array<T & { score: number }>}
 */
export function rank(query, chunks, top, perFile = 0) {
  const sorted = chunks
    .map((chunk) => {
      let score = 0;
      for (let i = 0; i < query.length; i++) score += query[i] * chunk.vector[i];
      return { ...chunk, score };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.start - b.start);
  if (!perFile) return sorted.slice(0, top);
  /** @type {Map<string, number>} */
  const counts = new Map();
  const hits = [];
  for (const hit of sorted) {
    const seen = counts.get(hit.path) ?? 0;
    if (seen >= perFile) continue;
    counts.set(hit.path, seen + 1);
    hits.push(hit);
    if (hits.length === top) break;
  }
  return hits;
}

/** @param {{ path: string, start: number, end: number, tokens: number, score: number, title: string }} hit */
export function formatHit(hit) {
  return `${hit.path} | lines ${hit.start}-${hit.end} | ~${hit.tokens} tokens | ${hit.score.toFixed(2)} | ${hit.title}`;
}

/** @param {Array<{ path: string, start: number, end: number, tokens: number, score: number, title: string, kind: string }>} hits */
export function formatHitsJson(hits) {
  return hits
    .map(({ path, start, end, tokens, score, title, kind }) =>
      JSON.stringify({ path, lines: [start, end], tokens, score: Number(score.toFixed(3)), kind, title }),
    )
    .join("\n");
}
