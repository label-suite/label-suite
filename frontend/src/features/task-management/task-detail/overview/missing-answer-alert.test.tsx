/**
 * Why a trial round was not published when the test set lacks answers (spec
 * task-publication 「測試集缺答案時在下一步卡片說明」; ui-design N22).
 */
import { act, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import { MissingAnswerAlert } from "./missing-answer-alert";
import "./overview-fixtures.test-helper";

const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

function alert(): HTMLElement {
  return screen.getByTestId("missing-answer-alert");
}

describe("MissingAnswerAlert", () => {
  it("缺答案時告訴負責人是哪幾筆的畫面: the total, what to do, and the first 50 by file", () => {
    render(
      <MissingAnswerAlert
        missing={{
          total: 60,
          files: [
            { ordinal: 1, rows: rows(1001, 30) },
            { ordinal: 2, rows: rows(1, 20) },
          ],
        }}
      />,
    );

    expect(within(alert()).getByRole("alert")).toHaveTextContent(
      "測試集有 60 筆沒有標準答案，不能發布試標。",
    );
    expect(alert()).toHaveTextContent(
      "請在來源檔補上答案，再到「設定」的「基本資料」移除原本的檔案、重新上傳。",
    );
    expect(alert()).toHaveTextContent(
      "以下是前 50 筆。檔案順序和「基本資料」的檔案清單相同，筆數照檔案原本的位置數。",
    );
    const items = within(alert()).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/^第 1 個檔案第 1,001、1,002、/);
    expect(items[1]).toHaveTextContent(/^第 2 個檔案第 1、2、3、/);
  });

  it("puts only the first sentence in the error colour, beside an icon", () => {
    render(
      <MissingAnswerAlert missing={{ total: 1, files: [{ ordinal: 1, rows: rows(1, 1) }] }} />,
    );

    expect(alert().querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(within(alert()).getByRole("alert")).not.toHaveClass("text-foreground");
    expect(within(alert()).getByText(/^請在來源檔補上答案/)).toHaveClass("text-foreground");
    expect(within(alert()).getByRole("list")).toHaveClass("text-foreground");
  });

  it("全部列得完: says that these are all of them", () => {
    render(<MissingAnswerAlert missing={{ total: 3, files: [{ ordinal: 1, rows: [2, 5, 9] }] }} />);

    expect(alert()).toHaveTextContent("以下是這 3 筆。");
    expect(alert()).not.toHaveTextContent("以下是前");
  });

  it("兼任標記員的負責人只看到總數的畫面: no position at all", () => {
    render(<MissingAnswerAlert missing={{ total: 60, files: [] }} />);

    expect(alert()).toHaveTextContent("你也是這個任務的標記員，所以不列出是哪幾筆。");
    expect(within(alert()).queryByRole("list")).toBeNull();
    expect(alert()).not.toHaveTextContent("個檔案");
  });

  it("is written in English too", async () => {
    render(<MissingAnswerAlert missing={{ total: 3, files: [{ ordinal: 1, rows: [2, 5] }] }} />);

    await act(() => i18n.changeLanguage("en"));
    try {
      expect(within(alert()).getByRole("alert")).toHaveTextContent(
        "3 test set records have no ground truth, so the trial round can't be published.",
      );
      expect(within(alert()).getByRole("listitem")).toHaveTextContent("File 1");
      expect(within(alert()).getByRole("listitem")).toHaveTextContent("records 2, 5");
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });
});
