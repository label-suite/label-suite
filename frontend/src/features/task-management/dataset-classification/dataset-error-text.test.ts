/**
 * The platform's dataset problems in the page's own words (ui-design §錯誤碼對到
 * 畫面上的字; spec task-creation 「平台擋下的資料集問題說出檔案與第幾筆」): every row
 * of that table has a case here, and every rule code only a dataset reports
 * (backend/app/modules/task/service/problems.py) is one of them.
 */
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";
import type { ErrorDetail } from "@/api/generated/label-suite.schemas";

import source from "../../../../../backend/app/modules/task/service/problems.py?raw";

import { OPTIONS_EN, OPTIONS_ZH } from "../task-new/task-new-fixtures.test-helper";
import {
  datasetErrorLines,
  type DatasetErrorContext,
  type DatasetErrorLines,
} from "./dataset-error-text";

const zh = i18n.getFixedT("zh-TW", ["taskNew", "taskDetail"]);
const en = i18n.getFixedT("en", ["taskNew", "taskDetail"]);

const [SINGLE] = OPTIONS_ZH.inputTypes;
const [SINGLE_EN] = OPTIONS_EN.inputTypes;

/** What was sent: two files, of which `b.json` protects `note`. */
const CONTEXT: DatasetErrorContext = {
  place: "wizard",
  limits: OPTIONS_ZH.limits,
  inputs: { name: SINGLE?.name ?? "", count: 1 },
  sent: {
    // Named so that the object's own order is `1`, `2`, `note`, not the table's.
    fieldRoles: { "2": "input", "1": "unused", note: "evidence" },
    listTitle: "note",
    threadFields: { column: "2", text: "t", speaker: "who", turnId: null, replyTo: null },
    dataset: {
      files: ["a", "b"].map((name) => ({
        classification: { public: ["2", "1"], answer: [], split: [], other: ["note"] },
        review: {
          outcome: "deidentified_before_upload",
          basis: name.repeat(501),
          evidenceIndex: 0,
        },
      })),
    },
  },
  fileNames: ["a.json", "b.json"],
  evidenceNames: ["proof.docx"],
  imported: [],
};
const BASICS: DatasetErrorContext = {
  ...CONTEXT,
  place: "basics",
  imported: [{ ordinal: 1, name: "old.json" }],
};

const at = (field: string, code: string): ErrorDetail => ({
  field,
  code,
  location: "body",
  message: `platform message of ${code}`,
});

function linesOf(
  errors: ErrorDetail[],
  context: DatasetErrorContext = CONTEXT,
  t = zh,
): DatasetErrorLines {
  return datasetErrorLines(errors, context, t, t === en ? "en" : "zh-TW");
}

const REFUSED = "「b.json」沒有通過平台的檢查，請確認分類與檔案內容後再試一次。";

/** One case per row of the table: where, which code, the sentence, and the page it is for. */
const CASES: [field: string, code: string, sentence: string, context?: DatasetErrorContext][] = [
  ["payload.dataset", "dataset_required", "至少要有一個資料集。", BASICS],
  ["payload.dataset", "too_many_files", "資料集超過 10 個檔案上限。"],
  ["datasetFiles", "too_many_records", "資料列合計超過 200,000 筆上限。"],
  ["datasetFiles", "total_too_large", "所有檔案合計超過 400 MB 上限。"],
  ["datasetFiles", "too_few_records", "資料集至少要 2 筆資料。"],
  [
    "payload.dataset.keptSources",
    "unknown_source",
    "檔案清單和平台上的不同，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。",
    BASICS,
  ],
  ["payload.rowSource", "row_source_fixed", "要換資料列來源，請先移除已匯入的檔案。", BASICS],
  ["datasetFiles.1", "unsupported_format", "「b.json」：不支援此格式，請上傳 JSON 檔案（.json）"],
  ["datasetFiles.1", "invalid_json", "「b.json」：不支援此格式，請上傳 JSON 檔案（.json）"],
  ["datasetFiles.1", "too_large", "「b.json」：檔案超過 200 MB 上限"],
  ["datasetFiles.1", "not_utf8", "「b.json」不是 UTF-8 編碼，請轉成 UTF-8 後重新上傳"],
  ["datasetFiles.1", "record_source_missing", REFUSED],
  ["datasetFiles.1", "columns_differ", "欄位不一致：「b.json」的欄位與已上傳的檔案不同"],
  [
    "datasetFiles.1",
    "columns_differ",
    "「b.json」的欄位和已匯入的檔案不同，請確認後重新上傳。",
    BASICS,
  ],
  ["datasetFiles.1", "too_many_columns", "「b.json」：欄位超過 1,000 個上限"],
  ["datasetFiles.1", "column_name_too_long", REFUSED],
  ["datasetFiles.1", "duplicate_field", "「b.json」有同名的欄位，請修正來源檔後重新上傳"],
  [
    "datasetFiles.1.records.7",
    "duplicate_field",
    "「b.json」：第 7 筆有同名的欄位，請修正來源檔後重新上傳",
  ],
  ["datasetFiles.1.records.7", "record_too_large", "「b.json」：第 7 筆超過 1 MB 上限"],
  [
    "datasetFiles.0.records.3",
    "unsupported_number",
    "「a.json」：第 3 筆有平台存不下的數字，請修正來源檔後重新上傳",
  ],
  [
    "datasetFiles.0.records.3",
    "too_deep",
    "「a.json」：第 3 筆的內容超過 100 層，請修正來源檔後重新上傳",
  ],
  [
    "datasetFiles.0.records.1200",
    "invalid_json",
    "「a.json」：第 1,200 筆不是合法的 JSON，請修正來源檔後重新上傳。",
  ],
  [
    "datasetFiles.0.records.3",
    "unknown_split",
    "「a.json」：第 3 筆的資料切分不是訓練、驗證或測試，請修正來源檔後重新上傳。",
  ],
  [
    "datasetFiles.0.records.3",
    "missing_value",
    "「a.json」：第 3 筆在有用途的欄位缺值，請修正來源檔後重新上傳。",
  ],
  ["payload.dataset.files.1.classification", "unclassified_column", REFUSED],
  ["payload.dataset.files.1.classification.other.0", "not_a_column", REFUSED],
  ["payload.dataset.files.1.classification.other.0", "duplicate", REFUSED],
  [
    "payload.dataset.files.1.classification.other.0",
    "role_not_public",
    "「note」的用途是背景，不能受保護。請改成可公開，或回基本資料把用途改成不使用。",
  ],
  [
    "payload.dataset.files.1.classification.other.0",
    "role_not_public",
    "「note」的用途是背景，不能受保護。請改成可公開，或在上方把用途改成不使用。",
    BASICS,
  ],
  ["payload.dataset.files.1.classification.other.0", "list_title_not_public", REFUSED],
  ["payload.dataset.files.1.classification.other.0", "thread_field_not_public", REFUSED],
  [
    "payload.dataset.files.1.classification.split",
    "several_split_columns",
    "「b.json」：一個檔案只能有一欄是資料切分。",
  ],
  [
    "payload.dataset.files.1.review.outcome",
    "review_contradicts_classification",
    "「b.json」：還沒有任何欄位標成受保護，請修改分類或審查結果。",
  ],
  ["payload.dataset.files.1.review.basis", "blank", "「b.json」：請寫下審查依據。"],
  [
    "payload.dataset.files.1.review.basis",
    "too_long",
    "「b.json」：審查依據最多 500 字，目前 501 字。",
  ],
  ["payload.dataset.files.1.review.basis", "invalid_characters", REFUSED],
  ["payload.dataset.files.1.review.evidenceIndex", "evidence_mismatch", REFUSED],
  [
    "reviewEvidence.0",
    "unsupported_format",
    "「proof.docx」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
  ],
  ["reviewEvidence.0", "too_large", "「proof.docx」超過 20 MB，沒有加入。每個附件最多 20 MB。"],
  ["payload.listTitle", "not_a_column", "「note」不是可以用的欄位，請改選其他欄位。"],
  ["payload.threadFields.speaker", "not_a_column", "「who」不是可以用的欄位，請改選其他欄位。"],
  ["payload.listTitle", "role_not_allowed", "原本選定的欄位已不可用，清單標題已改回自動。"],
  ["payload.listTitle", "list_title_column", "原本選定的欄位已不可用，清單標題已改回自動。"],
  [
    "payload.fieldRoles",
    "input_count_mismatch",
    "輸入類型是「單一項目」，請恰好指定 1 個輸入欄位（目前 1 個）",
  ],
];

describe("datasetErrorLines", () => {
  it.each(CASES)("%s %s", (field, code, sentence, context) => {
    expect(linesOf([at(field, code)], context)).toEqual({ lines: [sentence], unnamed: false });
  });

  it("has a case for every rule code only a dataset reports", () => {
    const table = /^DATASET_PROBLEM_MESSAGES[^{]*\{(.*?)^\}/ms.exec(source)?.[1] ?? "";
    const codes = [...table.matchAll(/^ {4}"(\w+)":/gm)].map(([, code]) => code);
    // These two cannot follow from what the page sends, so they read as any other failure.
    const unnamed = ["incomplete_dataset", "dataset_unchanged"];

    expect(codes.length).toBeGreaterThan(20);
    const covered = new Set([...CASES.map(([, code]) => code), ...unnamed]);
    expect(codes.filter((code) => code !== undefined && !covered.has(code))).toEqual([]);
    for (const code of unnamed) {
      expect(linesOf([at("payload.dataset", code)])).toEqual({ lines: [], unnamed: true });
    }
  });

  it("counts a role's position in the object as it was sent, not in the table", () => {
    // The browser writes the keys "1", "2" first, whatever the table's order is.
    expect(JSON.stringify(CONTEXT.sent.fieldRoles)).toMatch(/^\{"1"/);

    expect(linesOf([at("payload.fieldRoles.0", "not_a_column")]).lines).toEqual([
      "「1」不是可以用的欄位，請改選其他欄位。",
    ]);
    expect(linesOf([at("payload.fieldRoles.1", "not_a_column")]).lines).toEqual([
      "「2」不是可以用的欄位，請改選其他欄位。",
    ]);
  });

  it("names the column and the first of its records without a value in the imported data", () => {
    const errors = [
      at("payload.fieldRoles.2", "missing_value"),
      at("dataset.files.1.records.7", "missing_value"),
      at("dataset.files.1.records.9", "missing_value"),
      at("payload.fieldRoles.1", "missing_value"),
      at("dataset.files.1.records.4", "missing_value"),
    ];

    expect(linesOf(errors, BASICS).lines).toEqual([
      "「note」在已匯入的資料裡有缺值，例如「old.json」第 7 筆，不能當輸入或背景。請改成不使用。",
      "「2」在已匯入的資料裡有缺值，例如「old.json」第 4 筆，不能當輸入或背景。請改成不使用。",
    ]);
  });

  it("沒有對應文字的代碼: with a file it is named, without one it reads as any failure", () => {
    expect(linesOf([at("datasetFiles.0", "brand_new"), at("payload.x", "brand_new")])).toEqual({
      lines: ["「a.json」沒有通過平台的檢查，請確認分類與檔案內容後再試一次。"],
      unnamed: true,
    });
    expect(linesOf([at("datasetFiles.9", "brand_new")])).toEqual({ lines: [], unnamed: true });
  });

  it("says a file's problem once, with its first record, and five sentences at most", () => {
    const deep = [3, 5, 8].map((row) => at(`datasetFiles.0.records.${String(row)}`, "too_deep"));
    expect(linesOf(deep).lines).toEqual([
      "「a.json」：第 3 筆的內容超過 100 層，請修正來源檔後重新上傳",
    ]);

    const many = ["too_deep", "duplicate_field", "unsupported_number"].flatMap((code) => [
      at("datasetFiles.0.records.1", code),
      at("datasetFiles.1.records.1", code),
    ]);
    expect(linesOf(many).lines).toHaveLength(5);
  });

  it("writes the same in English and never shows the platform's message", () => {
    const errors = CASES.map(([field, code]) => at(field, code));
    for (const error of errors) {
      const { lines } = linesOf(
        [error],
        { ...CONTEXT, inputs: { name: SINGLE_EN?.name ?? "", count: 1 } },
        en,
      );
      expect(lines.join()).not.toMatch(/[一-鿿]|platform message/);
    }
    expect(linesOf([at("datasetFiles.1.records.7", "duplicate_field")], CONTEXT, en).lines).toEqual(
      [
        '"b.json": record 7 has columns with the same name. Fix the source file and upload it again.',
      ],
    );
  });
});
