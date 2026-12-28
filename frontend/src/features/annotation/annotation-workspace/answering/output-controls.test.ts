/**
 * The one table from interactions to controls, and what follows from it
 * (annotation-answering design D6; ui-design §中欄由上而下).
 */
import { describe, expect, it } from "vitest";

import { AnnotationWorkspaceOutputTypeDataPreview } from "@/api/generated/label-suite.schemas";

import { answerItem } from "./answer-blocks";
import { ENTITY, FREE_TEXT, SINGLE, input, rules } from "./answering-fixtures.test-helper";
import { OUTPUT_CONTROLS, questionParts } from "./output-controls";
import { rulesOf } from "./output-rules";
import { startsOf } from "./output-starts";

const single = answerItem([input("text", "CANARY-text")], []);

it("has a control for every interaction of the contract, and no other", () => {
  expect(Object.keys(OUTPUT_CONTROLS).sort()).toEqual(
    Object.values(AnnotationWorkspaceOutputTypeDataPreview).sort(),
  );
});

describe("questionParts", () => {
  it("leaves to a control what it shows itself", () => {
    expect(questionParts([SINGLE])).toEqual({ showsInput: true, showsEvidence: true });
    expect(questionParts([SINGLE, ENTITY])).toEqual({
      showsInput: false,
      showsEvidence: true,
    });
    expect(questionParts([SINGLE, FREE_TEXT])).toEqual({
      showsInput: false,
      showsEvidence: false,
    });
  });
});

describe("rulesOf", () => {
  it("reads only the registered field where several are of the same kind", () => {
    const made = {
      ...ENTITY,
      answerRules: rules({ labelSetting: "used", overlapSetting: "may" }),
      fields: [
        { key: "other", kind: "label_list" as const, dimensionKeys: null },
        { key: "used", kind: "label_list" as const, dimensionKeys: null },
        { key: "shows", kind: "boolean" as const, dimensionKeys: null },
        { key: "may", kind: "boolean" as const, dimensionKeys: null },
      ],
      settings: { other: [{ name: "x" }], used: [{ name: "y" }], shows: true, may: false },
    };

    expect(rulesOf(made, single)).toMatchObject({ labels: ["y"], allowsOverlap: false });
    const spans = [{ segment: null, start: 0, end: 2, label: "x", text: null, utterance: null }];
    const [start] = startsOf([made], single, [
      { outputType: made.key, value: { shape: "spans", value: spans } },
    ]);
    expect(start?.start).toMatchObject({ value: { spans: [] }, mismatched: 1 });
  });
});
