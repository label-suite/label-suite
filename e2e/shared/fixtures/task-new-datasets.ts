/**
 * The New Task dataset samples for e2e journeys (task-new-basics design D3).
 * They are built in memory as Buffers and uploaded with
 * `setInputFiles({ name, mimeType, buffer })`, so no data file sits under
 * shared/fixtures/ (spec e2e-testing "共用 fixtures 不含資料檔"). The case
 * names and contents follow
 * frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts;
 * static/task-new-datasets.test.mjs checks the two `caseNames` lists agree.
 *
 * The two large files are written to a temporary directory at run time and
 * removed by the returned `cleanup`.
 *
 * Nothing here is a real test set: the labels are made-up sample values.
 */
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** The cases, in the same order as the frontend sample builder. */
export const caseNames = [
  "array",
  "nestedTwoSources",
  "jsonl",
  "bom",
  "replacementChar",
  "big5",
  "noRecords",
  "oneRecord",
  "twoRecords",
  "differentColumns",
  "missingValues",
  "mixedType",
  "cues",
  "dialogue",
  "dialogueNoReply",
  "longTitle",
] as const;

export type CaseName = (typeof caseNames)[number];

/** What `page.setInputFiles` takes for one in-memory file. */
export interface UploadPayload {
  /** The file name the page sees. */
  name: string;
  /** Always `application/json`. */
  mimeType: string;
  /** The file's bytes. */
  buffer: Buffer;
}

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const REPLACEMENT_CHARACTER = [0xef, 0xbf, 0xbd];
/** 「中文」 in Big5, which is not valid UTF-8. */
const BIG5_CHINESE = [0xa4, 0xa4, 0xa4, 0xe5];

function utf8(text: string): number[] {
  return Array.from(Buffer.from(text, "utf8"));
}

function json(value: unknown): number[] {
  return utf8(JSON.stringify(value));
}

const SIXTY_CHARACTERS = "標題".repeat(30);

function turns(record: number) {
  return [
    { text: `第 ${String(record)} 段開場`, speaker: "A", turn_id: 1, reply_to: "0" },
    { text: "回應", speaker: "B", turn_id: 2, reply_to: null },
  ];
}

const BYTES: Record<CaseName, number[]> = {
  array: json(
    [1, 2, 3, 4, 5].map((id) => ({
      id,
      text: `句子 ${String(id)}`,
      label: id % 2 === 0 ? "pos" : "neg",
      meta: { source: "sample" },
    })),
  ),
  nestedTwoSources: json({
    train: [1, 2, 3].map((id) => ({ id, text: `訓練 ${String(id)}`, label: "pos" })),
    test: [4, 5].map((id) => ({ id, text: `測試 ${String(id)}`, label: "neg" })),
  }),
  jsonl: utf8(
    [
      JSON.stringify({ id: 1, text: "一" }),
      JSON.stringify({ id: 2, text: "二" }),
      "",
      JSON.stringify({ id: 3, text: "三" }),
      "",
    ].join("\n"),
  ),
  bom: [
    ...UTF8_BOM,
    ...json([
      { id: 1, text: "甲" },
      { id: 2, text: "乙" },
    ]),
  ],
  replacementChar: [
    ...utf8('[{"id":1,"text":"a'),
    ...REPLACEMENT_CHARACTER,
    ...utf8('b"},{"id":2,"text":"c"}]'),
  ],
  big5: [
    ...utf8('[{"id":1,"text":"'),
    ...BIG5_CHINESE,
    ...utf8('"},{"id":2,"text":"'),
    ...BIG5_CHINESE,
    ...utf8('"}]'),
  ],
  noRecords: json({ title: "x", count: 3 }),
  oneRecord: json([{ id: 1, text: "only" }]),
  twoRecords: json([
    { id: 1, text: "first" },
    { id: 2, text: "second" },
  ]),
  differentColumns: json([1, 2, 3].map((id) => ({ id, body: `內文 ${String(id)}` }))),
  missingValues: json([
    { id: 1, text: "a" },
    { id: 2, text: "b", note: null },
    { id: 3, text: "c", note: "" },
    { id: 4, text: "d", note: "   " },
    { id: 5, text: "e", note: [] },
    { id: 6, text: "f", note: {} },
    { id: 7, text: "g", note: 0 },
    { id: 8, text: "h", note: false },
  ]),
  mixedType: json([
    { id: 1, value: "one" },
    { id: 2, value: 2 },
  ]),
  cues: json(
    [1, 2].map((id) => ({
      text: `t${String(id)}`,
      content: `c${String(id)}`,
      gold_label: "pos",
      answer: "yes",
      gold_entities: [{ start: 0, end: 1 }],
      context: `ctx${String(id)}`,
    })),
  ),
  dialogue: json([1, 2, 3].map((id) => ({ id, turns: turns(id) }))),
  dialogueNoReply: json(
    [1, 2, 3].map((id) => ({
      id,
      turns: [
        { text: `第 ${String(id)} 則`, tags: ["x"] },
        { text: "回覆", tags: [] },
      ],
    })),
  ),
  longTitle: json([
    { id: 1, text: SIXTY_CHARACTERS },
    { id: 2, text: "" },
  ]),
};

/** The case `name` as an upload payload, named `<name>.json` unless `fileName` is given. */
export function datasetUpload(name: CaseName, fileName = `${name}.json`): UploadPayload {
  return { name: fileName, mimeType: "application/json", buffer: Buffer.from(BYTES[name]) };
}

/**
 * `count` made-up records, each `{ id, text }` plus the `extra` columns, as an
 * upload (task-new-create tasks 8.1): the record count drives step three's
 * prefill. The values are synthetic; a canary placed in `extra` lets a
 * journey check it never leaves the browser.
 */
export function recordsUpload(
  count: number,
  extra: Readonly<Record<string, string>> = {},
  fileName = `records-${String(count)}.json`,
): UploadPayload {
  const records = Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    text: `第 ${String(index + 1)} 句範例文字`,
    ...extra,
  }));
  return {
    name: fileName,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(records)),
  };
}

/** One triple end `{ start, end, text }` of `text`, found where `part` first appears. */
function end(text: string, part: string) {
  const start = text.indexOf(part);
  return { start, end: start + part.length, text: part };
}

/** A record for the prefill journeys: an Input `text`, a background and an unused column. */
function prefillRecord(text: string, tags: unknown, cause: string, effect: string, note: string) {
  return {
    text,
    tags,
    relations: [
      { e1: end(text, cause), rel: "causes", e2: end(text, effect), relation_type: "causes" },
    ],
    note,
    context: "SECRET-CTX",
    gold_label: [{ e1: end(text, cause), rel: "SECRET-GOLD", e2: end(text, effect) }],
  };
}

/**
 * The two files of the prefill journey (task-new-preview-advanced tasks 6.1):
 * Output columns `tags` (label paths), `relations` (triples) and `note`
 * (strings); `context` and `gold_label` hold SECRET-CTX and SECRET-GOLD and
 * are never Output. The first file has rows 1 and 2, each with one path; the
 * second file's only row (row 3 across both files) preselects two paths.
 */
export function prefillUploads(): [UploadPayload, UploadPayload] {
  const first = [
    prefillRecord("雨讓地面濕滑", [["weather", "rain"]], "雨", "地面濕滑", "下雨"),
    prefillRecord("陽光使人開心", [["weather", "sun"]], "陽光", "人開心", "晴天"),
  ];
  const second = [
    prefillRecord(
      "風雨導致停電",
      [
        ["weather", "rain"],
        ["weather", "wind"],
      ],
      "風雨",
      "停電",
      "颱風",
    ),
  ];
  const payload = (name: string, records: unknown[]): UploadPayload => ({
    name,
    mimeType: "application/json",
    buffer: Buffer.from(json(records)),
  });
  return [payload("prefill-a.json", first), payload("prefill-b.json", second)];
}

/** A file written for one journey, and how to remove it. */
export interface TemporaryDataset {
  /** Absolute path of the file, for `setInputFiles(path)`. */
  path: string;
  /** Removes the file and its temporary directory. */
  cleanup: () => Promise<void>;
}

/** The single-file limit the backend returns as `datasetFileMaxBytes`. */
export const DATASET_FILE_MAX_BYTES = 200 * 1024 * 1024;
/** The size of the file the progress journey reads: 150 MB. */
export const PROGRESS_DATASET_BYTES = 150 * 1024 * 1024;

async function temporaryPath(fileName: string): Promise<{ file: string; dir: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "task-new-"));
  return { file: path.join(dir, fileName), dir };
}

/**
 * Writes a valid JSON array of records of at least `PROGRESS_DATASET_BYTES`
 * bytes, in chunks, so reading it in the browser shows progress.
 */
export async function createProgressDataset(fileName = "progress.json"): Promise<TemporaryDataset> {
  const { file, dir } = await temporaryPath(fileName);
  const handle = await open(file, "w");
  try {
    const record = JSON.stringify({ id: 0, text: "x".repeat(1000) });
    const perChunk = 1024;
    const chunk = Buffer.from(`${Array(perChunk).fill(record).join(",")},`, "utf8");
    await handle.write("[");
    let written = 1;
    while (written + chunk.length < PROGRESS_DATASET_BYTES) {
      await handle.write(chunk);
      written += chunk.length;
    }
    await handle.write(`${record}]`);
  } finally {
    await handle.close();
  }
  return { path: file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** How many characters the huge first record's `text` holds: 50 million, 150 MB in UTF-8. */
export const HUGE_FIELD_CHARACTERS = 50_000_000;

/**
 * Writes two records whose first one has a `text` of `characters` CJK
 * characters (a multiple of a million, or under a million; by default
 * `HUGE_FIELD_CHARACTERS`; 100 MB once in a JavaScript string), so anything
 * that passes the first record to the page shows in the page's heap.
 */
export async function createHugeRecordDataset(
  fileName = "huge.json",
  characters = HUGE_FIELD_CHARACTERS,
): Promise<TemporaryDataset> {
  const { file, dir } = await temporaryPath(fileName);
  const handle = await open(file, "w");
  try {
    await handle.write('[{"id":"huge","text":"');
    const step = Math.min(characters, 1_000_000);
    const chunk = Buffer.from("字".repeat(step), "utf8");
    for (let written = 0; written < characters; written += step) {
      await handle.write(chunk);
    }
    await handle.write('"},{"id":"small","text":"短"}]');
  } finally {
    await handle.close();
  }
  return { path: file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/**
 * Creates a file one byte over the limit. Its content is never read (the page
 * blocks it by size first), so it is sparse.
 */
export async function createOversizedDataset(fileName = "big.json"): Promise<TemporaryDataset> {
  const { file, dir } = await temporaryPath(fileName);
  const handle = await open(file, "w");
  try {
    await handle.truncate(DATASET_FILE_MAX_BYTES + 1);
  } finally {
    await handle.close();
  }
  return { path: file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}
