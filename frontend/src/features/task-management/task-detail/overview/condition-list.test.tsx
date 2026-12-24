/**
 * The next-step conditions (spec task-overview 「條件清單的三種圖示附看得見的
 * 文字」): checked with fixed props; which rows a task gets is next-step-conditions'.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConditionList } from "./condition-list";

const GROUPS = [
  {
    key: "thisAction",
    title: "這個動作需要",
    items: [
      { id: "pool", status: "met", label: "正式標記池有剩餘", value: "80 筆" },
      { id: "annotators", status: "unmet", label: "啟用中標記者 ≥ 3", value: "2 位" },
      { id: "arbiter", status: "reminder", label: "仲裁者", value: "尚未指派" },
    ],
  },
] as const;

describe("ConditionList", () => {
  it("[03-03-S63] 未滿足不用紅色的叉: three rows with visible status words, hidden icons and no error cross", () => {
    render(<ConditionList groups={GROUPS} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual([
      "met",
      "unmet",
      "reminder",
    ]);
    expect(
      rows.map((row) => within(row).getAllByText(/已滿足|未滿足|提醒/)[0]?.textContent),
    ).toEqual(["已滿足", "未滿足", "提醒"]);
    for (const row of rows) {
      const icon = row.querySelector("svg");
      expect(icon).toHaveAttribute("aria-hidden", "true");
    }
    const unmetIcon = rows[1]?.querySelector("svg");
    expect(unmetIcon?.getAttribute("class")).toContain("lucide-circle");
    expect(unmetIcon?.getAttribute("class")).not.toMatch(/lucide-x|text-error|text-destructive/);
    expect(unmetIcon?.getAttribute("class")).toContain("text-muted-foreground");
    expect(rows[0]?.querySelector("svg")?.getAttribute("class")).toContain("lucide-check");
    expect(rows[2]?.querySelector("svg")?.getAttribute("class")).toContain("lucide-info");
    expect(screen.getByText("這個動作需要")).toBeInTheDocument();
    expect(within(rows[1] ?? document.body).getByText("2 位")).toBeInTheDocument();
  });

  it("gives every row an id a disabled button can be described by, with its whole text", () => {
    render(
      <>
        <button type="button" disabled aria-describedby="annotators">
          新增試標回合 R1
        </button>
        <ConditionList groups={GROUPS} />
      </>,
    );

    expect(screen.getByRole("button")).toHaveAccessibleDescription(
      /未滿足.*啟用中標記者 ≥ 3.*2 位/,
    );
    expect(screen.getByTestId("condition-group-title")).toHaveTextContent("這個動作需要");
    const text = (id: string) => screen.getAllByTestId(id).map((each) => each.textContent);
    expect(text("condition-status")).toEqual(["已滿足", "未滿足", "提醒"]);
    expect(text("condition-label")).toEqual(["正式標記池有剩餘", "啟用中標記者 ≥ 3", "仲裁者"]);
    expect(text("condition-value")).toEqual(["80 筆", "2 位", "尚未指派"]);
  });

  it("has nothing after the label where there is no value to give: no empty element, no blank", () => {
    render(
      <ConditionList
        groups={[
          {
            key: "thisAction",
            title: "這個動作需要",
            items: [{ id: "assigned", status: "met", label: "沒有未指派的作業" }],
          },
        ]}
      />,
    );

    const row = screen.getByRole("listitem");
    expect(within(row).queryByTestId("condition-value")).toBeNull();
    expect(row.textContent).toMatch(/已滿足 沒有未指派的作業$/);
    for (const span of row.querySelectorAll("span")) expect(span.textContent).not.toBe("");
  });

  describe("a row with a button", () => {
    const RETRY = [
      {
        key: "both",
        title: "兩個動作都需要",
        items: [
          {
            id: "iaa",
            status: "unmet",
            label: "IAA 計算完成",
            value: "IAA 計算失敗，請重試計算",
            action: { id: "retry", label: "重試計算" },
          },
        ],
      },
    ] as const;
    const retry = () => screen.getByRole("button", { name: "重試計算" });

    it("has it after the value, and leaves its name out of the row's description", async () => {
      const onAction = vi.fn();
      render(
        <>
          <button type="button" disabled aria-describedby="iaa">
            開始正式標記
          </button>
          <ConditionList groups={RETRY} onAction={onAction} />
        </>,
      );

      expect(within(screen.getByRole("listitem")).getByRole("button")).toBe(retry());
      expect(retry()).toHaveAttribute("id", "retry");
      expect(screen.getByRole("button", { name: "開始正式標記" })).toHaveAccessibleDescription(
        "未滿足 IAA 計算完成 IAA 計算失敗，請重試計算",
      );
      await userEvent.setup().click(retry());
      expect(onAction).toHaveBeenCalledOnce();
    });

    it("starts its own line under the text at narrow widths", () => {
      render(<ConditionList groups={RETRY} />);

      // jsdom has no layout: a flex box, unlike the inline one, cannot share the text's line.
      expect(retry()).toHaveClass("max-[640px]:flex", "max-[640px]:w-fit");
    });

    it("is busy while it is being sent, and off while something else is", async () => {
      const onAction = vi.fn();
      const view = render(<ConditionList groups={RETRY} onAction={onAction} actionState="busy" />);
      expect(retry()).toHaveAttribute("aria-busy", "true");
      await userEvent.setup().click(retry());

      view.rerender(<ConditionList groups={RETRY} onAction={onAction} actionState="disabled" />);

      expect(retry()).toBeDisabled();
      expect(onAction).not.toHaveBeenCalled();
    });
  });
});
