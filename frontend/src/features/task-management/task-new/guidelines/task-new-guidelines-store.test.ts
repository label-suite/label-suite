/**
 * Step four's store (design D4; ui-design §狀態管理; spec task-creation
 * 「第四步的兩組說明與附件」, store half).
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  addGuidelineFiles,
  clearGuidelines,
  getGuidelinesState,
  isGuidelinesDirty,
  removeGuidelineFile,
  setForceDisplay,
  setGuidelineText,
} from "./task-new-guidelines-store";

beforeEach(() => {
  clearGuidelines();
});

describe("task-new-guidelines-store", () => {
  it("starts with two empty groups and force display off", () => {
    expect(getGuidelinesState()).toEqual({
      annotator: { text: "", files: [] },
      reviewer: { text: "", files: [] },
      forceDisplay: false,
    });
    expect(isGuidelinesDirty()).toBe(false);
  });

  it("keeps each group's files apart, in the order added, with their kind", () => {
    const pdf = new File(["a"], "a.pdf");
    const png = new File(["b"], "b.PNG");
    const md = new File(["c"], "c.markdown");

    addGuidelineFiles("annotator", [pdf, png]);
    addGuidelineFiles("annotator", [md]);

    const { annotator, reviewer } = getGuidelinesState();
    expect(annotator.files.map((entry) => [entry.file, entry.kind])).toEqual([
      [pdf, "pdf"],
      [png, "image"],
      [md, "markdown"],
    ]);
    expect(new Set(annotator.files.map((entry) => entry.id)).size).toBe(3);
    expect(reviewer.files).toEqual([]);
  });

  it("removes only the one file, a same-named one staying", () => {
    addGuidelineFiles("reviewer", [new File(["1"], "g.pdf"), new File(["2"], "g.pdf")]);
    const [first, second] = getGuidelinesState().reviewer.files;
    if (first === undefined || second === undefined) throw new Error("two files expected");

    removeGuidelineFile("reviewer", first.id);

    expect(getGuidelinesState().reviewer.files).toEqual([second]);
  });

  it("is dirty with any text, any file or force display on", () => {
    setGuidelineText("annotator", "先讀完整句");
    expect(isGuidelinesDirty()).toBe(true);
    setGuidelineText("annotator", "");
    expect(isGuidelinesDirty()).toBe(false);

    addGuidelineFiles("reviewer", [new File(["x"], "x.pdf")]);
    expect(isGuidelinesDirty()).toBe(true);
    clearGuidelines();

    setForceDisplay(true);
    expect(isGuidelinesDirty()).toBe(true);
  });

  it("清除後全部回到初始: clearing returns to the start", () => {
    setGuidelineText("reviewer", "判定原則");
    addGuidelineFiles("annotator", [new File(["x"], "x.pdf")]);
    setForceDisplay(true);

    clearGuidelines();

    expect(getGuidelinesState()).toEqual({
      annotator: { text: "", files: [] },
      reviewer: { text: "", files: [] },
      forceDisplay: false,
    });
  });
});
