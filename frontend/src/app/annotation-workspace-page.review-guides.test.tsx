/**
 * The two groups of instructions a reviewer reads (annotation-review-unit 7.4;
 * spec 04-02 §右欄 第 11、12 條). MSW only drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  reviewBackend,
  reviewUrl,
  type ReviewBackend,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import { pruneUnsavedReviews } from "@/features/annotation/annotation-workspace/review/unsaved-reviews";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { openAt } from "./annotation-list-page.test-helper";

const file = (fileName: string, mediaType: "application/pdf" | "text/markdown", index = 0) => ({
  index,
  fileName,
  mediaType,
});

let backend: ReviewBackend;

beforeEach(() => {
  backend = reviewBackend(1);
  backend.guidelineGroups = [
    { group: "annotator", text: "CANARY-甲\n第二行", files: [file("a.pdf", "application/pdf")] },
    { group: "reviewer", text: "CANARY-乙", files: [file("b.pdf", "application/pdf")] },
  ];
  server.use(...backend.handlers);
});
afterEach(() => {
  pruneUnsavedReviews([]);
});

async function open(): Promise<void> {
  openAt(reviewUrl(1));
  await screen.findByTestId("ws-review-card");
}
const panel = () => screen.getByTestId("ws-guideline-panel");
/** Each group with its title, its text and its files. */
const groups = (place: HTMLElement) =>
  within(place)
    .queryAllByTestId("ws-guideline-group")
    .map((group) => [
      within(group).getAllByRole("heading")[0]?.textContent,
      within(group).queryByTestId("ws-instructions-text")?.textContent,
      ...within(group)
        .queryAllByTestId("ws-guideline-file-name")
        .map(({ textContent }) => textContent),
    ]);

describe("兩組說明", () => {
  it("[04-02-S381] 審核員兩組說明都看得到: in the column and in the phone's drawer", async () => {
    await open();
    const expected = [
      ["提供給標記員", "CANARY-甲\n第二行", "a.pdf"],
      ["提供給審核員", "CANARY-乙", "b.pdf"],
    ];

    expect(groups(panel())).toEqual(expected);
    expect(groups(screen.getByTestId("ws-guideline-drawer"))).toEqual(expected);
    expect(within(panel()).getAllByText("CANARY-任務甲")).toHaveLength(1);
    expect(panel()).not.toHaveTextContent("任務說明");
    expect(within(panel()).getByRole("region", { name: "提供給標記員" })).toBeVisible();
  });

  it("審核員不必確認說明: there is no window before the unit", async () => {
    await open();

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("speaks English, too", async () => {
    await open();
    await act(() => changeInterfaceLanguage("en"));

    expect(await within(panel()).findByRole("region", { name: "For reviewers" })).toBeVisible();
  });

  it.each([
    ["the first", 0, ["提供給審核員"]],
    ["the second", 1, ["提供給標記員"]],
  ] as const)("沒有內容的那一區不出現: %s is empty", async (_what, index, left) => {
    backend.guidelineGroups = backend.guidelineGroups.map((group, at) =>
      at === index ? { ...group, text: "", files: [] } : group,
    );
    await open();

    expect(groups(panel()).map(([title]) => title)).toEqual(left);
  });

  it("without either there is only the task's name", async () => {
    backend.guidelineGroups = backend.guidelineGroups.map((group) => ({
      ...group,
      text: "",
      files: [],
    }));
    await open();

    expect(groups(panel())).toEqual([]);
    expect(panel()).toHaveTextContent("CANARY-任務甲");
    expect(panel()).not.toHaveTextContent(/提供給|操作指引/);
  });
});

describe("兩組的檔案各讀自己的端點", () => {
  const preview = (name: string) =>
    userEvent.click(within(panel()).getByRole("button", { name: `${name} 預覽` }));

  it("two files at the same place of the two groups are not taken for each other", async () => {
    backend.guidelineGroups = [
      { group: "annotator", text: "", files: [file("a.md", "text/markdown")] },
      { group: "reviewer", text: "", files: [file("b.md", "text/markdown")] },
    ];
    await open();
    await preview("a.md");
    expect(await screen.findByText("CANARY-檔案 annotator a.md")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await preview("b.md");
    expect(await screen.findByText("CANARY-檔案 reviewer b.md")).toBeVisible();

    const asked = backend.asked.filter(({ part }) => part === "file");
    expect(asked.map(({ id }) => id)).toEqual(["annotator/0", "reviewer/0"]);
    expect(asked[0]?.url).toMatch(
      /\/acting-roles\/reviewer\/review-guideline-files\/annotator\/0\?runType=dry_run&guidelineId=version-1$/,
    );
  });

  it("a PDF is shown from the reviewer's own address", async () => {
    await open();
    await preview("b.pdf");
    const dialog = await screen.findByRole("dialog", { name: "b.pdf" });
    await waitFor(() => {
      expect(dialog.querySelector("iframe, object, embed, a[href]")).not.toBeNull();
    });

    expect(dialog.innerHTML).toContain("/review-guideline-files/reviewer/0?");
    expect(dialog.innerHTML).not.toContain("/annotation-guideline-files/");
  });

  it("one that is gone is one sentence, and the unit stays", async () => {
    await open();
    backend.trouble.set("file", "notFound");
    await preview("a.pdf");

    expect(await screen.findByText(/無法開啟「a.pdf」/)).toBeVisible();
    expect(screen.getByTestId("ws-review-card")).toBeVisible();
  });
});
