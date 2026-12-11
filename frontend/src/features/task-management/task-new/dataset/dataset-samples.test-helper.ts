/**
 * The dataset samples of the first New Task step (task-new-basics design D3).
 * Each sample is built in memory as bytes, so no data file is committed and no
 * unit test reads a file (testing-agent-rules T1). The case names are the
 * single list both layers share: e2e/shared/fixtures/task-new-datasets.ts
 * builds the same cases as Buffers, and e2e/static/task-new-datasets.test.mjs
 * checks that the two `caseNames` lists agree. The backend re-check (#762)
 * rebuilds the bytes from the same names and expectations.
 *
 * Nothing here is a real test set: the labels are made-up sample values.
 */

/** The cases, in the order tasks.md 3.1 lists them. */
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

/** What a sample is expected to give once read. */
export interface SampleExpectation {
  /** `encoding` when strict UTF-8 decoding must fail. */
  decode: "ok" | "encoding";
  /** Records under the best record source; null when no record list exists. */
  records: number | null;
  /** The union of first-level keys under the best record source, in first-seen order. */
  columns: readonly string[];
}

/** One sample dataset file. */
export interface DatasetSample {
  /** The case name. */
  name: CaseName;
  /** The file name it is uploaded as. */
  fileName: string;
  /** The file's bytes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** What reading it must give. */
  expected: SampleExpectation;
}

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const REPLACEMENT_CHARACTER = [0xef, 0xbf, 0xbd];
/** 「中文」 in Big5: 0xA4 0xA4 and 0xA4 0xE5, neither of which is valid UTF-8. */
const BIG5_CHINESE = [0xa4, 0xa4, 0xa4, 0xe5];

function utf8(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function json(value: unknown): number[] {
  return utf8(JSON.stringify(value));
}

/** A string of `length` characters, for the long list title. */
const SIXTY_CHARACTERS = "標題".repeat(30);

/** A dialogue turn list; the second turn replies to nobody (null). */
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

const EXPECTED: Record<CaseName, SampleExpectation> = {
  array: { decode: "ok", records: 5, columns: ["id", "text", "label", "meta"] },
  nestedTwoSources: { decode: "ok", records: 3, columns: ["id", "text", "label"] },
  jsonl: { decode: "ok", records: 3, columns: ["id", "text"] },
  bom: { decode: "ok", records: 2, columns: ["id", "text"] },
  replacementChar: { decode: "ok", records: 2, columns: ["id", "text"] },
  big5: { decode: "encoding", records: null, columns: [] },
  noRecords: { decode: "ok", records: null, columns: [] },
  oneRecord: { decode: "ok", records: 1, columns: ["id", "text"] },
  twoRecords: { decode: "ok", records: 2, columns: ["id", "text"] },
  differentColumns: { decode: "ok", records: 3, columns: ["id", "body"] },
  missingValues: { decode: "ok", records: 8, columns: ["id", "text", "note"] },
  mixedType: { decode: "ok", records: 2, columns: ["id", "value"] },
  cues: {
    decode: "ok",
    records: 2,
    columns: ["text", "content", "gold_label", "answer", "gold_entities", "context"],
  },
  dialogue: { decode: "ok", records: 3, columns: ["id", "turns"] },
  dialogueNoReply: { decode: "ok", records: 3, columns: ["id", "turns"] },
  longTitle: { decode: "ok", records: 2, columns: ["id", "text"] },
};

/** The sample called `name`, uploaded as `<name>.json` unless `fileName` is given. */
export function datasetSample(name: CaseName, fileName = `${name}.json`): DatasetSample {
  return { name, fileName, bytes: Uint8Array.from(BYTES[name]), expected: EXPECTED[name] };
}

/** Every sample, in `caseNames` order. */
export function datasetSamples(): DatasetSample[] {
  return caseNames.map((name) => datasetSample(name));
}

/** The sample as a File, the way the upload area receives it. */
export function toFile(sample: DatasetSample): File {
  return new File([sample.bytes], sample.fileName);
}
