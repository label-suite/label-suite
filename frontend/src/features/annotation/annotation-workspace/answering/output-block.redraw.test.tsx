/**
 * Which blocks are drawn again when an answer changes. A slider tells every
 * step of its way, and the block next to it may hold tens of thousands of
 * relations (annotation-submission task 10.1; 04-02-S86).
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { renderCard } from "./answer-harness.test-helper";
import { ENTITY, FREE_TEXT, RELATION, SINGLE } from "./answering-fixtures.test-helper";

const drawn = vi.hoisted(() => ({ unified: 0, choice: 0 }));

vi.mock("@/components/answer-controls/entity-relation-control", () => ({
  EntityRelationControl: () => {
    drawn.unified += 1;
    return null;
  },
}));
vi.mock("@/components/answer-controls/single-choice-control", () => ({
  SingleChoiceControl: () => {
    drawn.choice += 1;
    return null;
  },
}));

beforeEach(() => {
  drawn.unified = 0;
  drawn.choice = 0;
});

it("draws only the block that was changed", async () => {
  const { answer } = renderCard([ENTITY, RELATION, SINGLE, FREE_TEXT]);
  const before = { ...drawn };
  await userEvent.type(screen.getByRole("textbox"), "三個字");

  expect(answer(FREE_TEXT.key).value).toEqual({ kind: "text", text: "三個字" });
  expect(before).toEqual({ unified: 1, choice: 1 });
  expect(drawn).toEqual(before);
});
