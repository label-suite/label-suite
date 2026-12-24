/**
 * One row of the left column (spec 04-02 §左欄; annotation-workspace-open
 * ui-design §左欄): its place, its summary, the dialogue's tags, its state in
 * words, and a link that the browser may still open elsewhere.
 */
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { AnnotationWorkspaceItemData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { SampleRow, type SampleRowProps } from "./sample-row";
import { idOf, rowOf } from "./workspace-fixtures.test-helper";

function renderRow(
  row: Partial<AnnotationWorkspaceItemData> = {},
  props: Partial<SampleRowProps> = {},
) {
  const onPick = vi.fn();
  render(
    <MemoryRouter>
      <SampleRow
        row={rowOf(3, 3, row)}
        current={false}
        tabStop={false}
        href="/annotation/annotation-workspace?sample_id=x&tag=a"
        onPick={onPick}
        {...props}
      />
    </MemoryRouter>,
  );
  return { onPick, link: screen.getByRole("link") };
}

describe("[04-02-S09] 列的三態標籤", () => {
  it.each([
    ["submitted", "已送出"],
    ["saved", "已儲存"],
    ["pending", "待標記"],
  ] as const)("%s is 「%s」", (status, words) => {
    renderRow({ status });

    expect(screen.getByTestId("ws-sample-status")).toHaveTextContent(words);
  });
});

describe("SampleRow", () => {
  it("shows its place and its summary, with the whole summary as the hover title", () => {
    const summary = "很長的摘要".repeat(200);
    renderRow({ position: 1024, summary });

    expect(screen.getByTestId("ws-sample-position")).toHaveTextContent("1,024");
    expect(screen.getByTestId("ws-sample-summary")).toHaveTextContent(summary);
    expect(screen.getByTestId("ws-sample-summary")).toHaveAttribute("title", summary);
  });

  it("shows its place where the summary would be when there is none, and never an id", () => {
    const { link } = renderRow({ summary: null });

    expect(screen.getByTestId("ws-sample-summary")).toHaveTextContent(/^3$/);
    expect(screen.getByTestId("ws-sample-summary")).not.toHaveAttribute("title");
    expect(link).not.toHaveTextContent(idOf(3));
  });

  it("shows a summary as text, not as markup", () => {
    const { link } = renderRow({ summary: "<b>粗</b> https://example.com" });

    expect(link).toHaveTextContent("<b>粗</b> https://example.com");
    expect(link.querySelector("b, a")).toBeNull();
  });

  it("對話串的摘要標籤: turns and speakers, only turns, or neither", () => {
    const tags = () => screen.queryAllByTestId("ws-sample-tag").map((tag) => tag.textContent);
    renderRow({ turnCount: 6, speakerCount: 2 });
    expect(tags()).toEqual(["6 則發言", "2 位發言者"]);
  });

  it("shows only the turns when no speaker is known", () => {
    renderRow({ turnCount: 6, speakerCount: null });
    expect(screen.getAllByTestId("ws-sample-tag").map((tag) => tag.textContent)).toEqual([
      "6 則發言",
    ]);
  });

  it("has no tag without a dialogue", () => {
    renderRow();
    expect(screen.queryByTestId("ws-sample-tag")).toBeNull();
  });

  it("speaks English, with one turn as one", async () => {
    await changeInterfaceLanguage("en");
    renderRow({ turnCount: 1, speakerCount: 2, status: "saved" });

    expect(screen.getAllByTestId("ws-sample-tag").map((tag) => tag.textContent)).toEqual([
      "1 turn",
      "2 speakers",
    ]);
    expect(screen.getByTestId("ws-sample-status")).toHaveTextContent("Saved");
  });

  it("is marked as the current one; a submitted one keeps its green number there", () => {
    const { link } = renderRow({ status: "submitted" }, { current: true });

    expect(link).toHaveAttribute("aria-current", "true");
    expect(screen.getByTestId("ws-sample-position")).toHaveClass("bg-cta");
  });

  it("moves on a plain click without following the link, and not when it is the current one", () => {
    const { link, onPick } = renderRow();
    const click = createEvent.click(link);
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(true);
    expect(onPick).toHaveBeenCalledExactlyOnceWith(idOf(3));
  });

  it("does nothing on a click when it is the current one", () => {
    const { link, onPick } = renderRow({}, { current: true });
    fireEvent.click(link);
    expect(onPick).not.toHaveBeenCalled();
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }])(
    "leaves a click with %o to the browser, which opens the item's own address",
    (modifier) => {
      const { link, onPick } = renderRow();
      const click = createEvent.click(link, modifier);
      // jsdom would try to follow it.
      link.addEventListener("click", (event) => {
        expect(event.defaultPrevented).toBe(false);
        event.preventDefault();
      });
      fireEvent(link, click);

      expect(onPick).not.toHaveBeenCalled();
      expect(link).toHaveAttribute("href", "/annotation/annotation-workspace?sample_id=x&tag=a");
    },
  );
});
