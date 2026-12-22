/**
 * The member list's actions (spec task-members 「停用與移除前先試算影響並二次確認」
 * 「確認視窗的內文依角色、動作與試算結果」「最後一位啟用中的專案負責人不能停用或
 * 移除」; ui-design §成員操作的狀態; clarification Q5, Q13).
 */
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import { settingsBody, settingsData, settingsUrl } from "../settings/settings-fixtures.test-helper";
import {
  envelope,
  impactData,
  leaderRow,
  memberError,
  memberRow,
  memberUrl,
  renderMembers,
  reviewerRow,
} from "./member-fixtures.test-helper";
import { MemberListPanel } from "./member-list-panel";
import { useMemberActions } from "./use-member-actions";
import { useMemberListParams } from "./use-member-list-params";

function Panel({ rows, notify }: { rows: TaskMemberData[]; notify: () => void }) {
  const actions = useMemberActions(TASK_ID);
  const pages = useMemberListParams();
  return (
    <MemberListPanel
      taskId={TASK_ID}
      members={{ items: rows, total: rows.length, limit: 20, offset: 0, hasMore: false }}
      paging={false}
      pages={pages}
      canManageMembers
      actions={actions}
      notify={notify}
      onAccessLoss={vi.fn()}
    />
  );
}

function setup(rows: TaskMemberData[]) {
  const notify = vi.fn();
  const view = renderMembers(<Panel rows={rows} notify={notify} />);
  return { ...view, notify };
}

const HUA = memberRow({ name: "林小華" });

function impactHandler(answer: () => Response) {
  const asked = vi.fn();
  server.use(
    http.get(memberUrl(`task-membership-impacts/${HUA.id}`), () => {
      asked();
      return answer();
    }),
  );
  return asked;
}

describe("MemberListPanel", () => {
  it("checks the impact, then asks to disable and puts focus back on 停用 after 取消", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    const { user } = setup([leaderRow(), HUA]);
    const disable = screen.getByRole("button", { name: "停用林小華（標記員）" });

    await user.click(disable);

    const dialog = await screen.findByRole("alertdialog", { name: "停用林小華（標記員）？" });
    expect(dialog).not.toHaveTextContent("筆還沒送出的作業");
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(disable).toHaveFocus();
    });
  });

  it("disables after the confirmation, notifies and puts focus on the row's 移除", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    const sent: unknown[] = [];
    server.use(
      http.put(memberUrl(`task-membership-statuses/${HUA.id}`), async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(envelope({ ...HUA, status: "disabled" }));
      }),
    );
    const { user, notify } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));
    await user.click(await screen.findByRole("button", { name: "停用" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "成員設定已更新" }));
    });
    expect(sent).toEqual([{ status: "disabled" }]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "移除林小華（標記員）" })).toHaveFocus();
    });
  });

  it("does not open the dialog when the impact check fails", async () => {
    impactHandler(() => memberError(500, "INTERNAL_ERROR"));
    const { user, notify } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "移除林小華（標記員）" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "error",
          message: "沒辦法確認這個操作的影響，請稍後再試。",
        }),
      );
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("warns with the stored minimum annotators when the annotators fall short", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData({ annotatorShortfall: true }))));
    const base = settingsData();
    server.use(
      http.get(settingsUrl("task-settings-detail"), () =>
        HttpResponse.json(
          settingsBody({ ...base, sampling: { ...base.sampling, minAnnotators: 3 } }),
        ),
      ),
    );
    const { user } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "停用林小華（標記員）" }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "停用後啟用中的標記員少於 3 位，之後發布會被擋下。",
    );
  });

  it("says a reviewer with nothing pending leaves the roster on removal", async () => {
    const mei = reviewerRow({ name: "林美華" });
    server.use(
      http.get(memberUrl(`task-membership-impacts/${mei.id}`), () =>
        HttpResponse.json(envelope(impactData())),
      ),
    );
    const { user } = setup([leaderRow(), mei]);

    await user.click(screen.getByRole("button", { name: "移除林美華（審核員）" }));

    const dialog = await screen.findByRole("alertdialog", { name: "移除林美華（審核員）？" });
    expect(dialog).toHaveTextContent("他會移出審核設定的名單。");
    expect(dialog).not.toHaveTextContent("筆待審會退回");
  });

  it("enables straight away", async () => {
    const off = memberRow({ name: "林小華", status: "disabled" });
    const asked = impactHandler(() => HttpResponse.json(envelope(impactData())));
    server.use(
      http.put(memberUrl(`task-membership-statuses/${off.id}`), () =>
        HttpResponse.json(envelope({ ...off, status: "active" })),
      ),
    );
    const { user, notify } = setup([leaderRow(), off]);

    await user.click(screen.getByRole("button", { name: "啟用林小華（標記員）" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ message: "成員設定已更新" }));
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it("removes an invitation after asking by its title alone, focus on the list's title", async () => {
    const invited = memberRow({
      kind: "invitation",
      status: "invited",
      name: null,
      email: "new@example.com",
    });
    server.use(
      http.delete(
        memberUrl(`task-member-invitations/${invited.id}`),
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { user } = setup([leaderRow(), invited]);

    await user.click(screen.getByRole("button", { name: "移除new@example.com（標記員）" }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "移除new@example.com（標記員）？",
    });
    await user.click(within(dialog).getByRole("button", { name: "移除" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "目前成員清單" })).toHaveFocus();
    });
  });

  it("words a refused action by code alone", async () => {
    impactHandler(() => HttpResponse.json(envelope(impactData())));
    server.use(
      http.delete(memberUrl(`task-memberships/${HUA.id}`), () => memberError(404, "NOT_FOUND")),
    );
    const { user, notify } = setup([leaderRow(), HUA]);

    await user.click(screen.getByRole("button", { name: "移除林小華（標記員）" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "移除" }),
    );

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ message: "這位成員的狀態已經改變，清單已更新。" }),
      );
    });
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("never asks about the last active project leader", async () => {
    const asked = impactHandler(() => HttpResponse.json(envelope(impactData())));
    const { user } = setup([leaderRow({ name: "王小明" }), HUA]);

    await user.click(screen.getByRole("button", { name: "停用王小明（專案負責人）" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it("writes the page to mm_page", async () => {
    const { user } = renderMembers(
      <PagedPanel />,
      `/task-management/task-detail?task_id=${TASK_ID}&tab=member-management`,
    );

    await user.click(screen.getByRole("button", { name: "2" }));

    expect(await screen.findByText("共 25 筆 · 第 2 / 2 頁")).toBeInTheDocument();
  });

  it("sets its title in the shared card heading (#1176)", () => {
    setup([]);

    expect(screen.getByRole("heading", { level: 2, name: "目前成員清單" })).toHaveClass(
      "heading-card",
      "text-foreground",
    );
  });

  it("names the pagination 成員清單分頁, shows 每頁顯示 and counts one page when nobody is listed", () => {
    setup([]);

    const bar = screen.getByRole("navigation", { name: "成員清單分頁" });
    expect(within(bar).getByText("每頁顯示")).toBeVisible();
    expect(within(bar).getByText("共 0 筆 · 第 1 / 1 頁")).toBeVisible();
  });
});

function PagedPanel() {
  const actions = useMemberActions(TASK_ID);
  const pages = useMemberListParams();
  return (
    <MemberListPanel
      taskId={TASK_ID}
      members={{ items: [leaderRow()], total: 25, limit: 20, offset: 0, hasMore: true }}
      paging={false}
      pages={pages}
      canManageMembers
      actions={actions}
      notify={vi.fn()}
      onAccessLoss={vi.fn()}
    />
  );
}
