/**
 * The phone segments below 768px (role-settings design D13, D14; ui-design
 * §元件樹 MobileRoleMatrix, §互動與表單「767 以下切層級／角色」「視窗寬度跨過 768」,
 * §版面與控制項對照「手機分段」). Structure only: that the main flow needs no
 * sideways scrolling is checked in a real browser by e2e 10.1 (06-02-S66).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";
import {
  ROLE_MATRIX_URL,
  invalidCell,
  roleMatrixError,
  roleMatrixHandler,
} from "@/test/role-matrix-fixtures";
import { CURRENT_SESSION_URL, SAMPLE_ADMIN, sessionBody } from "@/test/session-fixtures";

import { renderRoleSettings } from "./render-role-settings.test-helper";

/** The layer buttons and the role buttons. */
function pickers() {
  return {
    layers: screen.getByRole("group", { name: "角色類型" }),
    roles: screen.getByRole("group", { name: "角色" }),
  };
}

/** The pressed button's name in `group`. */
function pressed(group: HTMLElement): string | null {
  return (
    within(group)
      .getAllByRole("button")
      .find((button) => button.getAttribute("aria-pressed") === "true")?.textContent ?? null
  );
}

/** The module cards' titles, top to bottom. */
function cardTitles(): string[] {
  return screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
}

/** The switch named `description`. */
function toggle(description: string): HTMLElement {
  return screen.getByRole("switch", { name: description });
}

/** The switch `description` is off, disabled, in a locked row, with a 固定關閉 lock. */
function expectLocked(description: string): void {
  const item = toggle(description);
  expect(item).toBeDisabled();
  expect(item).not.toBeChecked();
  const row = item.closest("[data-row]");
  if (!(row instanceof HTMLElement)) throw new Error(`no row for ${description}`);
  expect(row).toHaveAttribute("data-locked");
  expect(within(row).getByRole("img", { name: "固定關閉，不能修改" })).toBeInTheDocument();
}

/** The switch names of the locked rows on screen, top to bottom. */
function lockedRows(): (string | null)[] {
  return Array.from(
    document.querySelectorAll("[data-row][data-locked]"),
    (row) => row.querySelector("[role=switch]")?.getAttribute("aria-label") ?? null,
  );
}

beforeEach(() => {
  server.use(
    roleMatrixHandler(),
    http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))),
  );
});

describe("the phone segments", () => {
  // 06-02-S66's structure half; its no-sideways-scrolling half is e2e 10.1.
  it("draws no table: a layer choice, a role choice and per section a card of switches", async () => {
    const user = userEvent.setup();
    renderRoleSettings({ layout: "segments" });

    await screen.findByRole("group", { name: "角色" });
    expect(screen.queryByRole("table")).toBeNull();
    const { layers, roles } = pickers();
    expect(
      within(layers)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["系統角色", "任務角色"]);
    expect(pressed(layers)).toBe("系統角色");
    expect(
      within(roles)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["平台成員", "系統管理員"]);
    expect(pressed(roles)).toBe("平台成員");
    expect(cardTitles()).toEqual([
      "帳號（Account）",
      "儀表板（Dashboard）",
      "任務管理（Task Management）",
      "系統管理（Admin）",
    ]);
    const taskCard = screen
      .getByRole("heading", { name: "任務管理（Task Management）" })
      .closest("section");
    if (taskCard === null) throw new Error("no card");
    expect(
      within(taskCard)
        .getAllByRole("switch")
        .map((item) => item.getAttribute("aria-label")),
    ).toEqual(["檢視任務列表", "建立新任務"]);
    for (const item of screen.getAllByRole("switch")) expect(item).toBeDisabled();
    expect(screen.getAllByRole("img", { name: /固定(開啟|關閉)，不能修改/ })).toHaveLength(6);
    expect(toggle("檢視儀表板").closest("[data-locked]")).not.toBeNull();

    await user.click(within(layers).getByRole("button", { name: "任務角色" }));
    expect(pressed(pickers().roles)).toBe("專案負責人");
    await user.click(screen.getByRole("button", { name: "審核員" }));
    expect(toggle("檢視任務詳情").closest("[data-row]")).toHaveTextContent("（唯讀）");
    expect(cardTitles()).toEqual([
      "任務管理（Task Management）",
      "標記（Annotation）",
      "資料集（Dataset）",
    ]);

    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(toggle("以 reviewer 模式執行審核"));
    expect(toggle("以 reviewer 模式執行審核")).not.toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("有未儲存的變更");
  });

  it("goes back to the layer's first role when the layer changes, and keeps focus on a role button", async () => {
    const user = userEvent.setup();
    renderRoleSettings({ layout: "segments" });
    await screen.findByRole("group", { name: "角色" });

    const admin = screen.getByRole("button", { name: "系統管理員" });
    await user.click(admin);
    expect(admin).toHaveFocus();
    expect(admin).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "任務角色" }));
    await user.click(screen.getByRole("button", { name: "系統角色" }));

    expect(pressed(pickers().roles)).toBe("平台成員");
  });

  it("keeps a change after switching to another role and back", async () => {
    const user = userEvent.setup();
    renderRoleSettings({ layout: "segments" });
    await screen.findByRole("group", { name: "角色" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(toggle("建立新任務"));
    expect(toggle("建立新任務")).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "系統管理員" }));
    expect(toggle("建立新任務")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "平台成員" }));

    expect(toggle("建立新任務")).not.toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("有未儲存的變更");
  });

  it("跨過 768 寬度保留修改: a change made in the table is on in the segments, banner still there", async () => {
    const user = userEvent.setup();
    const view = renderRoleSettings({ layout: "table" });
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(
      screen.getByRole("checkbox", { name: "專案負責人 × 以 reviewer 模式執行審核" }),
    );

    act(() => {
      view.setLayout("segments");
    });
    await user.click(screen.getByRole("button", { name: "任務角色" }));
    expect(pressed(pickers().roles)).toBe("專案負責人");

    expect(screen.queryByRole("table")).toBeNull();
    expect(toggle("以 reviewer 模式執行審核")).toBeChecked();
    expect(toggle("以 reviewer 模式執行審核")).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent("有未儲存的變更");
  });

  it("[06-02-S78][06-02-S85] locks the task cells outside the ceiling under each task role: 12 rows for the reviewer, the three dataset rows among them, only 以 annotator 模式執行標記 for the leader", async () => {
    const user = userEvent.setup();
    renderRoleSettings({ layout: "segments" });
    await screen.findByRole("group", { name: "角色" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "任務角色" }));

    await user.click(screen.getByRole("button", { name: "標記員" }));
    expectLocked("檢視任務詳情");

    await user.click(screen.getByRole("button", { name: "審核員" }));
    expectLocked("刪除 draft 任務");
    expectLocked("最終例外池四種處置");
    expectLocked("檢視資料集統計");
    expectLocked("檢視資料品質頁");
    expectLocked("看資料匯入與版本");
    expect(lockedRows()).toEqual([
      "編輯任務設定",
      "管理任務成員與任務角色，含審核名冊",
      "發布、退回 draft、結案、重試 IAA、停用資料隔離",
      "刪除 draft 任務",
      "以 annotator 模式執行標記",
      "最終例外池四種處置",
      "arbiter_ids 為空時由專案負責人裁定爭議",
      "檢視資料集統計",
      "檢視資料品質頁",
      "下載/匯出資料結果",
      "看資料匯入與版本",
      "匯入資料並建立版本",
    ]);
    expect(toggle("以 reviewer 模式執行審核")).toBeEnabled();
    expect(toggle("檢視任務詳情")).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "專案負責人" }));
    expect(lockedRows()).toEqual(["以 annotator 模式執行標記"]);
    expect(screen.queryByText("有未儲存的變更")).toBeNull();
  });

  it("outlines an invalid cell only under its own role", async () => {
    const user = userEvent.setup();
    server.use(
      http.put(ROLE_MATRIX_URL, () =>
        roleMatrixError("ADMIN_ROLE_MATRIX_INVALID", {
          errors: [invalidCell("annotator", "task.detail.view", "missing")],
        }),
      ),
    );
    renderRoleSettings({ layout: "segments" });
    await screen.findByRole("group", { name: "角色" });
    await user.click(screen.getByRole("button", { name: "編輯" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await screen.findByText("無法儲存：「標記員 × 檢視任務詳情」的設定不合法，你的修改仍保留。");

    await user.click(screen.getByRole("button", { name: "任務角色" }));
    await user.click(screen.getByRole("button", { name: "審核員" }));
    expect(screen.queryByText("這一格的設定不合法")).toBeNull();
    await user.click(screen.getByRole("button", { name: "標記員" }));

    const row = toggle("檢視任務詳情");
    expect(row).toHaveAttribute("aria-invalid", "true");
    expect(row).toHaveAccessibleDescription("這一格的設定不合法");
    expect(row.closest("[data-row]")).toHaveAttribute("data-invalid", "true");
  });

  it("draws no layer or role choice when the matrix cannot be read or cannot be shown", async () => {
    server.use(http.get(ROLE_MATRIX_URL, () => roleMatrixError("INTERNAL_ERROR")));
    const first = renderRoleSettings({ layout: "segments" });
    await screen.findByText("無法載入角色權限設定");
    expect(screen.queryByRole("group", { name: "角色類型" })).toBeNull();
    expect(screen.queryByRole("group", { name: "角色" })).toBeNull();
    first.unmount();

    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    renderRoleSettings({ layout: "segments" });
    await waitFor(() => {
      expect(
        screen.getByText("已儲存的權限設定有問題，整份無法顯示", {
          selector: "[data-slot=alert] *",
        }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole("group", { name: "角色類型" })).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
