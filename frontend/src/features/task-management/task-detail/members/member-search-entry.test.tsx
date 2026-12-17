/**
 * 「搜尋平台成員」 (spec task-members 「搜尋平台成員的畫面」「從搜尋結果加入成員
 * 的畫面」; approved screen 8): the hint row, the skeleton, no match, the
 * failure and retry, the five columns, the add button's name, and the add's
 * success and duplicate notices.
 */
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import {
  envelope,
  memberError,
  memberRow,
  memberUrl,
  renderMembers,
  searchItem,
} from "./member-fixtures.test-helper";
import { MemberSearchEntry } from "./member-search-entry";
import { useMemberActions } from "./use-member-actions";

function Entry({ notify, onAccessLoss }: { notify: () => void; onAccessLoss: () => void }) {
  const actions = useMemberActions(TASK_ID);
  return (
    <MemberSearchEntry
      taskId={TASK_ID}
      minLength={2}
      actions={actions}
      notify={notify}
      onAccessLoss={onAccessLoss}
    />
  );
}

function setup() {
  const notify = vi.fn();
  const onAccessLoss = vi.fn();
  const view = renderMembers(<Entry notify={notify} onAccessLoss={onAccessLoss} />);
  return { ...view, notify, onAccessLoss };
}

function table() {
  return screen.getByRole("table", { name: "搜尋平台成員結果" });
}

describe("MemberSearchEntry", () => {
  it("opens with the five headers and the hint row, sending nothing", () => {
    const searched = vi.fn();
    server.use(
      http.get(memberUrl("task-member-search"), () => {
        searched();
        return HttpResponse.json(envelope({ items: [] }));
      }),
    );
    setup();

    expect(
      within(table())
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["帳號", "姓名", "電子郵件", "目前已在任務數量", "操作"]);
    expect(within(table()).getAllByRole("row")).toHaveLength(2);
    expect(table()).toHaveTextContent("請輸入至少 2 個字");
    // Plain text in the table body, as the prototype's .empty-state-cell, not a boxed notice.
    expect(
      within(table()).getByText("請輸入至少 2 個字").closest('[data-slot="empty"]'),
    ).toBeNull();
    expect(searched).not.toHaveBeenCalled();
  });

  it("shows three skeleton rows while searching and then the accounts with 加入任務", async () => {
    server.use(
      http.get(memberUrl("task-member-search"), () =>
        HttpResponse.json(envelope({ items: [searchItem()] })),
      ),
    );
    const { user } = setup();

    await user.type(screen.getByRole("searchbox", { name: "搜尋平台成員" }), "小明");

    expect(table()).toHaveAttribute("aria-busy", "true");
    expect(within(table()).getAllByRole("row", { hidden: true })).toHaveLength(4);
    const add = await screen.findByRole("button", { name: "以標記員加入陳小明" });
    expect(add).toHaveTextContent("加入任務");
    const row = add.closest("tr");
    if (row === null) throw new Error("no row");
    expect(
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["chen@example.com", "陳小明", "chen@example.com", "2", "加入任務"]);
  });

  it("says no match in one row and announces it", async () => {
    server.use(
      http.get(memberUrl("task-member-search"), () => HttpResponse.json(envelope({ items: [] }))),
    );
    const { user } = setup();

    await user.type(screen.getByRole("searchbox", { name: "搜尋平台成員" }), "zz");

    const empty = await within(table()).findByText("找不到符合的成員。可以改用電子郵件邀請。");
    expect(empty).toBeVisible();
    expect(empty.closest('[data-slot="empty"]')).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      "找不到符合的成員。可以改用電子郵件邀請。",
    );
  });

  it("says the search failed with 重試, which searches again", async () => {
    let count = 0;
    server.use(
      http.get(memberUrl("task-member-search"), () => {
        count += 1;
        return count === 1
          ? memberError(500, "INTERNAL_ERROR")
          : HttpResponse.json(envelope({ items: [searchItem()] }));
      }),
    );
    const { user } = setup();
    await user.type(screen.getByRole("searchbox", { name: "搜尋平台成員" }), "小明");

    const failed = await within(table()).findByText("搜尋失敗，請重試。");
    expect(failed).toBeVisible();
    // Plain text like the hint and no-match rows, with no dashed box of its own.
    expect(failed.closest(".border-dashed")).toBeNull();
    await user.click(within(table()).getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("button", { name: "以標記員加入陳小明" })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/CANARY-/);
  });

  it("adds as the role chosen, notifies and reads the search again", async () => {
    const sent: unknown[] = [];
    let added = false;
    server.use(
      http.get(memberUrl("task-member-search"), () =>
        HttpResponse.json(envelope({ items: added ? [] : [searchItem()] })),
      ),
      http.post(memberUrl("task-memberships"), async ({ request }) => {
        sent.push(await request.json());
        added = true;
        return HttpResponse.json(envelope(memberRow({ name: "陳小明" })), { status: 201 });
      }),
    );
    const { user, notify } = setup();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "要指派的任務角色" }),
      "reviewer",
    );
    await user.type(screen.getByRole("searchbox", { name: "搜尋平台成員" }), "小明");

    await user.click(await screen.findByRole("button", { name: "以審核員加入陳小明" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "成員設定已更新" }),
      );
    });
    expect(sent).toEqual([{ userId: searchItem().userId, taskRole: "reviewer" }]);
    expect(
      await within(table()).findByText("找不到符合的成員。可以改用電子郵件邀請。"),
    ).toBeVisible();
  });

  it("warns that someone else added them first, by code alone", async () => {
    server.use(
      http.get(memberUrl("task-member-search"), () =>
        HttpResponse.json(envelope({ items: [searchItem()] })),
      ),
      http.post(memberUrl("task-memberships"), () => memberError(409, "TASK_MEMBER_DUPLICATE")),
    );
    const { user, notify } = setup();
    await user.type(screen.getByRole("searchbox", { name: "搜尋平台成員" }), "小明");

    await user.click(await screen.findByRole("button", { name: "以標記員加入陳小明" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "warning",
          message: "他已經是這個任務的標記員，清單已更新。",
        }),
      );
    });
  });

  it("hands a refused search to the page", async () => {
    server.use(
      http.get(memberUrl("task-member-search"), () => memberError(403, "PERMISSION_DENIED")),
    );
    const { user, onAccessLoss } = setup();

    await user.type(screen.getByRole("searchbox", { name: "搜尋平台成員" }), "小明");

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalled();
    });
  });
});
