/** The instructions' files on the workspace's real route (spec 04-02 §右欄：說明與檔案). */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { answeringBackend, open } from "./annotation-workspace-page.answers.test-helper";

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
