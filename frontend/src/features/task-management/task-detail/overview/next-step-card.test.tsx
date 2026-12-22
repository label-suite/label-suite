/**
 * The next-step card (spec task-overview 「下一步卡片依狀態給出狀態句與按鈕」,
 * 「推進權限沒有開放時專案負責人的按鈕在原位停用」, 「審核員的下一步卡片唯讀且
 * 沒有條件清單」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type {
  TaskDetailDataStatus,
  TaskViewerDataRolesItem,
} from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";

import { NextStepCard } from "./next-step-card";
import { overviewModel } from "./overview-model";

function renderCard(status: TaskDetailDataStatus, roles: TaskViewerDataRolesItem[]) {
  const leader = roles.includes("project_leader");
  const { nextStep } = overviewModel(status, {
    roles,
    canEditSettings: leader,
    canManageMembers: leader,
    canManageLifecycle: false,
  });
  return render(<NextStepCard nextStep={nextStep} />);
}

function buttonNames(): string[] {
  return within(screen.getByTestId("next-step-card"))
    .queryAllByRole("button")
    .map((button) => button.textContent);
}

let requests: string[] = [];
beforeEach(() => {
  requests = [];
  server.events.on("request:start", ({ request }) => {
    requests.push(request.url);
  });
});
afterEach(() => {
  server.events.removeAllListeners();
});

describe("NextStepCard", () => {
  it("概覽顯示下一步該做什麼: the sentence, the line and three buttons, 退回草稿 secondary", () => {
    renderCard("waiting_iaa_confirmation", ["project_leader"]);

    const title = screen.getByRole("heading", {
      level: 3,
      name: "下一步：開始正式標記，或再試標一回合",
    });
    // Sans-serif in the prototype (`h3.next-step-title`), so neither shared heading class (#1176).
    expect(title).not.toHaveClass("heading-card");
    expect(title).not.toHaveClass("font-heading");
    expect(
      screen.getByText("依最新回合的結果，選擇開始正式標記，或再新增一個試標回合。"),
    ).toBeInTheDocument();
    expect(buttonNames()).toEqual(["開始正式標記", "新增試標回合", "退回草稿"]);
    const variants = screen.getAllByRole("button").map((button) => button.dataset.variant);
    expect(variants).toEqual(["cta", "outline", "outline"]);
  });

  it("草稿任務的下一步卡片 / 專案負責人的推進按鈕停用並說明原因", () => {
    renderCard("draft", ["project_leader"]);

    expect(
      screen.getByRole("heading", { level: 3, name: "下一步：新增試標回合 R1" }),
    ).toBeInTheDocument();
    expect(screen.getByText("發布前請確認以下條件都已滿足。")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "新增試標回合 R1" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("推進操作尚未開放");
    expect(screen.getByText("這個動作需要的條件尚未開放。")).toBeInTheDocument();
    expect(screen.queryByText(/（唯讀）|只有專案負責人能操作/)).toBeNull();
  });

  it("停用的按鈕按了沒有任何請求", async () => {
    const user = userEvent.setup();
    renderCard("waiting_iaa_confirmation", ["project_leader"]);

    await user.click(screen.getByRole("button", { name: "開始正式標記" }));

    expect(requests).toEqual([]);
    expect(buttonNames()).toEqual(["開始正式標記", "新增試標回合", "退回草稿"]);
  });

  it("審核員的概覽是唯讀", () => {
    renderCard("draft", ["reviewer"]);

    const button = screen.getByRole("button", { name: "新增試標回合 R1（唯讀）" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("只有專案負責人能操作");
  });

  it("審核員的下一步卡片沒有條件清單", () => {
    renderCard("waiting_iaa_confirmation", ["reviewer"]);

    expect(buttonNames()).toEqual([
      "開始正式標記（唯讀）",
      "新增試標回合（唯讀）",
      "退回草稿（唯讀）",
    ]);
    expect(screen.getAllByRole("button").every((button) => button.hasAttribute("disabled"))).toBe(
      true,
    );
    expect(screen.getByText("只有專案負責人能操作")).toBeVisible();
    expect(screen.queryByText("這個動作需要的條件尚未開放。")).toBeNull();
    expect(screen.queryAllByRole("list")).toEqual([]);
  });

  it("已完成任務的下一步卡片: the one sentence, no button and no conditions", () => {
    renderCard("completed", ["project_leader"]);

    const card = screen.getByTestId("next-step-card");
    expect(card).toHaveTextContent(/^任務已完成，無待執行動作$/);
    expect(within(card).queryAllByRole("button")).toEqual([]);
  });
});
