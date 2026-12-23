/**
 * The one table from interactions to controls, and what follows from it
 * (annotation-answering design D6; ui-design §中欄由上而下).
 */
import { describe, expect, it } from "vitest";

import { AnnotationWorkspaceOutputTypeDataPreview } from "@/api/generated/label-suite.schemas";

import { answerItem } from "./answer-blocks";
import { ENTITY, FREE_TEXT, RELATION, SINGLE, input } from "./answering-fixtures.test-helper";
import { OUTPUT_CONTROLS, canAnswer, questionParts } from "./output-controls";

const single = answerItem([input("text", "CANARY-text")], []);
const talk = answerItem([input("turns", '[{"text": "嗨"}]', "json")], []);

it("has a control for every interaction of the contract, and no other", () => {
  expect(Object.keys(OUTPUT_CONTROLS).sort()).toEqual(
    Object.values(AnnotationWorkspaceOutputTypeDataPreview).sort(),
  );
});

describe("questionParts", () => {
  it("leaves to a control what it shows itself", () => {
    expect(questionParts([SINGLE], single)).toEqual({ showsInput: true, showsEvidence: true });
    expect(questionParts([SINGLE, ENTITY], single)).toEqual({
      showsInput: false,
      showsEvidence: true,
    });
    expect(questionParts([SINGLE, FREE_TEXT], single)).toEqual({
      showsInput: false,
      showsEvidence: false,
    });
  });

  it("keeps the conversation on the card while the controls that mark it cannot show it", () => {
    expect(questionParts([SINGLE, ENTITY], talk).showsInput).toBe(true);
    expect(questionParts([ENTITY, FREE_TEXT], talk).showsInput).toBe(false);
  });
});

describe("canAnswer", () => {
  it("is false only when everything is to be marked in a conversation", () => {
    expect(canAnswer([ENTITY, RELATION], single)).toBe(true);
    expect(canAnswer([SINGLE, ENTITY], talk)).toBe(true);
    expect(canAnswer([ENTITY, RELATION], talk)).toBe(false);
  });
});
