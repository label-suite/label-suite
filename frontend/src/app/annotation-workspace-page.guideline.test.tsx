/** The instructions' files on the workspace's real route (spec 04-02 §右欄：說明與檔案). */
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hasUnsavedAnswers } from "@/features/annotation";
import { workspaceUrl } from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { currentUrl, openAt } from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  choice,
  chosen,
  open,
  saveButton,
  settled,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

/** The one tab of the workspace. */
const tabId = () => getWorkspaceTabsSnapshot().state.tabs[0]?.id ?? "";

afterEach(() => {
  vi.restoreAllMocks();
});

/** The right column; the phone's drawer has the same rows. */
const column = () => within(screen.getByTestId("ws-guideline-panel"));

describe("說明檔案", () => {
  it("[04-02-S48] 切換語言時文字跟著換、任務名稱不變", async () => {
    const backend = answeringBackend();
    backend.guidelineFiles = [{ index: 0, fileName: "guide.pdf", mediaType: "application/pdf" }];
    await open();
    expect(column().getByRole("button", { name: "guide.pdf 預覽" })).toBeVisible();

    await act(() => changeInterfaceLanguage("en"));

    expect(await column().findByRole("button", { name: "guide.pdf Preview" })).toBeVisible();
    const crumbs = screen.getByTestId("entry-breadcrumb");
    expect(crumbs).toHaveTextContent("CANARY-任務甲 (Dry Run)");
    expect(crumbs).not.toHaveTextContent(/標記作業|試標/);
    expect(backend.count("file")).toBe(0);
  });

  it("tells of a file that cannot be opened at the top, and the question stays in use", async () => {
    const backend = answeringBackend();
    backend.guidelineFiles = [{ index: 0, fileName: "guide.pdf", mediaType: "application/pdf" }];
    backend.trouble.set("file", "notFound");
    await open();

    await userEvent.click(column().getByRole("button", { name: "guide.pdf 預覽" }));

    expect(await screen.findByText("無法開啟「guide.pdf」。標記可以照常進行。")).toBeVisible();
    expect(screen.getByText(/7b8c9d0e/)).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await waitFor(() => {
      expect(screen.getByTestId("entry-breadcrumb")).toHaveTextContent("樣本 2 / 5");
    });
  });
});

describe("進場先讀說明", () => {
  const gate = () => screen.queryByRole("dialog");
  const confirm = () => screen.getByTestId("ws-guideline-gate-confirm");
  const asked = () =>
    waitFor(() => {
      expect(gate()).toBeVisible();
    });
  const start = async () => {
    await userEvent.click(confirm());
    await waitFor(() => {
      expect(gate()).toBeNull();
    });
  };
  const KEYS = [
    { key: "ArrowRight", code: "ArrowRight", altKey: true },
    { key: "ArrowLeft", code: "ArrowLeft", altKey: true },
    { key: "s", code: "KeyS", ctrlKey: true },
    { key: "Enter", code: "Enter", ctrlKey: true },
  ];

  it("keeps the page behind it still: no key, no button and no write, until he confirms", async () => {
    const backend = answeringBackend();
    backend.asksToRead = true;
    await open(2);
    expect(gate()).toBeVisible();
    const here = currentUrl();

    for (const init of KEYS) {
      const event = createEvent.keyDown(document.body, {
        cancelable: true,
        bubbles: true,
        ...init,
      });
      fireEvent(document.body, event);
      expect(event.defaultPrevented).toBe(true);
    }
    await settled();
    expect(screen.queryByRole("button", { name: "儲存草稿" })).toBeNull();
    expect(screen.queryByRole("button", { name: "送出標記" })).toBeNull();
    expect(gate()).toBeVisible();
    expect(currentUrl()).toBe(here);
    expect(writesOf(backend)).toEqual([]);

    await start();

    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(writesOf(backend)).toHaveLength(1);
    });
  });

  it("從閘門返回標記清單: records nothing, and the tab is still there", async () => {
    const backend = answeringBackend();
    backend.asksToRead = true;
    openAt(workspaceUrl(1, "&page=2"));
    await asked();

    await userEvent.click(screen.getByRole("link", { name: "返回標記清單" }));

    await waitFor(() => {
      expect(currentUrl()).toMatch(/^\/annotation\/annotation-list\?.*page=2/);
    });
    expect(gate()).toBeNull();
    expect(backend.count("confirmation")).toBe(0);
    await userEvent.click(await screen.findByRole("tab", { name: "標記 CANARY-任務甲" }));
    await asked();
    expect(confirm()).toHaveFocus();
  });

  it("keeps what he has not saved when a new version has to be read while he works", async () => {
    const backend = answeringBackend();
    await open(1);
    await userEvent.click(choice("negative"));
    expect(chosen()).toEqual(["negative"]);
    // The next reading of the frame says that another version has to be read.
    backend.guidelineId = "version-2";
    backend.asksToRead = true;
    await act(() => changeInterfaceLanguage("en"));
    await asked();
    expect(hasUnsavedAnswers(tabId())).toBe(true);

    // Away through the way out, and back: it asks again, and his answer waits behind it.
    await userEvent.click(screen.getByTestId("ws-guideline-gate-back"));
    await waitFor(() => {
      expect(currentUrl()).toContain("/annotation/annotation-list");
    });
    expect(hasUnsavedAnswers(tabId())).toBe(true);
    await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
    await asked();
    await start();

    expect(chosen()).toEqual(["negative"]);
    expect(hasUnsavedAnswers(tabId())).toBe(true);
    expect(writesOf(backend)).toEqual([]);
  });

  it("讀說明的時間不算作答: the time begins with the confirmation", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const backend = answeringBackend();
    backend.asksToRead = true;
    await open(1);
    const opened = performance.now();
    await act(() => new Promise((resolve) => setTimeout(resolve, 2500)));
    const confirmed = performance.now();
    await start();
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(writesOf(backend)).toHaveLength(1);
    });

    const sent = writesOf(backend)[0]?.sent;
    expect(sent?.leadTimeMs).toBeGreaterThan(0);
    expect(sent?.leadTimeMs).toBeLessThanOrEqual(performance.now() - confirmed);
    const reading = Date.parse(backend.now);
    expect(Date.parse(sent?.startedAt ?? "") - reading).toBeGreaterThanOrEqual(
      Math.floor(confirmed - opened),
    );
  });
});
