/**
 * Reading one dataset file and finding its record sources (task-new-basics
 * design D2; system-design §前端檢查的順序與規則 1–3). Pure functions over
 * bytes and parsed JSON, shared by the Web Worker and the page; no React, no
 * i18n.
 *
 * Check order inside the Worker, after the main thread has checked the file
 * extension and size: strict UTF-8 (BOM stripped) → whole-document JSON or one
 * record per line → for an appended file, records under the current source
 * and the same first-level key set as the files already uploaded.
 */

/** One record: a plain JSON object. */
export type DatasetRecord = Readonly<Record<string, unknown>>;

/** Where a record list sits in the JSON: object keys and array indices from the root. */
export type SourcePath = readonly (string | number)[];

/** One array that can serve as the record list. */
export interface RecordSourceCandidate {
  /** Where it sits. */
  path: SourcePath;
  /** How many records (plain objects) it holds. */
  count: number;
  /** How well it fits: larger, more uniform and shallower scores higher. */
  score: number;
}

/** A file that passed every per-file check. */
export interface AcceptedDataset {
  /** The parsed JSON root. */
  root: unknown;
  /** Its record sources, best first; empty when none was found. */
  candidates: RecordSourceCandidate[];
}

/** Why a file was kept out of the dataset. */
export type DatasetBlockReason = "format" | "size" | "encoding" | "notJson" | "columns";

/** The result of reading one file's bytes. */
export type DatasetReadOutcome =
  | { status: "accepted"; dataset: AcceptedDataset }
  | { status: "blocked"; reason: DatasetBlockReason };

/** What an appended file is checked against; null for the first file. */
export interface AppendContext {
  /** The record source currently chosen. */
  sourcePath: SourcePath;
  /** The first-level keys of the records already uploaded under that source. */
  columns: readonly string[];
}

/** How deep the search for record lists goes (the prototype's limit). */
const MAX_DEPTH = 3;
/** Share of plain objects an array needs to count as a record list. */
const OBJECT_SHARE = 0.8;
/** How many records the key-uniformity score samples. */
const UNIFORMITY_SAMPLE = 50;

/** True for a plain JSON object (not an array, not null). */
export function isPlainObject(value: unknown): value is DatasetRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Strict UTF-8 decoding with a leading BOM removed (clarification Q19). */
export function decodeDatasetText(bytes: Uint8Array): { ok: true; text: string } | { ok: false } {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, text: text.startsWith("﻿") ? text.slice(1) : text };
  } catch {
    return { ok: false };
  }
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

/**
 * The whole text as JSON; failing that, one JSON value per non-blank line.
 * Any non-blank line that does not parse makes the file not JSON.
 */
export function parseDatasetText(text: string): { ok: true; root: unknown } | { ok: false } {
  const whole = parseJson(text);
  if (whole.ok) return { ok: true, root: whole.value };
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return { ok: false };
  const rows: unknown[] = [];
  for (const line of lines) {
    const row = parseJson(line);
    if (!row.ok) return { ok: false };
    rows.push(row.value);
  }
  return { ok: true, root: rows };
}

/** Average Jaccard overlap of each sampled record's keys with the first one's. */
function keyUniformity(records: readonly DatasetRecord[]): number {
  const sample = records.slice(0, UNIFORMITY_SAMPLE);
  const first = sample[0];
  if (first === undefined || sample.length < 2) return 1;
  const base = new Set(Object.keys(first));
  let sum = 0;
  for (const record of sample) {
    const keys = Object.keys(record);
    const shared = keys.filter((key) => base.has(key)).length;
    const union = base.size + keys.length - shared;
    sum += union === 0 ? 1 : shared / union;
  }
  return sum / sample.length;
}

/**
 * Every array whose elements are at least 80% plain objects, searched through
 * objects up to three levels deep. A candidate's own records are not searched
 * (their nested arrays are fields, not record lists), except a one-element
 * array, which may be a wrapper around the real list.
 */
export function findRecordSources(root: unknown): RecordSourceCandidate[] {
  const found: RecordSourceCandidate[] = [];
  const walk = (node: unknown, path: SourcePath, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(node)) {
      const records = node.filter(isPlainObject);
      if (node.length === 0 || records.length / node.length < OBJECT_SHARE) return;
      const score = (Math.log2(records.length + 1) * keyUniformity(records)) / (depth + 1);
      found.push({ path, count: records.length, score });
      if (node.length === 1) walk(node[0], [...path, 0], depth + 1);
      return;
    }
    if (isPlainObject(node)) {
      for (const [key, value] of Object.entries(node)) walk(value, [...path, key], depth + 1);
    }
  };
  walk(root, [], 0);
  // Stable sort: equal scores keep document order.
  return found.sort((a, b) => b.score - a.score);
}

/** The node at `path`, or undefined when the path does not exist. */
function nodeAt(root: unknown, path: SourcePath): unknown {
  let node = root;
  for (const step of path) {
    if (typeof step === "number") {
      if (!Array.isArray(node)) return undefined;
      node = node[step];
    } else {
      if (!isPlainObject(node) || !Object.hasOwn(node, step)) return undefined;
      node = node[step];
    }
  }
  return node;
}

/** The records at `path`; null when there is no array of objects there. */
export function extractRecords(root: unknown, path: SourcePath): DatasetRecord[] | null {
  const node = nodeAt(root, path);
  if (!Array.isArray(node)) return null;
  const records = node.filter(isPlainObject);
  return records.length > 0 ? records : null;
}

/** The union of first-level keys, in first-seen order. */
export function recordColumns(records: readonly DatasetRecord[]): string[] {
  const seen = new Set<string>();
  for (const record of records) for (const key of Object.keys(record)) seen.add(key);
  return [...seen];
}

function sameKeySet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((key) => right.has(key));
}

/**
 * Runs the in-Worker checks on one file's bytes. `append` is null for the
 * first file of the dataset; otherwise the file must give records under the
 * current source with exactly the same key set.
 */
export function analyzeDatasetBytes(
  bytes: Uint8Array,
  append: AppendContext | null,
): DatasetReadOutcome {
  const decoded = decodeDatasetText(bytes);
  if (!decoded.ok) return { status: "blocked", reason: "encoding" };
  const parsed = parseDatasetText(decoded.text);
  if (!parsed.ok) return { status: "blocked", reason: "notJson" };
  if (append !== null) {
    const records = extractRecords(parsed.root, append.sourcePath);
    if (records === null || !sameKeySet(recordColumns(records), append.columns)) {
      return { status: "blocked", reason: "columns" };
    }
  }
  return {
    status: "accepted",
    dataset: { root: parsed.root, candidates: findRecordSources(parsed.root) },
  };
}

/** A stable key for a source path, for maps and option values. */
export function sourceKey(path: SourcePath): string {
  return JSON.stringify(path);
}

/** How a source is shown: `train`, `data.items`, `[0].turns`; the root is `$`. */
export function sourceLabel(path: SourcePath): string {
  if (path.length === 0) return "$";
  const label = path
    .map((step) => (typeof step === "number" ? `[${String(step)}]` : `.${step}`))
    .join("");
  return label.startsWith(".") ? label.slice(1) : label;
}

/**
 * The record the single-file preview shows: the first record under the
 * current source, else under the file's own best source, else the raw root
 * (spec 「預覽單一檔案的第一筆紀錄」 fallback), so it is never empty.
 */
export function previewRecord(dataset: AcceptedDataset, current: SourcePath | null): unknown {
  const fromCurrent = current === null ? null : extractRecords(dataset.root, current);
  if (fromCurrent?.[0] !== undefined) return fromCurrent[0];
  const best = dataset.candidates[0];
  const fromBest = best === undefined ? null : extractRecords(dataset.root, best.path);
  return fromBest?.[0] ?? dataset.root;
}
