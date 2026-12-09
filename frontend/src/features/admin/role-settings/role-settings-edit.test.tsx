/**
 * View and edit modes, the unsaved banner and cancelling (role-settings
 * ui-design §互動與表單; spec 06-02 §閱覽模式與編輯模式, §未儲存變更的提示,
 * §取消要先確認; clarification Q1, Q2, Q16, Q17).
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw-server";
import { roleMatrixHandler } from "@/test/role-matrix-fixtures";
import { CURRENT_SESSION_URL, SAMPLE_ADMIN, sessionBody } from "@/test/session-fixtures";

import { renderRoleSettings } from "./render-role-settings.test-helper";

const ACTIONS = ["編輯", "操作紀錄", "取消", "儲存"];

/** The matrix section's actions, left to right. */
function actions(): string[] {
  return screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent)
    .filter((name) => ACTIONS.includes(name));
}

/** The checkbox of `role × description`. */
function checkbox(role: string, description: string): HTMLElement {
  return screen.getByRole("checkbox", { name: `${role} × ${description}` });
}

/** Renders the page, waits for the matrix and presses 編輯. */
async function editing() {
  const user = userEvent.setup();
  const view = renderRoleSettings();
  await screen.findByRole("table", { name: "角色權限矩陣" });
  await user.click(screen.getByRole("button", { name: "編輯" }));
  return { user, view };
}

beforeEach(() => {
  server.use(
    roleMatrixHandler(),
    http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("edit mode", () => {
  it("[06-02-S05] lets the non-fixed cells be ticked only after 編輯", async () => {
    const user = userEvent.setup();
    renderRoleSettings();
    await screen.findByRole("table", { name: "角色權限矩陣" });
    const box = checkbox("平台成員", "檢視任務列表");
    expect(box).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "編輯" }));

    expect(box).toBeEnabled();
    await user.click(box);
    expect(box).not.toBeChecked();
  });

  it("keeps the fixed cells disabled with their lock in edit mode", async () => {
    await editing();

    for (const [role, description] of [
      ["平台成員", "進入使用者管理頁"],
      ["系統管理員", "編輯並儲存角色權限矩陣"],
      ["平台成員", "檢視儀表板"],
      ["系統管理員", "檢視儀表板"],
    ] as const) {
      expect(checkbox(role, description)).toBeDisabled();
    }
    expect(
      screen.getAllByRole("checkbox").filter((box) => !box.hasAttribute("disabled")),
    ).toHaveLength(50);
  });

  it("[06-02-S40] lets the four pending task keys' cells be ticked with no pending mark", async () => {
    const { user } = await editing();

    for (const description of [
      "發布、退回 draft、結案、重試 IAA、停用資料隔離",
      "刪除 draft 任務",
      "最終例外池四種處置",
      "arbiter_ids 為空時由專案負責人裁定爭議",
    ]) {
      const box = checkbox("審核員", description);
      expect(box).toBeEnabled();
      await user.click(box);
      expect(box).toBeChecked();
    }
  });

  it("[06-02-S20] orders the actions 編輯, 操作紀錄 in view mode and 操作紀錄, 取消, 儲存 in edit mode", async () => {
    const user = userEvent.setup();
    renderRoleSettings();
    await screen.findByRole("table", { name: "角色權限矩陣" });
    expect(actions()).toEqual(["編輯", "操作紀錄"]);
    const history = screen.getByRole("button", { name: "操作紀錄" });
    expect(history).toHaveTextContent("");
    expect(history).toHaveAttribute("title", "操作紀錄");

    await user.click(screen.getByRole("button", { name: "編輯" }));

    expect(actions()).toEqual(["操作紀錄", "取消", "儲存"]);
    expect(screen.getByRole("button", { name: "操作紀錄" })).toHaveTextContent("");
  });
});

describe("the unsaved banner (06-02 §未儲存變更的提示)", () => {
  it("[06-02-S18] appears as an alert with no button once a cell differs", async () => {
    const { user } = await editing();
    expect(screen.queryByText("有未儲存的變更")).toBeNull();

    await user.click(checkbox("審核員", "下載/匯出資料結果"));

    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent("有未儲存的變更");
    expect(within(banner).queryByRole("button")).toBeNull();
  });

  it("改了一格又改回原值不算變更: the banner goes, and 取消 asks nothing", async () => {
    const { user } = await editing();
    const box = checkbox("審核員", "下載/匯出資料結果");
    await user.click(box);
    expect(screen.getByRole("alert")).toHaveTextContent("有未儲存的變更");

    await user.click(box);

    expect(screen.queryByText("有未儲存的變更")).toBeNull();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeInTheDocument();
  });
});

describe("cancelling (06-02 §取消要先確認)", () => {
  it("[06-02-S15] goes straight back to view mode when nothing changed", async () => {
    const { user } = await editing();

    await user.click(screen.getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(actions()).toEqual(["編輯", "操作紀錄"]);
    expect(checkbox("平台成員", "檢視任務列表")).toBeDisabled();
  });

  it("[06-02-S16] asks first when a cell changed", async () => {
    const { user } = await editing();
    await user.click(checkbox("審核員", "下載/匯出資料結果"));

    await user.click(screen.getByRole("button", { name: "取消" }));

    const dialog = screen.getByRole("alertdialog", { name: "有未儲存的變更" });
    expect(dialog).toHaveAccessibleDescription("確定要放棄目前的修改？取消後所有變更將遺失。");
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["繼續編輯", "放棄變更"]);
  });

  it("[06-02-S16] lines the dialog's two buttons up on the right, as the prototype's modal actions", async () => {
    const { user } = await editing();
    await user.click(checkbox("審核員", "下載/匯出資料結果"));

    await user.click(screen.getByRole("button", { name: "取消" }));

    const dialog = screen.getByRole("alertdialog", { name: "有未儲存的變更" });
    const footer = within(dialog).getByRole("button", { name: "放棄變更" }).parentElement;
    expect(footer).toHaveAttribute("data-slot", "dialog-footer");
    expect(footer?.className).toContain("sm:justify-end");
    expect(footer?.className).not.toContain("sm:justify-center");
  });

  it("[06-02-S17] keeps the change and the banner on 繼續編輯, focus back on 取消", async () => {
    const { user } = await editing();
    const box = checkbox("審核員", "下載/匯出資料結果");
    await user.click(box);
    await user.click(screen.getByRole("button", { name: "取消" }));

    await user.click(screen.getByRole("button", { name: "繼續編輯" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(box).toBeChecked();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    expect(actions()).toEqual(["操作紀錄", "取消", "儲存"]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "取消" })).toHaveFocus();
    });
  });

  it("[06-02-S13] discards on Enter like 放棄變更: back to the saved values in view mode, same address", async () => {
    const { user, view } = await editing();
    const box = checkbox("審核員", "下載/匯出資料結果");
    await user.click(box);
    await user.click(screen.getByRole("button", { name: "取消" }));
    await screen.findByRole("alertdialog");

    await user.keyboard("{Enter}");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
    expect(screen.queryByText("有未儲存的變更")).toBeNull();
    expect(actions()).toEqual(["編輯", "操作紀錄"]);
    expect(view.location()).toBe("/admin/role-settings");
  });

  it("確認對話框按 Esc 保留變更: closes and keeps the change in edit mode", async () => {
    const { user } = await editing();
    const box = checkbox("審核員", "下載/匯出資料結果");
    await user.click(box);
    await user.click(screen.getByRole("button", { name: "取消" }));
    await screen.findByRole("alertdialog");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(box).toBeChecked();
    expect(actions()).toEqual(["操作紀錄", "取消", "儲存"]);
  });

  it("does not close when the mask is clicked", async () => {
    const { user } = await editing();
    await user.click(checkbox("審核員", "下載/匯出資料結果"));
    await user.click(screen.getByRole("button", { name: "取消" }));
    const dialog = await screen.findByRole("alertdialog");

    const overlay = document.querySelector("[data-slot=dialog-overlay]");
    if (overlay === null) throw new Error("no overlay");
    await user.click(overlay);

    expect(dialog).toBeInTheDocument();
  });
});

describe("leaving with unsaved changes (clarification Q1)", () => {
  it("編輯到一半離開不攔: no leave hook, and coming back is view mode with the saved values", async () => {
    const listen = vi.spyOn(window, "addEventListener");
    const { user, view } = await editing();
    await user.click(checkbox("審核員", "下載/匯出資料結果"));

    expect(window.onbeforeunload).toBeNull();
    expect(listen.mock.calls.some(([type]) => type === "beforeunload")).toBe(false);
    view.unmount();

    renderRoleSettings();
    await screen.findByRole("table", { name: "角色權限矩陣" });
    expect(checkbox("審核員", "下載/匯出資料結果")).not.toBeChecked();
    expect(checkbox("審核員", "下載/匯出資料結果")).toBeDisabled();
    expect(screen.getByRole("button", { name: "編輯" })).toBeInTheDocument();
  });
});
