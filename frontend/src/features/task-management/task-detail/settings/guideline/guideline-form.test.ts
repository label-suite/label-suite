/** The guideline section's values and checks (task-members-settings design D4, D14). */
import { describe, expect, it } from "vitest";

import { settingsData } from "../settings-fixtures.test-helper";
import {
  attachmentKind,
  firstTooLong,
  guidelineChanged,
  guidelinePayload,
  guidelineValuesOf,
  keptAttachments,
} from "./guideline-form";

const DETAIL = settingsData({
  guideline: {
    versionNo: 3,
    forceGuideline: false,
    annotator: {
      text: "請標出意圖",
      attachments: [
        { index: 0, fileName: "rules.pdf", mediaType: "application/pdf", byteSize: 10 },
        { index: 1, fileName: "map.png", mediaType: "image/png", byteSize: 20 },
      ],
    },
    reviewer: { text: "", attachments: [] },
  },
});

describe("guideline values", () => {
  it("starts from the stored texts, every stored attachment and the switch", () => {
    expect(guidelineValuesOf(DETAIL)).toEqual({
      annotator: { text: "請標出意圖", kept: [0, 1], added: [] },
      reviewer: { text: "", kept: [], added: [] },
      forceGuideline: false,
    });
  });

  it("lists the kept attachments in their kept order", () => {
    const values = guidelineValuesOf(DETAIL);
    const kept = keptAttachments(DETAIL, "annotator", { ...values.annotator, kept: [1] });

    expect(kept.map((item) => item.fileName)).toEqual(["map.png"]);
  });

  it("counts as changed only when a text, an attachment or the switch changed", () => {
    const base = guidelineValuesOf(DETAIL);
    const file = new File(["x"], "new.md");

    expect(guidelineChanged(base, guidelineValuesOf(DETAIL))).toBe(false);
    expect(guidelineChanged(base, { ...base, annotator: { ...base.annotator, text: "改" } })).toBe(
      true,
    );
    expect(guidelineChanged(base, { ...base, annotator: { ...base.annotator, kept: [0] } })).toBe(
      true,
    );
    expect(
      guidelineChanged(base, {
        ...base,
        reviewer: { ...base.reviewer, added: [{ id: "a", file, kind: "markdown" }] },
      }),
    ).toBe(true);
  });

  it("counts a change of the switch alone as a change", () => {
    const base = guidelineValuesOf(DETAIL);

    expect(guidelineChanged(base, { ...base, forceGuideline: true })).toBe(true);
  });

  it("names the first group over the limit", () => {
    const base = guidelineValuesOf(DETAIL);

    expect(firstTooLong(base, 10)).toBeNull();
    expect(
      firstTooLong({ ...base, reviewer: { ...base.reviewer, text: "x".repeat(11) } }, 10),
    ).toBe("reviewer");
  });

  it("builds the payload with the kept indexes and never the files", () => {
    const base = guidelineValuesOf(DETAIL);

    expect(guidelinePayload({ ...base, forceGuideline: true }, "rev-1")).toEqual({
      revision: "rev-1",
      annotatorGuidelineText: "請標出意圖",
      reviewerGuidelineText: "",
      keptAnnotatorAttachments: [0, 1],
      keptReviewerAttachments: [],
      forceGuideline: true,
    });
  });

  it.each([
    ["a.pdf", "pdf"],
    ["b.md", "markdown"],
    ["c.markdown", "markdown"],
    ["d.webp", "image"],
  ] as const)("tags %s as %s", (name, kind) => {
    expect(attachmentKind(name)).toBe(kind);
  });
});
