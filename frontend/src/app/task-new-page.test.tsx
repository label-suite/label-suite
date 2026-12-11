/**
 * The New Task page through the real router, guards and shell (spec
 * task-creation 「進入新增任務時先確認權限再顯示精靈」; spec frontend-routing
 * 「新增任務的瀏覽器標題」; spec 03-01 §新增任務).
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import {
  LIST_PATH,
  NEW_PATH,
  currentUrl,
  openAt,
  stepOne,
  tabNames,
} from "./task-new-page.test-helper";

describe("TaskNewPage", () => {
  it("[03-02-S01] 四個步驟依序顯示: step one, with 任務管理 as the sidebar's place", async () => {
    openAt(NEW_PATH);

    await stepOne();
    expect(screen.getByRole("heading", { level: 1, name: "新增任務" })).toBeInTheDocument();
    const steps = within(screen.getByRole("list", { name: "建立步驟" }))
      .getAllByRole("listitem")
      .filter((item) => item.getAttribute("aria-hidden") !== "true");
    expect(steps.map((step) => step.textContent.replace(/^\d/, ""))).toEqual([
      "基本資料",
      "標記設定檔",
      "啟動設定",
      "標記說明",
    ]);
    expect(screen.getByRole("link", { name: "任務管理" })).toHaveAttribute("aria-current", "page");
    expect(currentUrl()).toBe(NEW_PATH);
    expect(tabNames()).toEqual(["新增任務"]);
  });

  it("新增任務的瀏覽器標題", async () => {
    openAt(NEW_PATH);

    await stepOne();

    expect(document.title).toBe("Label Suite — 新增任務");
  });

  it("新增任務 on the task list opens New Task in a new tab", async () => {
    const user = userEvent.setup();
    openAt(LIST_PATH);

    await user.click(await screen.findByRole("link", { name: "新增任務" }));

    await stepOne();
    expect(currentUrl()).toBe(NEW_PATH);
    await waitFor(() => {
      expect(tabNames()).toEqual(["任務列表", "新增任務"]);
    });
  });
});
