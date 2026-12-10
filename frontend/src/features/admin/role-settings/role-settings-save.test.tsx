/**
 * Saving the matrix (role-settings design D11; ui-design §資料來源「儲存」,
 * §互動與表單 儲存結果各列; spec 06-02 §儲存用樂觀鎖, §儲存成功與失敗的回饋;
 * clarification Q19-Q22). The conflict and stored-invalid sentences come from
 * the MSW answer's `message` only, the contract's own words.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getGetRoleMatrixQueryKey } from "@/api/generated/label-suite";
import type { RoleMatrixUpdateRequest } from "@/api/generated/label-suite.schemas";
import en from "@/lib/i18n/locales/en/admin.json";
import zhTW from "@/lib/i18n/locales/zh-TW/admin.json";
import { server } from "@/test/msw-server";
import {
  ROLE_MATRIX_MESSAGES,
  ROLE_MATRIX_URL,
  defaultMatrix,
  invalidCell,
  roleMatrixBody,
  roleMatrixError,
  roleMatrixSavedBody,
} from "@/test/role-matrix-fixtures";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SPEC_MEMBER,
  sessionBody,
} from "@/test/session-fixtures";

import { renderRoleSettings } from "./render-role-settings.test-helper";

const CONFLICT = ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_CONFLICT["zh-TW"];
const STORED_INVALID = ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_STORED_INVALID["zh-TW"];
const SAVE_FAILED = "無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。";
/** The one task cell that starts off and is not fixed (06-02 §固定格不能改 第 7 條). */
const LEADER_REVIEW = "以 reviewer 模式執行審核";
/** A task cell inside the ceiling that starts on. */
const ANNOTATOR_MARK = "以 annotator 模式執行標記";
const LEADER_REVIEW_ON = {
  roleKey: "project_leader",
  permissionKey: "annotation.review",
  allowed: true,
} as const;

/** The checkbox of `role × description`. */
function checkbox(role: string, description: string): HTMLElement {
  return screen.getByRole("checkbox", { name: `${role} × ${description}` });
}

/** The bodies the page sent with updateRoleMatrix. */
let sent: RoleMatrixUpdateRequest[] = [];
let matrixReads = 0;
/** What getRoleMatrix answers: the saved matrix on the mocked backend. */
let stored = defaultMatrix(3);

/** Answers updateRoleMatrix with `answer`, recording each body. */
function saveAnswers(answer: () => Response | Promise<Response>): void {
  server.use(
    http.put(ROLE_MATRIX_URL, async ({ request }) => {
      sent.push((await request.json()) as RoleMatrixUpdateRequest);
      return answer();
    }),
  );
}

/** Answers the session recheck with `user`. */
function sessionIs(user: typeof SAMPLE_ADMIN): void {
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(user))));
}

/** Renders the page, enters edit mode and ticks the leader's 以 reviewer 模式執行審核. */
async function editedLeaderReview(): Promise<{
  user: UserEvent;
  view: ReturnType<typeof renderRoleSettings>;
}> {
  const user = userEvent.setup();
  const view = renderRoleSettings();
  await screen.findByRole("table", { name: "角色權限矩陣" });
  await user.click(screen.getByRole("button", { name: "編輯" }));
  await user.click(checkbox("專案負責人", LEADER_REVIEW));
  return { user, view };
}

/** The toast whose title is `message`. */
async function toastWith(message: string): Promise<HTMLElement> {
  const title = await screen.findByText(message, { selector: "[data-slot=toast] *" });
  const toast = title.closest("[data-slot=toast]");
  if (!(toast instanceof HTMLElement)) throw new Error("no toast");
  return toast;
}

beforeEach(() => {
  sent = [];
  matrixReads = 0;
  stored = defaultMatrix(3);
  sessionIs(SAMPLE_ADMIN);
  server.use(
    http.get(ROLE_MATRIX_URL, () => {
      matrixReads += 1;
      return HttpResponse.json(roleMatrixBody(stored));
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a save that changed something", () => {
  it("[06-02-S12] shows 角色權限設定已儲存, hides the banner, returns to view mode with the new value and reads again", async () => {
    saveAnswers(() => {
      stored = defaultMatrix(4, [LEADER_REVIEW_ON]);
      return HttpResponse.json(roleMatrixSavedBody(true, stored));
    });
    const { user, view } = await editedLeaderReview();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    const readsBefore = matrixReads;

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await toastWith("角色權限設定已儲存")).toBeInTheDocument();
    expect(view.notices).toEqual([{ variant: "success", message: "角色權限設定已儲存" }]);
    expect(screen.queryByText("有未儲存的變更")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeInTheDocument();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeDisabled();
    await waitFor(() => {
      expect(matrixReads).toBeGreaterThan(readsBefore);
    });
  });

  it("[06-02-S55] lets the success notice go by itself after 3 seconds", async () => {
    saveAnswers(() =>
      HttpResponse.json(roleMatrixSavedBody(true, defaultMatrix(4, [LEADER_REVIEW_ON]))),
    );
    const { user } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));
    const toast = await toastWith("角色權限設定已儲存");
    expect(toast).toHaveAttribute("data-variant", "success");

    await act(async () => {
      await delay(2500);
    });
    expect(toast).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.queryByText("角色權限設定已儲存")).toBeNull();
      },
      { timeout: 2000 },
    );
  }, 10_000);

  it("locks 儲存, 取消 and every checkbox while the save is on the way", async () => {
    let release: () => void = () => undefined;
    saveAnswers(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return HttpResponse.json(roleMatrixSavedBody(true, defaultMatrix(4, [LEADER_REVIEW_ON])));
    });
    const { user } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    const save = screen.getByRole("button", { name: "儲存" });
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
    for (const box of screen.getAllByRole("checkbox")) expect(box).toBeDisabled();
    await user.click(save);
    expect(sent).toHaveLength(1);
    expect(screen.getByRole("button", { name: "操作紀錄" })).toBeEnabled();
    release();
    await toastWith("角色權限設定已儲存");
  });
});

describe("a save with nothing changed", () => {
  it("[06-02-S47] still sends the version read and all 62 cells", async () => {
    const user = userEvent.setup();
    saveAnswers(() => HttpResponse.json(roleMatrixSavedBody(false, defaultMatrix(3))));
    renderRoleSettings();
    await screen.findByRole("table", { name: "角色權限矩陣" });
    await user.click(screen.getByRole("button", { name: "編輯" }));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const [body] = sent;
    expect(body?.version).toBe(3);
    expect(body?.cells).toHaveLength(62);
    expect(body?.cells).toContainEqual({
      roleKey: "project_leader",
      permissionKey: "annotation.review",
      allowed: false,
    });
  });

  it("[06-02-S48] hides the banner before saving, then shows no notice and returns to view mode", async () => {
    saveAnswers(() => HttpResponse.json(roleMatrixSavedBody(false, defaultMatrix(3))));
    const { user, view } = await editedLeaderReview();
    await user.click(checkbox("專案負責人", LEADER_REVIEW));
    expect(screen.queryByText("有未儲存的變更")).toBeNull();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("button", { name: "編輯" })).toBeInTheDocument();
    expect(view.notices).toEqual([]);
    expect(document.querySelector("[data-slot=toast]")).toBeNull();
  });
});

describe("the leader's 以 reviewer 模式執行審核 (06-02 §固定格不能改 第 7 條)", () => {
  it("[06-02-S83] saves the leader's review cell on: 角色權限設定已儲存 and the cell stays on", async () => {
    saveAnswers(() => {
      stored = defaultMatrix(4, [LEADER_REVIEW_ON]);
      return HttpResponse.json(roleMatrixSavedBody(true, stored));
    });
    const { user } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await toastWith("角色權限設定已儲存")).toBeInTheDocument();
    expect(sent[0]?.cells).toContainEqual(LEADER_REVIEW_ON);
    expect(await screen.findByRole("button", { name: "編輯" })).toBeInTheDocument();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(
      checkbox("專案負責人", LEADER_REVIEW).closest("td")?.querySelector("[data-fixed-lock]"),
    ).toBeNull();
  });
});

describe("a version conflict (06-02 §儲存用樂觀鎖)", () => {
  it("[06-02-S49] shows the backend's sentence as a notice and the conflict banner, keeping the draft with 儲存 off", async () => {
    saveAnswers(() => roleMatrixError("ADMIN_ROLE_MATRIX_CONFLICT"));
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await toastWith(CONFLICT)).toBeInTheDocument();
    expect(view.notices).toEqual([{ variant: "error", message: CONFLICT }]);
    const banner = screen.getByText("版本衝突：設定已被其他管理員修改").closest("[role=alert]");
    if (!(banner instanceof HTMLElement)) throw new Error("no banner");
    expect(banner).toHaveTextContent("請重新載入最新設定後再進行編輯，以避免覆蓋他人變更");
    expect(within(banner).getByRole("button", { name: "重新載入" })).toBeInTheDocument();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeEnabled();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "儲存" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "取消" })).toBeEnabled();
  });

  it("[06-02-S52] reloads the newer matrix on 重新載入: both banners go, still editing, 儲存 back on", async () => {
    saveAnswers(() => roleMatrixError("ADMIN_ROLE_MATRIX_CONFLICT"));
    const { user } = await editedLeaderReview();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await toastWith(CONFLICT);
    const newer = defaultMatrix(4, [
      { roleKey: "annotator", permissionKey: "annotation.annotate", allowed: false },
    ]);
    server.use(http.get(ROLE_MATRIX_URL, () => HttpResponse.json(roleMatrixBody(newer))));

    await user.click(screen.getByRole("button", { name: "重新載入" }));

    await waitFor(() => {
      expect(screen.queryByText("版本衝突：設定已被其他管理員修改")).toBeNull();
    });
    expect(screen.queryByText("有未儲存的變更")).toBeNull();
    expect(checkbox("標記員", ANNOTATOR_MARK)).not.toBeChecked();
    expect(checkbox("專案負責人", LEADER_REVIEW)).not.toBeChecked();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeEnabled();
    expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();

    saveAnswers(() => HttpResponse.json(roleMatrixSavedBody(false, newer)));
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(sent.at(-1)?.version).toBe(4);
    });
  });
});

describe("a failed 重新載入 (clarification Q15)", () => {
  it("keeps the draft and the conflict banner, and does not take the cached matrix as the new base", async () => {
    saveAnswers(() => roleMatrixError("ADMIN_ROLE_MATRIX_CONFLICT"));
    const { user } = await editedLeaderReview();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await toastWith(CONFLICT);
    server.use(http.get(ROLE_MATRIX_URL, () => HttpResponse.error()));

    await user.click(screen.getByRole("button", { name: "重新載入" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重新載入" })).toBeEnabled();
    });
    expect(screen.getByText("版本衝突：設定已被其他管理員修改")).toBeInTheDocument();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(screen.getByRole("button", { name: "儲存" })).toBeDisabled();
  });
});

describe("an invalid save (06-02 §儲存成功與失敗的回饋 第 8 條)", () => {
  it("[06-02-S36] names the one cell, outlines it with 這一格的設定不合法, and keeps the draft", async () => {
    saveAnswers(() =>
      roleMatrixError("ADMIN_ROLE_MATRIX_INVALID", {
        errors: [invalidCell("annotator", "task.detail.view", "missing")],
      }),
    );
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    const message = "無法儲存：「標記員 × 檢視任務詳情」的設定不合法，你的修改仍保留。";
    expect(await toastWith(message)).toBeInTheDocument();
    expect(view.notices).toEqual([{ variant: "error", message }]);
    const cell = checkbox("標記員", "檢視任務詳情");
    expect(cell).toHaveAttribute("aria-invalid", "true");
    expect(cell).toHaveAccessibleDescription("這一格的設定不合法");
    expect(cell.closest("td")).toHaveAttribute("data-invalid", "true");
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
  });

  it("[06-02-S75] names only the first of three cells and outlines all three", async () => {
    saveAnswers(() =>
      roleMatrixError("ADMIN_ROLE_MATRIX_INVALID", {
        errors: [
          invalidCell("annotator", "task.detail.view", "missing"),
          invalidCell("reviewer", "task.detail.edit", "missing"),
          invalidCell("annotator", "task.detail.edit", "missing"),
        ],
      }),
    );
    const { user } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(
      await toastWith("無法儲存：「標記員 × 檢視任務詳情」等 3 格的設定不合法，你的修改仍保留。"),
    ).toBeInTheDocument();
    for (const [role, description] of [
      ["標記員", "檢視任務詳情"],
      ["審核員", "編輯任務設定"],
      ["標記員", "編輯任務設定"],
    ] as const) {
      const box = checkbox(role, description);
      expect(box).toHaveAccessibleDescription("這一格的設定不合法");
      // All three are task cells outside the ceiling: the outline is drawn on a locked cell.
      const cell = box.closest("td");
      expect(cell).toHaveAttribute("data-invalid", "true");
      expect(cell?.querySelector("[data-fixed-lock]")).toHaveAccessibleName("固定關閉，不能修改");
    }
    expect(screen.getAllByText("這一格的設定不合法")).toHaveLength(3);
  });

  it("[06-02-S79] names 審核員 × 編輯任務設定 when the backend refuses it as a fixed cell, and stays in edit mode with the draft", async () => {
    saveAnswers(() =>
      roleMatrixError("ADMIN_ROLE_MATRIX_INVALID", {
        errors: [invalidCell("reviewer", "task.detail.edit", "fixed_cell")],
      }),
    );
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    const message = "無法儲存：「審核員 × 編輯任務設定」的設定不合法，你的修改仍保留。";
    expect(await toastWith(message)).toBeInTheDocument();
    expect(view.notices).toEqual([{ variant: "error", message }]);
    expect(checkbox("審核員", "編輯任務設定")).toHaveAccessibleDescription("這一格的設定不合法");
    expect(checkbox("審核員", "編輯任務設定")).not.toBeChecked();
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "編輯" })).toBeNull();
  });

  it("白名單外的鍵以原始值點名: names the raw key and outlines no cell", async () => {
    saveAnswers(() =>
      roleMatrixError("ADMIN_ROLE_MATRIX_INVALID", {
        errors: [invalidCell("reviewer", "dataset.delete", "unknown_key")],
      }),
    );
    const { user } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(
      await toastWith("無法儲存：「審核員 × dataset.delete」的設定不合法，你的修改仍保留。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("這一格的設定不合法")).toBeNull();
    expect(document.querySelector("[data-invalid]")).toBeNull();
  });

  it("clears the outlines on the next save", async () => {
    saveAnswers(() =>
      roleMatrixError("ADMIN_ROLE_MATRIX_INVALID", {
        errors: [invalidCell("annotator", "task.detail.view", "missing")],
      }),
    );
    const { user } = await editedLeaderReview();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await screen.findByText("這一格的設定不合法");
    saveAnswers(() => roleMatrixError("INTERNAL_ERROR"));

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await toastWith(SAVE_FAILED);
    expect(screen.queryByText("這一格的設定不合法")).toBeNull();
  });
});

describe("a general save failure (06-02 §儲存成功與失敗的回饋 第 6、7 條)", () => {
  it("[06-02-S53] keeps both changed cells, edit mode and the banner; 儲存 again sends the same version", async () => {
    saveAnswers(() => roleMatrixError("INTERNAL_ERROR"));
    const { user } = await editedLeaderReview();
    await user.click(checkbox("專案負責人", "匯入資料並建立版本"));

    await user.click(screen.getByRole("button", { name: "儲存" }));
    await toastWith(SAVE_FAILED);

    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(checkbox("專案負責人", "匯入資料並建立版本")).not.toBeChecked();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.version).toBe(sent[0]?.version);
    expect(sent[1]?.cells).toEqual(sent[0]?.cells);
  });

  it("[06-02-S54] shows the failure notice with the response's trace id", async () => {
    saveAnswers(() => roleMatrixError("INTERNAL_ERROR", { traceId: "9c1d7e2a" }));
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    const toast = await toastWith(SAVE_FAILED);
    expect(toast).toHaveAttribute("data-variant", "error");
    expect(toast).toHaveTextContent("9c1d7e2a");
    expect(view.notices).toEqual([{ variant: "error", message: SAVE_FAILED, traceId: "9c1d7e2a" }]);
  });

  it("[06-02-S56] keeps the failure notice after 60 seconds", async () => {
    saveAnswers(() => roleMatrixError("INTERNAL_ERROR"));
    const { user } = await editedLeaderReview();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });

    await user.click(screen.getByRole("button", { name: "儲存" }));
    await toastWith(SAVE_FAILED);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
  });

  it("treats 403 CSRF_FAILED as a general failure: same notice, still editing, no denied screen", async () => {
    saveAnswers(() => roleMatrixError("CSRF_FAILED", { traceId: "5e6f7a8b" }));
    const { user } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await toastWith(SAVE_FAILED)).toHaveTextContent("5e6f7a8b");
    expect(checkbox("專案負責人", LEADER_REVIEW)).toBeChecked();
    expect(screen.getByText("有未儲存的變更")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
  });
});

describe("the saved matrix went bad meanwhile (06-02 §儲存成功與失敗的回饋 第 10 條)", () => {
  it("[06-02-S76] drops the draft and leaves edit mode for the stored-invalid banner and the same notice", async () => {
    saveAnswers(() => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID"));
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await toastWith(STORED_INVALID)).toBeInTheDocument();
    expect(view.notices).toEqual([{ variant: "error", message: STORED_INVALID }]);
    const banner = screen
      .getByText(STORED_INVALID, { selector: "[data-slot=alert] *" })
      .closest("[role=alert]");
    if (!(banner instanceof HTMLElement)) throw new Error("no banner");
    expect(banner).toHaveTextContent(
      "存檔裡有認不得的權限鍵，或固定格被改過。已儲存的內容保持原樣，沒有被覆蓋；處理好之前不能編輯。",
    );
    expect(within(banner).getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeDisabled();
    expect(screen.queryByText("有未儲存的變更")).toBeNull();
    expect(screen.queryByText("版本衝突：設定已被其他管理員修改")).toBeNull();
  });
});

describe("the stored-invalid state after a save lasts until a read succeeds", () => {
  it("keeps the banner and no matrix when 重試 fails, then reads normally once a retry succeeds", async () => {
    saveAnswers(() => roleMatrixError("ADMIN_ROLE_MATRIX_STORED_INVALID"));
    const { user } = await editedLeaderReview();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await toastWith(STORED_INVALID);

    server.use(http.get(ROLE_MATRIX_URL, () => roleMatrixError("INTERNAL_ERROR")));
    await user.click(screen.getByRole("button", { name: "重試" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重試" })).toBeEnabled();
    });
    expect(
      screen.getByText(STORED_INVALID, { selector: "[data-slot=alert] *" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeDisabled();

    server.use(http.get(ROLE_MATRIX_URL, () => HttpResponse.json(roleMatrixBody(stored))));
    await user.click(screen.getByRole("button", { name: "重試" }));
    await screen.findByRole("table", { name: "角色權限矩陣" });
    expect(screen.queryByText(STORED_INVALID, { selector: "[data-slot=alert] *" })).toBeNull();
    expect(screen.getByRole("button", { name: "編輯" })).toBeEnabled();
  });
});

describe("a save refused for lack of access (clarification Q22, design D16)", () => {
  it("[06-02-S50] shows the denied screen at the same address when still an admin, with no conflict banner or notice", async () => {
    saveAnswers(() => roleMatrixError("PERMISSION_DENIED"));
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(
      await screen.findByRole("heading", { level: 2, name: "無法開啟角色權限設定" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute(
      "href",
      "/dashboard/dashboard",
    );
    expect(view.location()).toBe("/admin/role-settings");
    expect(screen.queryByText("版本衝突：設定已被其他管理員修改")).toBeNull();
    expect(screen.queryByText(CONFLICT)).toBeNull();
    expect(view.notices).toEqual([]);
  });

  it("壞掉的是系統管理員的角色設定格時儲存按沒有權限拒絕: the draft and the unsaved banner go, no notice at all", async () => {
    saveAnswers(() => roleMatrixError("PERMISSION_DENIED"));
    const { user, view } = await editedLeaderReview();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await screen.findByRole("heading", { level: 2, name: "無法開啟角色權限設定" });
    expect(screen.queryByText("有未儲存的變更")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(STORED_INVALID)).toBeNull();
    expect(screen.queryByText(SAVE_FAILED)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(view.notices).toEqual([]);
    expect(view.client.getQueryData(getGetRoleMatrixQueryKey())).toBeUndefined();
  });

  it("編輯中途被降為平台成員: draws no denied screen and no notice, and drops the cached matrix", async () => {
    saveAnswers(() => roleMatrixError("PERMISSION_DENIED"));
    const { user, view } = await editedLeaderReview();
    let rechecked = false;
    server.use(
      http.get(CURRENT_SESSION_URL, () => {
        rechecked = true;
        return HttpResponse.json(sessionBody(SPEC_MEMBER));
      }),
    );

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(rechecked).toBe(true);
    });
    await act(async () => {
      await delay(50);
    });
    expect(screen.queryByRole("heading", { name: "無法開啟角色權限設定" })).toBeNull();
    expect(view.notices).toEqual([]);
    expect(view.client.getQueryData(getGetRoleMatrixQueryKey())).toBeUndefined();
  });
});

describe("the backend's sentences stay out of the locale files (api-agent-rules A8, design D11)", () => {
  it("has no conflict, stored-invalid notice or stored-invalid banner title in either admin.json", () => {
    const text = JSON.stringify([zhTW, en]);
    for (const sentence of [
      ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_CONFLICT["zh-TW"],
      ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_CONFLICT.en,
      ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_STORED_INVALID["zh-TW"],
      ROLE_MATRIX_MESSAGES.ADMIN_ROLE_MATRIX_STORED_INVALID.en,
    ]) {
      expect(text).not.toContain(sentence);
    }
  });
});
