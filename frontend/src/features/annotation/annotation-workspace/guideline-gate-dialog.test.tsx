/**
 * The instructions he reads before he starts (spec 04-02 §指引閘門;
 * annotation-workspace-instructions spec annotation-guideline-gate). When it is
 * asked for is the platform's decision; the stand-in only says yes or no.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { frameKey } from "./annotation-workspace-cache";
import {
  MARKDOWN,
  PDF,
  PICTURE,
  backendWith,
  openWorkspace,
  press,
} from "./guidelines.test-helper";
import { TASK_ID, type WorkspaceBackend } from "./workspace-fixtures.test-helper";

const SECOND: GuidelineFileData = { ...MARKDOWN, index: 4, fileName: "c.md" };
const TITLE = "請先閱讀任務說明";
const NOT_RECORDED = "沒有記下你的確認，請再按一次。";
const RENEWED = "任務說明已經更新，請重新閱讀。";

const gate = () => screen.getByRole("dialog", { name: TITLE });
const isGone = () => screen.queryByRole("dialog") === null;
const confirm = () => screen.getByTestId("ws-guideline-gate-confirm");
const box = () => screen.getByTestId("ws-guideline-gate-body");
const fileNames = () =>
  within(box())
    .queryAllByTestId("ws-guideline-gate-file-name")
    .map((name) => name.textContent);
const mayConfirm = () => confirm().getAttribute("aria-disabled") !== "true";

/** A task that asks him to read these first. */
function asking(...files: GuidelineFileData[]): WorkspaceBackend {
  const backend = backendWith(...files);
  backend.asksToRead = true;
  return backend;
}

async function readable(): Promise<void> {
  await waitFor(() => {
    expect(mayConfirm()).toBe(true);
  });
}

describe("彈窗的內容就是右欄的那一份", () => {
  it("[04-02-S68] 彈窗與右欄同源: the same reading of the same version", async () => {
    const backend = asking(MARKDOWN);
    const view = await openWorkspace();
    await readable();

    expect(within(box()).getByTestId("ws-guideline-gate-text").textContent).toBe(
      backend.guidelineText,
    );
    expect(box()).toHaveTextContent("CANARY-檔案 2");
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
    await view.quiet();
    await press("b.md");

    expect(await screen.findByRole("region", { name: "b.md" })).toHaveTextContent("CANARY-檔案 2");
    expect(backend.count("file")).toBe(1);
  });

  it("[04-02-S69] 沒有 Markdown 時退回檔名: the names, which are only words", async () => {
    const backend = asking(PDF);
    backend.guidelineText = " \n ";
    await openWorkspace();

    expect(within(box()).getByRole("listitem")).toHaveTextContent(/^guide\.pdf$/);
    expect(within(box()).queryByRole("button")).toBeNull();
    expect(mayConfirm()).toBe(true);
    expect(backend.count("file")).toBe(0);
  });

  it("[04-02-S314] 多份 Markdown 依序接起來: the text, then each whole under its name, and no list", async () => {
    const backend = asking(MARKDOWN, SECOND, PDF);
    await openWorkspace();
    await readable();

    const words = box().textContent;
    const places = [backend.guidelineText, "b.md", "CANARY-檔案 2", "c.md", "CANARY-檔案 4"].map(
      (part) => words.indexOf(part),
    );
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBe(0);
    expect(fileNames()).toEqual(["b.md", "c.md"]);
    expect(within(box()).queryByRole("list")).toBeNull();
    expect(words).not.toContain("guide.pdf");
  });

  it("[04-02-S382] 只有說明內容時彈窗放說明內容", async () => {
    const backend = asking(PDF);
    await openWorkspace();

    expect(box().textContent).toBe(backend.guidelineText);
    expect(mayConfirm()).toBe(true);
  });

  it("reads one file after the other, and cannot be confirmed before the last", async () => {
    const backend = asking(MARKDOWN, SECOND);
    const release = backend.hold(({ part, id }) => part === "file" && id === "2");
    await openWorkspace();
    await waitFor(() => {
      expect(backend.count("file", "2")).toBe(1);
    });
    expect(backend.count("file", "4")).toBe(0);
    expect(mayConfirm()).toBe(false);
    expect(confirm()).toHaveFocus();
    await userEvent.click(confirm());
    expect(backend.count("confirmation")).toBe(0);

    release();

    await readable();
    expect(backend.count("file", "4")).toBe(1);
  });
});

describe("只有兩個按鈕能離開", () => {
  it("starts on the confirmation, and neither Esc nor a press beside it closes it", async () => {
    asking();
    await openWorkspace();
    expect(confirm()).toHaveFocus();
    expect(within(gate()).getAllByRole("button")).toEqual([confirm()]);
    expect(within(gate()).getAllByRole("link")).toHaveLength(1);

    await userEvent.keyboard("{Escape}");
    const mask = document.querySelector("[data-slot=dialog-overlay]");
    if (mask === null) throw new Error("no mask");
    fireEvent.pointerDown(mask);
    // The browser moves the focus at the mouse press, unless it is kept from it.
    expect(fireEvent.mouseDown(mask)).toBe(false);
    fireEvent.click(mask);

    expect(gate()).toBeVisible();
    expect(confirm()).toHaveFocus();
  });

  it("keeps the Tab key inside, and the page behind it out of reach", async () => {
    asking(PICTURE);
    await openWorkspace();
    expect(screen.queryByRole("button", { name: "下一筆" })).toBeNull();

    for (let press = 0; press < 6; press += 1) {
      await userEvent.tab();
      expect(gate()).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("does not come where nothing is asked, and tells the page when he may start", async () => {
    const backend = backendWith(MARKDOWN);
    const without = await openWorkspace();
    await without.quiet();
    expect(isGone()).toBe(true);
    without.unmount();

    backend.asksToRead = true;
    const { onStarted, quiet } = await openWorkspace();
    await readable();
    expect(onStarted).not.toHaveBeenCalled();
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
    await quiet();

    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(backend.count("confirmation", "version-1")).toBe(1);
  });

  it("does not tell the page to start when it goes with the task", async () => {
    const backend = asking(MARKDOWN);
    backend.trouble.set("file", "notFound");
    const release = backend.hold(({ part }) => part === "file");
    const { onStarted } = await openWorkspace();
    await waitFor(() => {
      expect(backend.count("file")).toBe(1);
    });
    backend.access = "notFound";
    release();

    await waitFor(() => {
      expect(screen.getByTestId("screen")).toHaveTextContent("notFound");
    });
    expect(isGone()).toBe(true);
    expect(onStarted).not.toHaveBeenCalled();
  });
});

describe("讀不到的時候", () => {
  it.each([
    ["zh-TW", "「c.md」載入失敗，讀完才能開始標記。", "重試"],
    ["en", "Couldn't load “c.md”. You need to read it before you start annotating.", "Retry"],
  ] as const)("[04-02-S394] 暫時讀不到時不能確認 (%s)", async (language, sentence, retry) => {
    await changeInterfaceLanguage(language);
    const backend = asking(MARKDOWN, SECOND);
    backend.answerFile = (index) => (index === 4 ? HttpResponse.error() : undefined);
    await openWorkspace();
    expect(await within(box()).findByText(sentence)).toBeVisible();
    expect(box()).toHaveTextContent("CANARY-檔案 2");
    expect(mayConfirm()).toBe(false);
    expect(screen.getByTestId("ws-guideline-gate-back")).not.toHaveAttribute("aria-disabled");
    expect(box()).not.toHaveTextContent("7b8c9d0e");

    // Still away: the sentence and the button stay, with the focus.
    const button = within(box()).getByRole("button", { name: retry });
    await userEvent.click(button);
    await waitFor(() => {
      expect(backend.count("file", "4")).toBe(2);
    });
    expect(within(box()).getByText(sentence)).toBeVisible();
    expect(button).toHaveFocus();

    backend.answerFile = null;
    await userEvent.click(button);
    await waitFor(() => {
      expect(box()).toHaveTextContent("CANARY-檔案 4");
    });
    await readable();
    expect(within(box()).queryByText(sentence)).toBeNull();
    expect(within(box()).getByRole("heading", { name: "c.md" })).toHaveFocus();
    expect(backend.count("file", "2")).toBe(1);
  });

  it("說明檔案的三句錯誤附上追蹤碼: a file's own line, and not in the sentence", async () => {
    const backend = asking(MARKDOWN);
    backend.trouble.set("file", "broken");
    await openWorkspace();

    const alert = await within(box()).findByRole("alert");
    expect(within(alert).getByText(/^「b\.md」載入失敗/)).not.toHaveTextContent("7b8c9d0e");
    expect(alert).toHaveTextContent("追蹤碼：7b8c9d0e");
    expect(within(alert).getByRole("button", { name: "複製追蹤碼" })).toBeVisible();
  });

  it("兩份之中一份已經不在: only its place says so, and he may confirm", async () => {
    const backend = asking(MARKDOWN, SECOND);
    backend.answerFile = (index) => (index === 2 ? "gone" : undefined);
    const { quiet } = await openWorkspace();
    await readable();
    await quiet();

    expect(within(box()).getByText("無法開啟「b.md」。標記可以照常進行。")).toBeVisible();
    expect(within(box()).queryByRole("button", { name: "重試" })).toBeNull();
    expect(box()).toHaveTextContent("CANARY-檔案 4");
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
  });
});

describe("記下確認", () => {
  it.each([
    ["zh-TW", NOT_RECORDED],
    ["en", "Your confirmation wasn't saved. Please try again."],
  ] as const)("[04-02-S395] 確認沒有記下就留在彈窗 (1), %s", async (language, sentence) => {
    await changeInterfaceLanguage(language);
    const backend = asking();
    backend.trouble.set("confirmation", "offline");
    await openWorkspace();
    await userEvent.click(confirm());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(sentence);
    expect(within(alert).queryByRole("button")).toBeNull();
    expect(confirm()).toHaveFocus();

    backend.trouble.clear();
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
  });

  it.each([
    ["zh-TW", RENEWED],
    ["en", "The task guideline has been updated. Please read it again."],
  ] as const)(
    "[04-02-S395] 確認沒有記下就留在彈窗 (2), %s: the new version, from its beginning",
    async (language, sentence) => {
      await changeInterfaceLanguage(language);
      const backend = asking(MARKDOWN);
      await openWorkspace();
      await readable();
      box().scrollTop = 120;
      backend.guidelineId = "version-2";
      backend.guidelineText = "CANARY-新的指引";
      backend.guidelineFiles = [SECOND];
      await userEvent.click(confirm());

      expect(await screen.findByRole("status")).toHaveTextContent(sentence);
      expect(box().scrollTop).toBe(0);
      await waitFor(() => {
        expect(box()).toHaveTextContent("CANARY-檔案 4");
      });
      expect(box()).toHaveTextContent("CANARY-新的指引");
      expect(fileNames()).toEqual(["c.md"]);
      expect(confirm()).toHaveFocus();
      expect(backend.confirmed.size).toBe(0);

      await readable();
      await userEvent.click(confirm());
      await waitFor(() => {
        expect(isGone()).toBe(true);
      });
      expect([...backend.confirmed]).toEqual(["version-2"]);
    },
  );

  it("says that the version changed also when the page learns of it before he presses", async () => {
    const backend = asking(MARKDOWN);
    const { client, quiet } = await openWorkspace();
    await readable();
    backend.guidelineId = "version-2";

    await act(() => client.refetchQueries({ queryKey: ["annotationWorkspace"] }));
    await quiet();

    expect(screen.getByRole("status")).toHaveTextContent(RENEWED);
  });

  it("伺服器沒有記下時有追蹤碼, also when the version is still the same", async () => {
    const backend = asking();
    await openWorkspace();
    for (const trouble of ["broken", "notFound"] as const) {
      backend.trouble.set("confirmation", trouble);
      await userEvent.click(confirm());

      const alert = await screen.findByRole("alert");
      expect(within(alert).getByText(NOT_RECORDED)).toBeVisible();
      expect(alert).toHaveTextContent("追蹤碼：7b8c9d0e");
      expect(within(alert).getByRole("button", { name: "複製追蹤碼" })).toBeVisible();
    }
  });

  it("sends one confirmation however often he presses", async () => {
    const backend = asking();
    const release = backend.hold(({ part }) => part === "confirmation");
    await openWorkspace();
    await userEvent.click(confirm());
    expect(confirm()).toHaveAttribute("aria-busy", "true");
    await userEvent.click(confirm());
    await userEvent.keyboard("{Enter}");
    release();
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });

    expect(backend.count("confirmation")).toBe(1);
  });

  it("confirmed in another browser tab meanwhile, the press here is the same success", async () => {
    const backend = asking();
    await openWorkspace();
    backend.confirmed.add("version-1");

    await userEvent.click(confirm());

    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the closed cell when the confirmation answers that it is closed", async () => {
    const backend = asking();
    backend.trouble.set("confirmation", "denied");
    await openWorkspace();
    await userEvent.click(confirm());

    await waitFor(() => {
      expect(screen.getByTestId("screen")).toHaveTextContent("denied");
    });
    expect(isGone()).toBe(true);
  });
});

describe("較早的讀取晚回來", () => {
  it("does not bring the window back, and the page still gets its answer", async () => {
    const backend = asking();
    const { client, quiet } = await openWorkspace();
    await quiet();
    const release = backend.hold(({ part }) => part === "frame");
    void client.refetchQueries({ queryKey: ["annotationWorkspace"] });
    await waitFor(() => {
      expect(client.isFetching()).toBeGreaterThan(0);
    });
    const frames = backend.count("frame");

    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
    await waitFor(() => {
      expect(backend.count("frame")).toBe(frames + 1);
    });
    release();
    await quiet();

    expect(isGone()).toBe(true);
  });

  it("does not come back with another language he had read before", async () => {
    const backend = asking();
    const { client, quiet } = await openWorkspace();
    await act(() => changeInterfaceLanguage("en"));
    await quiet();
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });

    const release = backend.hold(({ part }) => part === "frame");
    await act(() => changeInterfaceLanguage("zh-TW"));
    expect(isGone()).toBe(true);
    release();
    await quiet();

    expect(isGone()).toBe(true);
    const scope = { taskId: TASK_ID, role: "annotator", runType: "dry_run" } as const;
    for (const language of ["zh-TW", "en"])
      expect(client.getQueryData(frameKey(scope, language))).toMatchObject({
        frame: { guidelineConfirmationRequired: false },
      });
  });

  it("closes an open file when the instructions have to be read again", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:made-up");
    const { client, quiet } = await openWorkspace();
    await press("b.md");
    await screen.findByRole("region", { name: "b.md" });

    backend.asksToRead = true;
    await act(() => client.refetchQueries({ queryKey: ["annotationWorkspace"] }));
    await quiet();

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(isGone()).toBe(true);
    });
  });
});
