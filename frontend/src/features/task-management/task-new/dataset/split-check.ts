/**
 * Checks the column chosen as the data split over every record of a file
 * (spec dataset-classification 「資料切分每個檔案最多一欄而且值要合法」). It runs in
 * the Worker, since the page holds no records, and says only how many values
 * are no split and whether some record is a test: never which value it was.
 *
 * The six spellings are the platform's (`SPLIT_SPELLINGS` in
 * backend/app/modules/dataset/reading_rules.py), compared letter by letter. A
 * missing value is no wrong value.
 */
import { isMissingValue } from "./field-profile";
import { extractRecords, parseDatasetText, type SourcePath } from "./record-source";

/** Whether each accepted spelling declares a test record. */
const SPLIT_SPELLINGS: ReadonlyMap<unknown, boolean> = new Map([
  ["訓練", false],
  ["train", false],
  ["驗證", false],
  ["validation", false],
  ["測試", true],
  ["test", true],
]);

/** Which column to check, and where the records are. */
export interface SplitCheckRequest {
  /** The chosen record source. */
  source: SourcePath;
  /** The column chosen as the data split. */
  column: string;
}

/** What the check found. */
export interface SplitCheckResult {
  /** How many records have a value that is no split. */
  invalid: number;
  /** Some record is a test. */
  hasTest: boolean;
}

/** Checks the file's text; null when it does not parse or has no records there. */
export function checkSplitText(
  text: string,
  { source, column }: SplitCheckRequest,
): SplitCheckResult | null {
  const parsed = parseDatasetText(text);
  const records = parsed.ok ? extractRecords(parsed.root, source) : null;
  if (records === null) return null;
  let invalid = 0;
  let hasTest = false;
  for (const record of records) {
    // Own keys only: `record["constructor"]` would read the built-in of a record without it.
    const value = Object.hasOwn(record, column) ? record[column] : undefined;
    if (isMissingValue(value)) continue;
    const isTest = SPLIT_SPELLINGS.get(value);
    if (isTest === undefined) invalid += 1;
    else if (isTest) hasTest = true;
  }
  return { invalid, hasTest };
}
