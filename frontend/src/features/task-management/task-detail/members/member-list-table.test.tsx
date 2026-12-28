/**
 * The member list (spec task-members 「成員清單欄位」「審核負荷對標記員顯示破折號」
 * 「既有成員的角色改不了」「邀請中的人只能重寄或移除」「同一人兩個角色
 * 各一列」).
 */
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { leaderRow, memberRow, reviewerRow } from "./member-fixtures.test-helper";
import { MemberListSorting } from "./member-list-sorting";
import { MemberListTable } from "./member-list-table";
import { DEFAULT_SORT } from "./use-member-list-params";

const NONE: ReadonlySet<string> = new Set();

function renderTable(rows: TaskMemberData[], canManageMembers = true, resending = NONE) {
  render(
    <MemberListSorting sort={DEFAULT_SORT} onSort={vi.fn()}>
      <MemberListTable
        rows={rows}
        busy={false}
        canManageMembers={canManageMembers}
        invitationAvailable
        pending={null}
        resending={resending}
        onRemove={vi.fn()}
        onToggle={vi.fn()}
        onResend={vi.fn()}
      />
    </MemberListSorting>,
  );
  return screen.getByRole("table");
}

/** The buttons of the rows; the heads have some that sort the list. */
function rowButtons(table: HTMLElement): HTMLElement[] {
  return within(table)
    .queryAllByRole("button")
    .filter((button) => button.closest("td") !== null);
}

function cells(row: HTMLElement): string[] {
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("MemberListTable", () => {
  it("has the eight headers in order", () => {
    const table = renderTable([leaderRow()]);

    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["姓名", "電子郵件", "任務角色", "審核負荷", "狀態", "加入時間", "最後活動", "操作"]);
  });

  it("gives an annotator — and a reviewer 0 筆 · 0 待審, both without a last activity", () => {
    const table = renderTable([memberRow(), reviewerRow()]);
    const [, annotator, reviewer] = within(table).getAllByRole("row");
    if (annotator === undefined || reviewer === undefined) throw new Error("rows missing");

    expect(cells(annotator)[3]).toBe("—");
    expect(cells(annotator)[6]).toBe("—");
    expect(cells(reviewer)[3]).toBe("0 筆 · 0 待審");
    expect(cells(reviewer)[6]).toBe("—");
    expect(cells(annotator)[5]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it.each([
    ["zh-TW", ["邀請中", "邀請已過期"], ["移除", "重寄邀請"]],
    ["en", ["Invited", "Invitation expired"], ["Remove", "Resend invite"]],
  ] as const)(
    "邀請中的人只能重寄或移除 (%s): the Email as the name, one badge style for both states",
    async (language, states, buttons) => {
      await changeInterfaceLanguage(language);
      const invitation = { kind: "invitation", name: null, email: "new@example.com" } as const;
      const table = renderTable([
        memberRow({ ...invitation, status: "invited" }),
        memberRow({ ...invitation, status: "invitation_expired", taskRole: "reviewer" }),
      ]);
      const rows = within(table).getAllByRole("row").slice(1);

      expect(rows).toHaveLength(2);
      const badges = rows.map((row, index) => {
        expect(cells(row).slice(0, 2)).toEqual(["new@example.com", "new@example.com"]);
        expect(
          within(row)
            .getAllByRole("button")
            .map((button) => button.textContent),
        ).toEqual(buttons);
        return within(row).getByText(states[index] ?? "missing");
      });
      expect(badges.map((badge) => badge.getAttribute("data-variant"))).toEqual([
        "neutral",
        "neutral",
      ]);
    },
  );

  it("marks as sending only the rows that are", () => {
    const first = memberRow({
      kind: "invitation",
      status: "invited",
      name: null,
      email: "a@e.org",
    });
    const second = memberRow({
      kind: "invitation",
      status: "invited",
      name: null,
      email: "b@e.org",
    });
    renderTable([first, second], true, new Set([second.id]));

    expect(screen.getByRole("button", { name: "重寄邀請給a@e.org（標記員）" })).not.toHaveAttribute(
      "aria-busy",
    );
    expect(screen.getByRole("button", { name: "重寄邀請給b@e.org（標記員）" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("gives one person with two roles two rows with their own status and actions", () => {
    const table = renderTable([
      reviewerRow({ name: "陳小明", email: "chen@example.com" }),
      memberRow({ name: "陳小明", email: "chen@example.com", status: "disabled" }),
    ]);

    expect(within(table).getByRole("button", { name: "停用陳小明（審核員）" })).toBeInTheDocument();
    expect(within(table).getByRole("button", { name: "啟用陳小明（標記員）" })).toBeInTheDocument();
  });

  it("has the role as a label, never a control to change it", () => {
    const table = renderTable([leaderRow(), reviewerRow(), memberRow()]);

    expect(within(table).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(table).getByText("專案負責人")).toHaveAttribute("data-variant", "neutral");
    expect(rowButtons(table).every((button) => /^(移除|停用|啟用)$/.test(button.textContent))).toBe(
      true,
    );
  });

  it("names a deleted account by its code", () => {
    renderTable([memberRow({ name: null, email: null, deletedCode: "U7" })]);

    expect(screen.getByText("已刪除的使用者 #U7")).toBeInTheDocument();
  });

  it("offers no action without the member management cell", () => {
    const table = renderTable([memberRow()], false);

    expect(rowButtons(table)).toEqual([]);
  });
});
