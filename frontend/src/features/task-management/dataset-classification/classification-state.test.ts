/**
 * The classification's changes (spec dataset-classification; dataset-classify
 * design D8): what each action touches and, above all, what it leaves alone.
 */
import { describe, expect, it } from "vitest";

import {
  applyToOthers,
  BLANK_CLASSIFICATION,
  clearForNewSource,
  dropFile,
  fileClassification,
  finishSplitCheck,
  isProtected,
  markRestOther,
  noteRevertedTitle,
  restColumns,
  revertedTitle,
  setColumnKind,
  setReviewEvidence,
  startSplitCheck,
  uncheckedSplits,
} from "./classification-state";
import { classified, reviewed, rolesOf } from "./classification.test-helper";

const A = { id: "a", columns: ["text", "note", "label"] };
const B = { id: "b", columns: ["text", "note", "label"] };
const ALL = { text: "public", note: "other", label: "answer" } as const;

describe("classifying columns", () => {
  it("[03-02-S231] 新欄位都是未分類: a file nobody touched has no kind and no review", () => {
    const file = fileClassification(BLANK_CLASSIFICATION, "a");

    expect(file.kinds.size).toBe(0);
    expect(file.review).toEqual({ outcome: null, basis: "", evidence: null });
  });

  it("欄名像答案也照宣告處理: gold_label made public stays public", () => {
    const state = setColumnKind(BLANK_CLASSIFICATION, "a", "gold_label", "public");

    expect([...fileClassification(state, "a").kinds]).toEqual([["gold_label", "public"]]);
  });

  it("[03-02-S236] 其餘一次標成個資或其他: only unclassified columns without a role", () => {
    const file = { id: "a", columns: ["text", "note", "member", "source"] };
    const roles = rolesOf({ text: "input" });
    const before = classified(BLANK_CLASSIFICATION, "a", { source: "public" });

    expect(restColumns(before, file, roles)).toEqual(["note", "member"]);
    const after = markRestOther(before, file, roles);

    expect(Object.fromEntries(fileClassification(after, "a").kinds)).toEqual({
      source: "public",
      note: "other",
      member: "other",
    });
    expect(restColumns(after, file, roles)).toEqual([]);
  });
});

describe("several files", () => {
  it("[03-02-S247] 套用分類不套用審查: the kinds are copied, the review is not", () => {
    const state = reviewed(classified(BLANK_CLASSIFICATION, "a", ALL), "a");

    const after = applyToOthers(classified(state, "b", { note: "public" }), "a", [A, B]);

    expect(fileClassification(after, "b").kinds).toEqual(fileClassification(after, "a").kinds);
    expect(fileClassification(after, "b").review).toEqual({
      outcome: null,
      basis: "",
      evidence: null,
    });
    expect(fileClassification(after, "a")).toEqual(fileClassification(state, "a"));
  });

  it("keeps the other file's own review and document when it is applied", () => {
    const evidence = { id: "e", file: new File(["x"], "b.pdf"), kind: "pdf" as const };
    const state = setReviewEvidence(
      reviewed(classified(BLANK_CLASSIFICATION, "a", ALL), "b"),
      "b",
      evidence,
    );

    const after = applyToOthers(state, "a", [A, B]);

    expect(fileClassification(after, "b").review).toEqual(fileClassification(state, "b").review);
  });

  it("追加檔案不影響已完成的: filling in the new file leaves the finished one as it was", () => {
    const state = reviewed(classified(BLANK_CLASSIFICATION, "a", ALL), "a");

    const after = reviewed(classified(state, "b", { text: "public" }), "b");

    expect(fileClassification(after, "a")).toEqual(fileClassification(state, "a"));
    expect(fileClassification(after, "b").kinds.size).toBe(1);
  });

  it("重新上傳同一個檔案要重做: a removed file takes everything with it", () => {
    const evidence = { id: "e", file: new File(["x"], "a.pdf"), kind: "pdf" as const };
    const state = setReviewEvidence(
      reviewed(classified(BLANK_CLASSIFICATION, "a", ALL), "a"),
      "a",
      evidence,
    );

    const after = dropFile(classified(state, "b", ALL), "a");

    expect(fileClassification(after, "a")).toEqual(fileClassification(BLANK_CLASSIFICATION, "a"));
    expect(fileClassification(after, "b").kinds.size).toBe(3);
  });

  it("換資料列來源會清空分類: every file starts over and the note shows until a choice", () => {
    const state = reviewed(classified(BLANK_CLASSIFICATION, "a", ALL), "a");

    const cleared = clearForNewSource(state);

    expect(cleared.files.size).toBe(0);
    expect(cleared.sourceChanged).toBe(true);
    expect(clearForNewSource(cleared).sourceChanged).toBe(true);
    expect(setColumnKind(cleared, "a", "text", "public").sourceChanged).toBe(false);
  });

  it("does not say the source changed when nothing had been filled in", () => {
    expect(clearForNewSource(BLANK_CLASSIFICATION).sourceChanged).toBe(false);
  });

  it("用途重設不影響分類: roles are not part of the state, so a reset cannot reach it", () => {
    const state = dropFile(reviewed(classified(BLANK_CLASSIFICATION, "a", ALL), "a"), "b");

    // Marking the rest under other roles changes nothing that was already chosen.
    expect(markRestOther(state, A, rolesOf({}))).toEqual(state);
    expect(markRestOther(state, A, rolesOf({ note: "input" }))).toEqual(state);
  });
});

describe("the check of a data split column", () => {
  const target = { fileId: "a", column: "label" };
  const split = classified(BLANK_CLASSIFICATION, "a", { text: "public", label: "split" });

  it("asks once for each split column", () => {
    expect(uncheckedSplits(split, [A, B])).toEqual([target]);
    expect(uncheckedSplits(startSplitCheck(split, target, 7), [A, B])).toEqual([]);
  });

  it("keeps the answer of the job it waits for", () => {
    const done = finishSplitCheck(startSplitCheck(split, target, 7), target, 7, {
      invalid: 2,
      hasTest: true,
    });

    expect(fileClassification(done, "a").splitChecks.get("label")).toEqual({
      status: "done",
      invalid: 2,
      hasTest: true,
    });
  });

  it("ignores a stale answer: another job, a removed file or a changed source", () => {
    const answer = { invalid: 0, hasTest: false };
    const waiting = startSplitCheck(split, target, 8);

    expect(finishSplitCheck(waiting, target, 7, answer)).toBe(waiting);
    const removed = dropFile(waiting, "a");
    expect(finishSplitCheck(removed, target, 8, answer)).toBe(removed);
    const cleared = clearForNewSource(waiting);
    expect(finishSplitCheck(cleared, target, 8, answer)).toBe(cleared);
  });

  it("says so when the file could not be read again", () => {
    const failed = finishSplitCheck(startSplitCheck(split, target, 7), target, 7, null);

    expect(fileClassification(failed, "a").splitChecks.get("label")).toEqual({ status: "failed" });
  });
});

describe("the list title's column", () => {
  it("is protected as soon as one file protects it", () => {
    const state = classified(BLANK_CLASSIFICATION, "a", { id: "public", note: "other" });

    expect(isProtected(state, "id")).toBe(false);
    expect(isProtected(state, "text")).toBe(false);
    expect(isProtected(setColumnKind(state, "b", "id", "other"), "id")).toBe(true);
  });

  it("is named by the note until it is public again, and not again after that", () => {
    const state = noteRevertedTitle(setColumnKind(BLANK_CLASSIFICATION, "a", "id", "other"), "id");

    expect(revertedTitle(state)).toBe("id");
    const back = setColumnKind(state, "a", "id", "public");
    expect(revertedTitle(back)).toBeNull();
    expect(revertedTitle(setColumnKind(back, "a", "id", "other"))).toBeNull();
  });
});
