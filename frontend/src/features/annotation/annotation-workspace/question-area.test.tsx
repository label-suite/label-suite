/**
 * The place of the question while it is read or could not be
 * (annotation-workspace-open ui-design §中欄：題目). What stands there once it is
 * read is tested on the page.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { QuestionArea } from "./question-area";
import type { AnswerWrites } from "./submission/use-answer-writes";

const writes: AnswerWrites = {
  keyOf: (id) => id,
  isClosed: () => false,
  write: () => Promise.resolve(null),
  tellLost: () => undefined,
  notify: () => undefined,
};
const card = () => screen.getByTestId("ws-question-card");

describe("載入中與失敗", () => {
  it("keeps the card while the question is read, with nothing readable in it", () => {
    render(
      <QuestionArea sample="a" question={{ kind: "loading" }} position={null} writes={writes} />,
    );

    expect(card()).toHaveAttribute("aria-busy", "true");
    expect(card().textContent).toBe("");
    expect(screen.getByTestId("ws-question-skeleton")).toHaveAttribute("aria-hidden", "true");
  });

  it("says in the card that this one could not be read, and reads it again on 「重試」", async () => {
    const retry = vi.fn();
    render(
      <QuestionArea
        sample="a"
        question={{ kind: "failed", retry, retrying: false }}
        position={null}
        writes={writes}
      />,
    );

    expect(within(card()).getByRole("alert")).toHaveTextContent("這一筆載入失敗");
    expect(card()).not.toHaveTextContent("沒有內容");
    await userEvent.click(within(card()).getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
