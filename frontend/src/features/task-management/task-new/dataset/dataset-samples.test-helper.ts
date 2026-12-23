/**
 * The dataset samples of the first New Task step (task-new-basics design D3),
 * taken from the case list the platform reads as well
 * (`backend/tests/contracts/dataset_reading_cases.json`, dataset-import design
 * D10), so there is no second copy of their content. `readingCases` gives the
 * whole list to reading-cases.test.ts. The case names below are the single list
 * both layers share: e2e/shared/fixtures/task-new-datasets.ts builds the same
 * cases as Buffers, and e2e/static/task-new-datasets.test.mjs checks that the
 * two `caseNames` lists agree.
 *
 * Nothing here is a real test set: the labels are made-up sample values.
 */
import caseList from "../../../../../../backend/tests/contracts/dataset_reading_cases.json";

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

/** One file of the shared list and what reading it must give. */
export interface ReadingCase {
  /** The case's name; also the test title. */
  name: string;
  /** The file as text (sent as UTF-8), or its raw bytes in base64. */
  text?: string;
  base64?: string;
  /** Where the records are: keys and list positions from the root. */
  rowSource: (string | number)[];
  /** What the platform reads, or the code and row it refuses the file with. */
  expected: {
    count?: number;
    rows?: number[];
    columns?: string[];
    missing?: Partial<Record<string, number>>;
    error?: { code: string; row: number | null };
  };
  /** The types and the first records' shapes, for a file the platform reads (#1200). */
  profile?: {
    /** Column to records with an empty list; a column not named has none. */
    emptyLists?: Partial<Record<string, number>>;
    /** Each column's kinds of value over every record. */
    types: Partial<Record<string, string[]>>;
    /** Per record, each column that is there: null, or its sub-fields' flags by name. */
    shapes: Partial<Record<string, Partial<Record<string, string[]>> | null>>[];
  };
  /** Given when the browser differs: `reads` a file the platform refuses, or `refused`. */
  browser?: string;
}

const CASES: readonly ReadingCase[] = caseList.cases;

/** Every case of the shared list. */
export function readingCases(): readonly ReadingCase[] {
  return CASES;
}

/** The bytes of a case's file. */
export function caseBytes(item: ReadingCase): Uint8Array<ArrayBuffer> {
  if (item.base64 !== undefined) {
    return Uint8Array.from(atob(item.base64), (character) => character.charCodeAt(0));
  }
  return Uint8Array.from(new TextEncoder().encode(item.text));
}

function caseNamed(name: CaseName): ReadingCase {
  const found = CASES.find((item) => item.name === name);
  if (found === undefined) throw new Error(`${name} is not in the shared case list`);
  return found;
}

function expectation({ expected }: ReadingCase): SampleExpectation {
  return {
    decode: expected.error?.code === "not_utf8" ? "encoding" : "ok",
    records: expected.count ?? null,
    columns: expected.columns ?? [],
  };
}

/** The sample called `name`, uploaded as `<name>.json` unless `fileName` is given. */
export function datasetSample(name: CaseName, fileName = `${name}.json`): DatasetSample {
  const item = caseNamed(name);
  return { name, fileName, bytes: caseBytes(item), expected: expectation(item) };
}

/** Every sample, in `caseNames` order. */
export function datasetSamples(): DatasetSample[] {
  return caseNames.map((name) => datasetSample(name));
}

/** The sample as a File, the way the upload area receives it. */
export function toFile(sample: DatasetSample): File {
  return new File([sample.bytes], sample.fileName);
}
