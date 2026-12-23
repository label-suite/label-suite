/**
 * What still keeps the dataset from being complete, and which of it comes
 * first (spec dataset-classification; dataset-classify design D9). The file
 * buttons, the cells, the page's banner and 「下一步」 all read this one result.
 */
import { describe, expect, it } from "vitest";

import type { FieldRoles } from "../task-new/field-role";
import {
  BLANK_CLASSIFICATION,
  finishSplitCheck,
  setReviewBasis,
  setReviewOutcome,
  startSplitCheck,
  type ClassificationState,
} from "./classification-state";
import { checkClassification } from "./classification-problems";
import { classified, fileOf, reviewed, rolesOf } from "./classification.test-helper";

const FILE = fileOf("a", "a.json", ["text", "note", "label"]);
const NO_ROLES = rolesOf({});
const MAX = 500;

function check(state: ClassificationState, roles: FieldRoles = NO_ROLES, files = [FILE]) {
  return checkClassification({ files, state, roles, basisMaxLength: MAX });
}

/** The only file's result. */
function only(state: ClassificationState, roles: FieldRoles = NO_ROLES) {
  const [file] = check(state, roles).files;
  if (file === undefined) throw new Error("no file");
  return file;
}

const DONE = reviewed(
  classified(BLANK_CLASSIFICATION, "a", { text: "public", note: "other", label: "answer" }),
  "a",
);

/** `DONE` with `label` as the data split and its values checked. */
function withSplit(invalid: number, hasTest: boolean): ClassificationState {
  const target = { fileId: "a", column: "label" };
  return finishSplitCheck(
    startSplitCheck(classified(DONE, "a", { label: "split" }), target, 1),
    target,
    1,
    { invalid, hasTest },
  );
}

describe("a file's columns", () => {
  it("says at once what is missing, and names the first column only at the top", () => {
    const result = check(BLANK_CLASSIFICATION);

    expect(result.complete).toBe(false);
    expect(result.first).toEqual({ kind: "unclassified", column: "text", fileName: "a.json" });
    expect([...(result.files[0]?.columns.keys() ?? [])]).toEqual(["text", "note", "label"]);
    expect(result.files[0]?.counts).toEqual({
      public: 0,
      answer: 0,
      split: 0,
      other: 0,
      unclassified: 3,
    });
  });

  it("is complete when every column is classified and the review is done", () => {
    const result = check(DONE);

    expect(result).toMatchObject({ complete: true, first: null });
    expect(result.files[0]).toMatchObject({ complete: true, classified: true, reviewed: true });
  });

  it("[03-02-S256] 標準答案可以有多欄: two answer columns are no problem", () => {
    const state = classified(DONE, "a", { note: "answer", label: "answer" });

    expect(check(state).complete).toBe(true);
    expect(only(state).counts.answer).toBe(2);
  });

  it("[03-02-S235] 回第一步改用途造成衝突: the kind is kept and the column is a conflict", () => {
    const result = check(DONE, rolesOf({ note: "evidence" }));

    expect(result.complete).toBe(false);
    expect(result.first).toEqual({
      kind: "role",
      column: "note",
      role: "evidence",
      fileName: "a.json",
    });
    expect(result.files[0]).toMatchObject({ conflict: true, classified: true, complete: false });
    expect(result.files[0]?.counts.other).toBe(1);
  });

  it("[03-02-S238] 切分只能有一欄: every split column says so", () => {
    const { columns, complete, conflict } = only(
      classified(DONE, "a", { note: "split", label: "split" }),
    );

    expect(complete).toBe(false);
    expect(conflict).toBe(true);
    expect([...columns.values()].map((problem) => problem.kind)).toEqual([
      "severalSplits",
      "severalSplits",
    ]);
  });

  it("holds the file while the split's values are being checked, without a problem", () => {
    const state = classified(DONE, "a", { label: "split" });

    for (const waiting of [state, startSplitCheck(state, { fileId: "a", column: "label" }, 1)]) {
      const result = check(waiting);
      expect(result).toMatchObject({ complete: false, first: null });
      expect([...(result.files[0]?.checking ?? [])]).toEqual(["label"]);
    }
  });

  it("counts the values that are no split, and passes when there are none", () => {
    expect(check(withSplit(3, false)).first).toEqual({
      kind: "splitValues",
      column: "label",
      count: 3,
      fileName: "a.json",
    });
    expect(check(withSplit(0, false)).complete).toBe(true);
  });

  it("does not pass a split column whose file could not be read again", () => {
    const target = { fileId: "a", column: "label" };
    const state = startSplitCheck(classified(DONE, "a", { label: "split" }), target, 1);

    expect(check(finishSplitCheck(state, target, 1, null)).first?.kind).toBe("splitUnreadable");
  });

  it("shows one problem per cell: the role before the several splits", () => {
    const state = classified(DONE, "a", { note: "split", label: "split" });

    expect(only(state, rolesOf({ note: "input" })).columns.get("note")?.kind).toBe("role");
  });
});

describe("a file without an answer column", () => {
  it("only says so, once every column is classified", () => {
    const state = classified(DONE, "a", { label: "public" });

    expect(only(state)).toMatchObject({ complete: true, noAnswer: "plain" });
    expect(only(DONE).noAnswer).toBeNull();
    expect(only(BLANK_CLASSIFICATION).noAnswer).toBeNull();
  });

  it("names the consequence when the split has a test record", () => {
    expect(only(withSplit(0, true))).toMatchObject({ complete: true, noAnswer: "withTest" });
    expect(only(withSplit(0, false))).toMatchObject({ complete: true, noAnswer: "plain" });
  });
});

describe("a file's review", () => {
  it("asks for the result, then for the basis", () => {
    const state = classified(BLANK_CLASSIFICATION, "a", {
      text: "public",
      note: "other",
      label: "answer",
    });

    expect(check(state).first).toEqual({ kind: "outcome", fileName: "a.json" });
    expect(only(state).review).toEqual({ outcome: { kind: "outcome" }, basis: { kind: "basis" } });
    const chosen = setReviewOutcome(state, "a", "sensitive_fields_protected");
    expect(check(chosen).first).toEqual({ kind: "basis", fileName: "a.json" });
  });

  it("[03-02-S243] 審查依據不能只有空白: spaces and line breaks are no basis", () => {
    const state = setReviewBasis(DONE, "a", " \n　 ");

    expect(check(state)).toMatchObject({ complete: false, first: { kind: "basis" } });
  });

  it("[03-02-S260] 審查依據最多五百字: 500 pass, 501 do not, spaces around not counted", () => {
    const fits = setReviewBasis(DONE, "a", `  ${"字".repeat(MAX - 1)}😀\n`);
    const over = setReviewBasis(DONE, "a", "字".repeat(MAX + 1));

    expect(check(fits).complete).toBe(true);
    expect(check(over).first).toEqual({
      kind: "basisTooLong",
      length: 501,
      max: 500,
      fileName: "a.json",
    });
  });

  it("[03-02-S244] 審查與分類互相矛盾: protected by the review, but no column is", () => {
    const state = setReviewOutcome(
      classified(DONE, "a", { text: "public", note: "public", label: "public" }),
      "a",
      "sensitive_fields_protected",
    );

    expect(check(state)).toMatchObject({ complete: false, first: { kind: "contradiction" } });
    expect(only(state).reviewed).toBe(false);
    expect(check(classified(state, "a", { note: "other" })).complete).toBe(true);
  });
});

describe("several files", () => {
  const B = fileOf("b", "b.json", ["text", "note"]);

  it("needs every file, and names the first file that is not complete", () => {
    const result = check(classified(DONE, "b", { text: "public" }), NO_ROLES, [FILE, B]);

    expect(result.complete).toBe(false);
    expect(result.files.map((file) => file.complete)).toEqual([true, false]);
    expect(result.first).toEqual({ kind: "unclassified", column: "note", fileName: "b.json" });
  });

  it("is not complete without any file", () => {
    expect(check(BLANK_CLASSIFICATION, NO_ROLES, []).complete).toBe(false);
  });

  it("names the thousandth column when it is the only one left", () => {
    const names = Array.from({ length: 1000 }, (_, index) => `c${String(index + 1)}`);
    const kinds = Object.fromEntries(names.slice(0, 999).map((name) => [name, "public" as const]));

    const result = check(classified(BLANK_CLASSIFICATION, "w", kinds), NO_ROLES, [
      fileOf("w", "wide.json", names),
    ]);

    expect(result.first).toMatchObject({ kind: "unclassified", column: "c1000" });
  });
});
