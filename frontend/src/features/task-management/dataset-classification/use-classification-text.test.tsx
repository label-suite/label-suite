/** The banner's sentence (spec 03-02 §什麼時候才能離開欄位分類: it says which file). */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { checkClassification } from "./classification-problems";
import { BLANK_CLASSIFICATION, setReviewBasis, setReviewOutcome } from "./classification-state";
import { classified, fileOf, reviewed } from "./classification.test-helper";
import { useClassificationText } from "./use-classification-text";

const A = fileOf("a", "a.json", ["text"]);
const B = fileOf("b", "b.json", ["text"]);
const PUBLIC = classified(classified(BLANK_CLASSIFICATION, "a", { text: "public" }), "b", {
  text: "public",
});
const A_DONE = reviewed(PUBLIC, "a");

function banner(state = A_DONE, files = [A, B]): string | null {
  const { result } = renderHook(() => useClassificationText("wizard"));
  return result.current.banner(
    checkClassification({ files, state, roles: new Map(), basisMaxLength: 500 }),
  );
}

describe("the banner of the classification", () => {
  it("says which file's review is not done when there are several", () => {
    expect(banner()).toBe("「b.json」：請選擇審查結果。");
    const chosen = setReviewOutcome(A_DONE, "b", "no_sensitive_content");
    expect(banner(chosen)).toBe("「b.json」：請寫下審查依據。");
    expect(banner(setReviewBasis(chosen, "b", "字".repeat(501)))).toBe(
      "「b.json」：審查依據最多 500 字，目前 501 字。",
    );
    expect(banner(setReviewOutcome(chosen, "b", "sensitive_fields_protected"))).toBe(
      "「b.json」：還沒有任何欄位標成受保護，請修改分類或審查結果。",
    );
  });

  it("needs no file name with one file", () => {
    expect(banner(PUBLIC, [A])).toBe("請選擇審查結果。");
  });

  it("names file and column of an unclassified column once, and is null when all is done", () => {
    expect(banner(BLANK_CLASSIFICATION)).toBe(
      "a.json 的「text」還沒有分類，請選擇可公開或受保護。",
    );
    expect(banner(A_DONE, [A])).toBeNull();
  });

  it("writes English", async () => {
    await act(() => i18n.changeLanguage("en"));
    try {
      expect(banner()).toBe('"b.json": Choose a review result.');
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });
});
