/**
 * Reading the role matrix (role-settings ui-design §畫面狀態, §版面與控制項對照;
 * spec 06-02 §檢視角色權限矩陣, §讀回的矩陣不合法時, §邊界情況「矩陣載入失敗」).
 * Structure only: jsdom has no layout, so the no-scrollbar, badge-icon and
 * column-width checks live in e2e 10.1 (design D14).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getGetRoleMatrixQueryKey } from "@/api/generated/label-suite";
import { changeInterfaceLanguage, i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import {
  ROLE_MATRIX_MESSAGES,
  ROLE_MATRIX_URL,
  defaultMatrix,
  roleMatrixBody,
  roleMatrixError,
  roleMatrixHandler,
} from "@/test/role-matrix-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SESSION_REFRESH_URL,
  SPEC_MEMBER,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { PERMISSION_LABEL_IDS } from "./matrix-labels";
import { renderRoleSettings } from "./render-role-settings.test-helper";

const STORED_INVALID = ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_STORED_INVALID["zh-TW"];

/** The matrix table, once it is drawn. */
async function matrixTable(): Promise<HTMLElement> {
  return screen.findByRole("table", { name: "角色權限矩陣" });
}

/** The row whose 功能權限 cell reads `description`. */
function rowOf(table: HTMLElement, description: string): HTMLElement {
  const header = within(table).getByRole("rowheader", { name: description });
  const row = header.closest("tr");
  if (row === null) throw new Error(`no row for ${description}`);
  return row;
}

/** The checkbox of `role × description`. */
function checkbox(role: string, description: string): HTMLInputElement {
  const box = screen.getByRole("checkbox", { name: `${role} × ${description}` });
  if (!(box instanceof HTMLInputElement)) throw new Error("not an input");
  return box;
}

/** Answers the session recheck with `user`. */
function sessionIs(user: typeof SAMPLE_ADMIN): void {
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(user))));
}

beforeEach(() => {
  sessionIs(SAMPLE_ADMIN);
});

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

describe("the loaded matrix", () => {
  it("draws every box for the theme: an unchosen one is not a bright square in the dark", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();

    for (const box of within(await matrixTable()).getAllByRole("checkbox"))
      expect(box).toHaveClass("dark:scheme-dark");
  });

  it("[06-02-S03] splits the role columns into 系統角色 and 任務角色", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();

    const table = await matrixTable();
    const [groups, roles] = within(table).getAllByRole("row");
    if (groups === undefined || roles === undefined) throw new Error("missing header rows");
    expect(
      within(groups)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["功能權限", "系統角色", "任務角色"]);
    expect(within(groups).getByRole("columnheader", { name: "系統角色" })).toHaveAttribute(
      "colspan",
      "2",
    );
    expect(within(groups).getByRole("columnheader", { name: "任務角色" })).toHaveAttribute(
      "colspan",
      "3",
    );
    expect(
      within(roles)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["平台成員", "系統管理員", "專案負責人", "審核員", "標記員"]);
  });

  it("[06-02-S31] draws 24 rows in six sections, in the order the backend sends", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();

    const table = await matrixTable();
    expect(within(table).getAllByRole("rowheader")).toHaveLength(24);
    expect(
      Array.from(table.querySelectorAll("[data-section-row]"), (row) => row.textContent),
    ).toEqual([
      "帳號（Account）",
      "儀表板（Dashboard）",
      "任務管理（Task Management）",
      "標記（Annotation）",
      "資料集（Dataset）",
      "系統管理（Admin）",
    ]);
  });

  it("[06-02-S30] draws 62 checkboxes, one per applicable cell", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();

    await matrixTable();
    expect(screen.getAllByRole("checkbox")).toHaveLength(62);
  });

  it("[06-02-S29] draws 28 需任務角色 badges and 30 dashes, none of them a checkbox", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();

    const table = await matrixTable();
    const badges = within(table).getAllByText("需任務角色");
    expect(badges).toHaveLength(28);
    const dashes = within(table).getAllByText("—");
    expect(dashes).toHaveLength(30);
    for (const cell of [...badges, ...dashes]) {
      expect(cell.closest("td")?.querySelector("input")).toBeNull();
    }
    const exportRow = rowOf(table, "下載/匯出資料結果");
    expect(within(exportRow).getAllByText("需任務角色")).toHaveLength(2);
    const profileRow = rowOf(table, "檢視個人設定頁");
    expect(within(profileRow).getAllByText("—")).toHaveLength(3);
  });

  it("[06-02-S32] shows the platform keys' initial values", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    await matrixTable();

    for (const description of [
      "檢視個人設定頁",
      "編輯個人資料與密碼",
      "檢視儀表板",
      "檢視任務列表",
      "建立新任務",
    ]) {
      expect(checkbox("平台成員", description)).toBeChecked();
      expect(checkbox("系統管理員", description)).toBeChecked();
    }
    for (const description of [
      "進入使用者管理頁",
      "新增/編輯/停用使用者、指派 system role",
      "進入角色權限設定頁",
      "編輯並儲存角色權限矩陣",
      "檢視全平台統計",
    ]) {
      expect(checkbox("平台成員", description)).not.toBeChecked();
      expect(checkbox("系統管理員", description)).toBeChecked();
    }
  });

  it("[06-02-S33] shows the task keys' initial values cell by cell", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    await matrixTable();

    const expected: [string, boolean, boolean, boolean][] = [
      ["檢視任務詳情", true, true, false],
      ["編輯任務設定", true, false, false],
      ["管理任務成員與任務角色，含審核名冊", true, false, false],
      ["發布、退回 draft、結案、重試 IAA、停用資料隔離", true, false, false],
      ["刪除 draft 任務", true, false, false],
      ["以 annotator 模式執行標記", false, false, true],
      ["以 reviewer 模式執行審核", false, true, false],
      ["最終例外池四種處置", true, false, false],
      ["沒有仲裁者可以裁定時，由專案負責人裁定爭議", true, false, false],
      ["檢視資料集統計", true, false, false],
      ["檢視資料品質頁", true, false, false],
      ["下載/匯出資料結果", true, false, false],
      ["看資料匯入與版本", true, false, false],
      ["匯入資料並建立版本", true, false, false],
    ];
    const actual = expected.map(([description]) => [
      description,
      checkbox("專案負責人", description).checked,
      checkbox("審核員", description).checked,
      checkbox("標記員", description).checked,
    ]);
    expect(actual).toEqual(expected);
  });

  it("[06-02-S41] seeds the four pending task keys as leader on, reviewer and annotator off", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    await matrixTable();

    for (const description of [
      "發布、退回 draft、結案、重試 IAA、停用資料隔離",
      "刪除 draft 任務",
      "最終例外池四種處置",
      "沒有仲裁者可以裁定時，由專案負責人裁定爭議",
    ]) {
      expect(checkbox("專案負責人", description)).toBeChecked();
      expect(checkbox("審核員", description)).not.toBeChecked();
      expect(checkbox("標記員", description)).not.toBeChecked();
    }
  });

  it("[06-02-S40] draws the five pending keys' cells with no pending mark", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    const table = await matrixTable();

    for (const description of [
      "發布、退回 draft、結案、重試 IAA、停用資料隔離",
      "刪除 draft 任務",
      "最終例外池四種處置",
      "沒有仲裁者可以裁定時，由專案負責人裁定爭議",
      "檢視全平台統計",
    ]) {
      const row = rowOf(table, description);
      expect(within(row).getAllByRole("checkbox").length).toBeGreaterThanOrEqual(2);
      expect(row.textContent).not.toMatch(/待啟用|pending/i);
    }
    for (const description of [
      "發布、退回 draft、結案、重試 IAA、停用資料隔離",
      "刪除 draft 任務",
      "最終例外池四種處置",
      "沒有仲裁者可以裁定時，由專案負責人裁定爭議",
    ]) {
      expect(
        within(rowOf(table, description)).getAllByRole("img", { name: "固定關閉，不能修改" }),
      ).toHaveLength(2);
    }
  });

  it.each([
    ["zh-TW", "沒有仲裁者可以裁定時，由專案負責人裁定爭議"],
    ["en", "Adjudicate disputes as project leader when no arbiter can"],
  ] as const)("[06-02-S86] 裁定爭議的說明涵蓋所有情況 (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    server.use(roleMatrixHandler());
    renderRoleSettings();

    expect(await screen.findAllByText(words)).not.toHaveLength(0);
    expect(document.body).not.toHaveTextContent("arbiter_ids");
  });

  it("[06-02-S38] marks only the reviewer's 檢視任務詳情 cell （唯讀）, still an on/off checkbox", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    const table = await matrixTable();

    const notes = within(table).getAllByText("（唯讀）");
    expect(notes).toHaveLength(1);
    const cell = notes[0]?.closest("td");
    expect(cell?.querySelector("input[type=checkbox]")).toBe(checkbox("審核員", "檢視任務詳情"));
    expect(checkbox("審核員", "檢視任務詳情")).toBeChecked();
  });

  it("[06-02-S05] starts in view mode: every checkbox is disabled and 編輯 can be pressed", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    await matrixTable();

    expect(checkbox("平台成員", "檢視任務列表")).toBeDisabled();
    for (const box of screen.getAllByRole("checkbox")) expect(box).toBeDisabled();
    expect(screen.getByRole("button", { name: "編輯" })).toBeEnabled();
  });

  it("[06-02-S23] shows the matrix ready to edit for a system admin, with the section text", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();

    expect(await matrixTable()).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "角色權限矩陣" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "設定各角色對平台功能的存取權限。「需任務角色」徽章表示需透過任務角色授權，不由系統角色直接控制。鎖頭圖示表示這一格固定開啟或固定關閉，不能修改。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "編輯" })).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("draws the table, not the phone segments, from 768px: five role column headers and the badge text in the DOM", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings({ layout: "table" });

    const table = await matrixTable();
    expect(within(table).getAllByRole("columnheader")).toHaveLength(8);
    expect(within(table).getAllByText("需任務角色")[0]).toBeVisible();
    expect(screen.queryByRole("group", { name: "角色類型" })).toBeNull();
  });

  it("names the table and its scroll region by the visible 角色權限矩陣 heading (aria-labelledby)", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings({ layout: "table" });

    const table = await matrixTable();
    const heading = screen.getByRole("heading", { name: "角色權限矩陣" });
    expect(table).toHaveAttribute("aria-labelledby", heading.id);
    expect(table).not.toHaveAttribute("aria-label");
    expect(screen.getByRole("region", { name: "角色權限矩陣" })).toHaveAttribute(
      "aria-labelledby",
      heading.id,
    );
  });
});

describe("fixed cells (06-02 §固定格不能改)", () => {
  it("[06-02-S26] locks the platform member's admin cells, named 固定關閉，不能修改 and Always off in English", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    const table = await matrixTable();

    const row = rowOf(table, "進入使用者管理頁");
    const [memberLock] = within(row).getAllByRole("img", { name: "固定關閉，不能修改" });
    expect(memberLock).toHaveAttribute("title", "固定關閉，不能修改");
    expect(checkbox("平台成員", "進入使用者管理頁")).toBeDisabled();
    expect(
      screen.getByText(/鎖頭圖示表示這一格固定開啟或固定關閉，不能修改。/),
    ).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });
    const englishRow = rowOf(table, "Access user management page");
    expect(
      within(englishRow).getByRole("img", { name: "Always off, can't be changed" }),
    ).toHaveAttribute("title", "Always off, can't be changed");
  });

  it("[06-02-S27] locks the system admin's admin cells, named 固定開啟，不能修改 and Always on in English", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    const table = await matrixTable();

    const row = rowOf(table, "編輯並儲存角色權限矩陣");
    expect(within(row).getByRole("img", { name: "固定開啟，不能修改" })).toHaveAttribute(
      "title",
      "固定開啟，不能修改",
    );
    expect(checkbox("系統管理員", "編輯並儲存角色權限矩陣")).toBeDisabled();
    // 12 platform cells and 26 task cells (06-02-S85 adds the reviewer's three dataset cells).
    expect(table.querySelectorAll("[data-fixed-lock]")).toHaveLength(38);

    await act(async () => {
      await i18n.changeLanguage("en");
    });
    expect(
      within(rowOf(table, "Edit and save role permission matrix")).getByRole("img", {
        name: "Always on, can't be changed",
      }),
    ).toHaveAttribute("title", "Always on, can't be changed");
  });

  it("[06-02-S28] locks both 檢視儀表板 cells as always on", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    const table = await matrixTable();

    const row = rowOf(table, "檢視儀表板");
    expect(within(row).getAllByRole("img", { name: "固定開啟，不能修改" })).toHaveLength(2);
    expect(checkbox("平台成員", "檢視儀表板")).toBeDisabled();
    expect(checkbox("系統管理員", "檢視儀表板")).toBeDisabled();

    await act(async () => {
      await i18n.changeLanguage("en");
    });
    expect(
      within(rowOf(table, "View dashboard")).getAllByRole("img", {
        name: "Always on, can't be changed",
      }),
    ).toHaveLength(2);
  });
});

describe("the interface language (06-02 §權限鍵 第 10 條)", () => {
  it("[06-02-S04] switches every description to English at once, never shows a raw key, and names the admin System Admin", async () => {
    server.use(roleMatrixHandler());
    renderRoleSettings();
    const table = await matrixTable();

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    expect(
      within(table).getByRole("rowheader", { name: "View data imports and versions" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("rowheader", { name: "Import data and create versions" }),
    ).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "System Admin" })).toBeInTheDocument();
    const text = document.body.textContent;
    for (const key of Object.keys(PERMISSION_LABEL_IDS)) expect(text).not.toContain(key);
    expect(text).not.toContain("Super Admin");
    expect(text).not.toMatch(/[一-鿿]/u);
  });
});

describe("loading", () => {
  it("draws the skeleton while the matrix is read: aria-busy, 載入中, 編輯 disabled", async () => {
    server.use(
      http.get(ROLE_MATRIX_URL, async () => {
        await delay("infinite");
        return HttpResponse.json(roleMatrixBody());
      }),
    );
    renderRoleSettings();

    const busy = await screen.findByRole("status");
    expect(busy).toHaveTextContent("載入中");
    expect(busy.closest("[aria-busy=true]")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "角色權限矩陣" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "編輯" })).toBeDisabled();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the matrix cannot be read (06-02 §邊界情況「矩陣載入失敗」)", () => {
  it("shows the load-error banner with the trace id on the first failure, and no notice", async () => {
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("INTERNAL_ERROR", { traceId: "aaaa1111" })),
    );
    const view = renderRoleSettings();

    const banner = await screen.findByRole("alert");
    expect(within(banner).getByText("無法載入角色權限設定")).toBeInTheDocument();
    expect(
      within(banner).getByText(
        "這次沒有讀到設定，可能是網路或伺服器暫時有問題。已儲存的設定沒有受影響。",
      ),
    ).toBeInTheDocument();
    expect(banner).toHaveTextContent("aaaa1111");
    expect(within(banner).getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/設定各角色對平台功能的存取權限/)).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeDisabled();
    expect(view.notices).toEqual([]);
  });

  it("[06-02-S65] shows 重試 loading while it reads again, then the same banner with the new trace id and no notice", async () => {
    const user = userEvent.setup();
    let calls = 0;
    let release: () => void = () => undefined;
    server.use(
      http.get(ROLE_MATRIX_URL, async () => {
        calls += 1;
        if (calls === 1) return roleMatrixError("INTERNAL_ERROR", { traceId: "first111" });
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return roleMatrixError("INTERNAL_ERROR", { traceId: "second22" });
      }),
    );
    const view = renderRoleSettings();

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("first111");
    await user.click(within(banner).getByRole("button", { name: "重試" }));

    const retry = await screen.findByRole("button", { name: "重試" });
    await waitFor(() => {
      expect(retry).toHaveAttribute("aria-busy", "true");
    });
    expect(retry).toHaveAttribute("aria-disabled", "true");
    release();

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("second22");
    });
    const after = screen.getByRole("alert");
    expect(within(after).getByText("無法載入角色權限設定")).toBeInTheDocument();
    expect(within(after).getByRole("button", { name: "重試" })).not.toHaveAttribute("aria-busy");
    expect(after).not.toHaveTextContent("first111");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(view.notices).toEqual([]);
  });

  it("draws the matrix once a retry succeeds", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(ROLE_MATRIX_URL, () => {
        calls += 1;
        return calls === 1
          ? roleMatrixError("INTERNAL_ERROR")
          : HttpResponse.json(roleMatrixBody());
      }),
    );
    renderRoleSettings();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    expect(await matrixTable()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the saved matrix is invalid (06-02 §讀回的矩陣不合法時)", () => {
  it("[06-02-S06] shows the stored-invalid banner and the same sentence as a notice, draws no cell, and differs from the load-error title", async () => {
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    const view = renderRoleSettings();

    const banner = await screen.findByRole("alert", { name: undefined });
    await waitFor(() => {
      expect(within(banner).getByText(STORED_INVALID)).toBeInTheDocument();
    });
    expect(
      within(banner).getByText(
        "存檔裡有認不得的權限鍵，或固定格被改過。已儲存的內容保持原樣，沒有被覆蓋；處理好之前不能編輯。",
      ),
    ).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(within(banner).queryByText("無法載入角色權限設定")).toBeNull();
    expect(view.notices).toEqual([{ variant: "error", message: STORED_INVALID }]);
    expect(
      await screen.findByText(STORED_INVALID, { selector: "[data-slot=toast] *" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("[06-02-S07] shows the same error state again after a reload, never a default matrix", async () => {
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    const first = renderRoleSettings();
    await screen.findByText(STORED_INVALID, { selector: "[data-slot=alert] *" });
    first.unmount();

    renderRoleSettings();

    expect(
      await screen.findByText(STORED_INVALID, { selector: "[data-slot=alert] *" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("[06-02-S08] makes 編輯 a natively disabled button", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    renderRoleSettings();
    await screen.findByText(STORED_INVALID, { selector: "[data-slot=alert] *" });

    const edit = screen.getByRole("button", { name: "編輯" });
    expect(edit).toBeDisabled();
    await user.click(edit);
    expect(screen.queryByRole("button", { name: "儲存" })).toBeNull();
  });

  it("notifies the same sentence again when 重試 is still refused, keeping the banner", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    const view = renderRoleSettings();
    await screen.findByText(STORED_INVALID, { selector: "[data-slot=alert] *" });

    await user.click(screen.getByRole("button", { name: "重試" }));

    await waitFor(() => {
      expect(view.notices).toHaveLength(2);
    });
    expect(view.notices[1]).toEqual({ variant: "error", message: STORED_INVALID });
    expect(
      screen.getByText(STORED_INVALID, { selector: "[data-slot=alert] *" }),
    ).toBeInTheDocument();
  });

  it("keeps the stored-invalid banner and no matrix when 重試 fails on a cached matrix, and reads normally once a retry succeeds", async () => {
    const user = userEvent.setup();
    server.use(roleMatrixHandler());
    const view = renderRoleSettings();
    await matrixTable();

    // A later read of the cached matrix is refused as stored-invalid.
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: getGetRoleMatrixQueryKey() });
    });
    await screen.findByText(STORED_INVALID, { selector: "[data-slot=alert] *" });
    expect(screen.queryByRole("checkbox")).toBeNull();

    // 重試 fails (5xx): the banner stays, the matrix does not come back.
    server.use(http.get(ROLE_MATRIX_URL, () => roleMatrixError("INTERNAL_ERROR")));
    await user.click(screen.getByRole("button", { name: "重試" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重試" })).toBeEnabled();
    });
    expect(
      screen.getByText(STORED_INVALID, { selector: "[data-slot=alert] *" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeDisabled();

    // A successful read of a valid matrix goes back to the normal view.
    server.use(roleMatrixHandler());
    await user.click(screen.getByRole("button", { name: "重試" }));
    await matrixTable();
    expect(screen.queryByText(STORED_INVALID, { selector: "[data-slot=alert] *" })).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeEnabled();
  });

  it("[06-02-S10] refuses the whole matrix for either broken fixed cell: (1) 409 shows the stored-invalid banner, (2) 403 shows the denied screen", async () => {
    // (1) The admin's 進入使用者管理頁 cell was switched off: the backend answers 409.
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    const first = renderRoleSettings();
    expect(
      await screen.findByText(STORED_INVALID, { selector: "[data-slot=alert] *" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    first.unmount();

    // (2) The admin's 進入角色權限設定頁 cell was switched off: the backend answers 403.
    server.use(http.get(ROLE_MATRIX_URL, () => roleMatrixError("PERMISSION_DENIED")));
    const user = userEvent.setup();
    const second = renderRoleSettings();

    const title = await screen.findByRole("heading", { level: 2, name: "無法開啟角色權限設定" });
    expect(second.location()).toBe("/admin/role-settings");
    expect(
      screen.getByText("目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。"),
    ).toBeInTheDocument();
    expect(screen.queryByText(STORED_INVALID)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(second.notices).toEqual([]);
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    await user.click(screen.getByRole("link", { name: "回儀表板" }));
    expect(second.location()).toBe("/dashboard/dashboard");
  });

  it("[06-02-S80] refuses the whole matrix when a cell outside the ceiling was stored on: banner title and text word for word, 重試, no cell, 編輯 disabled", async () => {
    // The annotator's 檢視任務詳情 cell was written on in the database; the
    // backend refuses the whole stored matrix with 409.
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID")),
    );
    renderRoleSettings();

    const banner = await screen.findByRole("alert");
    await waitFor(() => {
      expect(within(banner).getByText("已儲存的權限設定有問題，整份無法顯示")).toBeInTheDocument();
    });
    expect(
      within(banner).getByText(
        "存檔裡有認不得的權限鍵，或固定格被改過。已儲存的內容保持原樣，沒有被覆蓋；處理好之前不能編輯。",
      ),
    ).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeDisabled();
  });
});

describe("refused for lack of access (clarification Q22, design D16)", () => {
  it("系統管理員被拒絕時顯示無權限畫面: English title, description and way back, no notice and no Retry", async () => {
    await i18n.changeLanguage("en");
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("PERMISSION_DENIED", { language: "en" })),
    );
    const user = userEvent.setup();
    const view = renderRoleSettings();

    expect(
      await screen.findByRole("heading", { level: 2, name: "Can't open role settings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.",
      ),
    ).toBeInTheDocument();
    expect(view.location()).toBe("/admin/role-settings");
    expect(screen.queryByRole("button", { name: /重試|Retry/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Role Permission Matrix" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(view.notices).toEqual([]);
    expect(screen.getByRole("heading", { level: 1, name: "Role Settings" })).toBeInTheDocument();
    expect(screen.getByRole("tablist")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Back to Dashboard" }));
    expect(view.location()).toBe("/dashboard/dashboard");
  });

  it("版本資料不存在時讀取也被拒絕: the 403 of a missing version row shows the denied screen and no cell", async () => {
    server.use(http.get(ROLE_MATRIX_URL, () => roleMatrixError("PERMISSION_DENIED")));
    renderRoleSettings();

    expect(
      await screen.findByRole("heading", { level: 2, name: "無法開啟角色權限設定" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("draws no denied screen when the recheck says the person is no longer an admin (the guard moves the page)", async () => {
    sessionIs(SPEC_MEMBER);
    let rechecked = false;
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("PERMISSION_DENIED")),
      http.get(CURRENT_SESSION_URL, () => {
        rechecked = true;
        return HttpResponse.json(sessionBody(SPEC_MEMBER));
      }),
    );
    const view = renderRoleSettings();

    await waitFor(() => {
      expect(rechecked).toBe(true);
    });
    await act(async () => {
      await delay(50);
    });
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(view.notices).toEqual([]);
  });

  it("a 401 while the sign-in is good is a failed read with 重試: nothing is rechecked, no denied screen", async () => {
    const user = userEvent.setup();
    let rechecks = 0;
    server.use(
      http.get(ROLE_MATRIX_URL, () => roleMatrixError("AUTH_REQUIRED")),
      http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SAMPLE_ADMIN)),
      http.get(CURRENT_SESSION_URL, () => {
        rechecks += 1;
        return HttpResponse.json(sessionBody(SAMPLE_ADMIN));
      }),
    );
    const view = renderRoleSettings();

    const banner = await screen.findByRole("alert");
    expect(rechecks).toBe(0);
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
    expect(view.notices).toEqual([]);

    server.use(roleMatrixHandler());
    await user.click(within(banner).getByRole("button", { name: "重試" }));
    expect(await matrixTable()).toBeInTheDocument();
  });
});

describe("defaultMatrix (the fixture)", () => {
  it("has 62 cells and 24 keys", () => {
    const matrix = defaultMatrix();
    expect(matrix.cells).toHaveLength(62);
    expect(matrix.keys).toHaveLength(24);
  });

  it("[06-02-S85] has exactly 26 fixed task cells (18 on enabled keys, 8 on pending keys), all off, and leaves the leader's review cell editable", () => {
    const matrix = defaultMatrix();
    const enabled = new Map(matrix.keys.map((key) => [key.key, key.enabled]));
    const taskRoles = new Set(["project_leader", "reviewer", "annotator"]);
    const fixedTask = matrix.cells.filter((cell) => taskRoles.has(cell.roleKey) && cell.fixed);
    expect(fixedTask).toHaveLength(26);
    expect(fixedTask.filter((cell) => enabled.get(cell.permissionKey) === true)).toHaveLength(18);
    expect(fixedTask.filter((cell) => enabled.get(cell.permissionKey) === false)).toHaveLength(8);
    expect(fixedTask.every((cell) => !cell.allowed)).toBe(true);
    expect(
      matrix.cells.find(
        (cell) => cell.roleKey === "project_leader" && cell.permissionKey === "annotation.review",
      ),
    ).toEqual({
      roleKey: "project_leader",
      permissionKey: "annotation.review",
      allowed: false,
      fixed: false,
    });
  });
});
