/**
 * The browser reads every shared case the way the platform does (spec
 * dataset-ingestion 「平台和瀏覽器讀出同樣的結果」; dataset-import design D10).
 * The backend's twin is tests/unit/dataset/test_reading_cases.py. A new case in
 * the list needs no change here. Its `profile` compares the types, the
 * empty lists and the shape of a conversation too (spec dataset-editing-preview 「和瀏覽器算的相同」).
 */
import { describe, expect, it } from "vitest";

import { caseBytes, readingCases, type ReadingCase } from "./dataset-samples.test-helper";
import { profileFields, summarizeRecords } from "./field-profile";
import { readDatasetText } from "./read-dataset-stream";
import { extractRecords, isPlainObject, parseDatasetText } from "./record-source";

/** The file cut into chunks of `size` bytes, so characters and numbers are split. */
function chunked(bytes: Uint8Array, size: number) {
  return {
    size: bytes.length,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (let start = 0; start < bytes.length; start += size) {
            controller.enqueue(bytes.slice(start, start + size));
          }
          controller.close();
        },
      }),
  };
}

/** The 1-based positions of the records in the list at `path`. */
function recordRows(root: unknown, path: ReadingCase["rowSource"]): number[] {
  let node = root;
  for (const step of path) node = (node as Record<string | number, unknown>)[step];
  return (node as unknown[]).flatMap((item, index) => (isPlainObject(item) ? [index + 1] : []));
}

/** What the page makes of the file, or null when it keeps the file out. */
async function browserReading(item: ReadingCase, chunkSize: number) {
  const read = await readDatasetText(chunked(caseBytes(item), chunkSize), () => {});
  if (!read.ok) return null;
  const parsed = parseDatasetText(read.text);
  if (!parsed.ok) return null;
  const records = extractRecords(parsed.root, item.rowSource);
  if (records === null) return null;
  const { columns, total, fields } = profileFields(records);
  return {
    count: total,
    rows: recordRows(parsed.root, item.rowSource),
    columns: [...columns].sort(),
    missing: Object.fromEntries([...fields].map(([name, field]) => [name, field.missing])),
  };
}

const VALUE_TYPES = ["string", "number", "boolean", "array", "object"] as const;
const SHAPE_FLAGS = [
  ["text", "isText"],
  ["turnId", "isTurnId"],
  ["scalar", "isScalar"],
  ["filled", "isFilled"],
] as const;

/** The types, empty lists and shapes the page makes of the file, in the list's own words. */
async function browserProfile(item: ReadingCase) {
  const read = await readDatasetText(chunked(caseBytes(item), 3), () => {});
  const parsed = read.ok ? parseDatasetText(read.text) : null;
  const records = parsed?.ok ? extractRecords(parsed.root, item.rowSource) : null;
  const summary = records === null ? null : summarizeRecords(records);
  if (summary === null) return null;
  return {
    types: Object.fromEntries(
      summary.fields.map(([name, { types }]) => [
        name,
        VALUE_TYPES.filter((type) => types.includes(type)),
      ]),
    ),
    // Only the columns that have one, as the list names them.
    emptyLists: Object.fromEntries(
      summary.fields.flatMap(([name, { emptyLists }]) =>
        emptyLists > 0 ? [[name, emptyLists]] : [],
      ),
    ),
    shapes: summary.shapeRows.map((row) =>
      Object.fromEntries(
        row.map(([name, shape]) => [
          name,
          shape === null
            ? null
            : Object.fromEntries(
                shape.keys.map(([key, flags]) => [
                  key,
                  SHAPE_FLAGS.flatMap(([flag, word]) => (flags[flag] ? [word] : [])),
                ]),
              ),
        ]),
      ),
    ),
  };
}

const CASES = readingCases().map((item) => [item.name, item] as const);

describe("the shared reading cases", () => {
  it("has cases to run", () => {
    expect(CASES.length).toBeGreaterThan(50);
  });

  it.each(CASES)("%s", async (_name, item) => {
    const { expected, browser } = item;

    const reading = await browserReading(item, 3);

    if (browser === "refused") {
      expect(reading).toBeNull();
    } else if (browser === "reads") {
      expect(expected.error).toBeDefined();
      expect(reading).not.toBeNull();
    } else {
      expect(reading).toEqual({ ...expected, columns: [...(expected.columns ?? [])].sort() });
    }
  });

  const PROFILED = CASES.filter(
    ([, item]) => item.profile !== undefined && item.browser !== "refused",
  );

  it("has profiles to compare, the sub-field named like a built-in among them", () => {
    expect(PROFILED.length).toBeGreaterThan(20);
    expect(PROFILED.map(([name]) => name)).toContain("subfieldNamedLikeABuiltIn");
  });

  it.each(PROFILED)(
    "和瀏覽器算的相同: the types, the empty lists and the shapes of %s",
    async (_name, item) => {
      expect(await browserProfile(item)).toEqual({ emptyLists: {}, ...item.profile });
    },
  );
});
