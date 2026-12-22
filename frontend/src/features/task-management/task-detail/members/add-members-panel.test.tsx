/**
 * 「加入成員」 (spec task-members 「成員管理分頁由上而下是加入成員、目前成員清單
 * 與審核指派」「加入成員只有兩個入口」; S348): only the search and the Email
 * invite, no candidate list, and search still usable without a mail service.
 */
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import { AddMembersPanel } from "./add-members-panel";
import { renderMembers } from "./member-fixtures.test-helper";
import { useMemberActions } from "./use-member-actions";

function Panel({ available }: { available: boolean }) {
  const actions = useMemberActions(TASK_ID);
  return (
    <AddMembersPanel
      taskId={TASK_ID}
      searchMinLength={2}
      invitationAvailable={available}
      actions={actions}
      notify={vi.fn()}
      onAccessLoss={vi.fn()}
    />
  );
}

describe("AddMembersPanel", () => {
  it("has only the two entries under its title, and no candidate names", () => {
    renderMembers(<Panel available />);

    const panel = screen.getByRole("region", { name: "加入成員" });
    expect(panel).toHaveTextContent("可透過搜尋平台現有成員，或直接填寫電子郵件寄送邀請加入任務。");
    expect(
      within(panel)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(["搜尋平台成員", "電子郵件邀請"]);
    expect(within(panel).getByRole("heading", { level: 2 })).toHaveClass(
      "heading-card",
      "text-foreground",
    );
    for (const entry of within(panel).getAllByRole("heading", { level: 3 })) {
      expect(entry).not.toHaveClass("heading-card");
    }
    expect(within(panel).queryByText(/@example\.com/)).not.toBeInTheDocument();
  });

  it("keeps the search usable while invitations cannot be sent", () => {
    renderMembers(<Panel available={false} />);

    expect(screen.getByRole("searchbox", { name: "搜尋平台成員" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "寄送邀請" })).toBeDisabled();
  });
});
