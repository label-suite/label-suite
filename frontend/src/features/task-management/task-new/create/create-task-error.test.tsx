/**
 * The sentence above the action bar (ui-design §建立失敗與其他四種狀態, C1;
 * clarification Q6, Q8): one of five, an alert that takes focus.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CreateTaskError } from "./create-task-error";

describe("CreateTaskError", () => {
  it.each([
    ["failed", "任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。"],
    [
      "conflict",
      "這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。",
    ],
    ["permissionDenied", "無權限建立任務"],
    [
      "accountMismatch",
      "你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。",
    ],
  ] as const)("%s reads its sentence as a focused alert", (kind, sentence) => {
    render(<CreateTaskError kind={kind} problem={null} chosen={[]} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(sentence);
    expect(alert).toHaveFocus();
    expect(alert).toHaveAttribute("tabindex", "-1");
    expect(alert.textContent).not.toContain("backend message");
  });

  it("a config problem outside any output reads the sentence without a panel", () => {
    render(
      <CreateTaskError
        kind="configInvalid"
        problem={{ path: ["input_type"], code: "selection_mismatch", outputType: null }}
        chosen={[]}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "第二步的設定沒有通過檢查：輸入類型與輸出類型要和第一步一致。請按「上一步」回去修正。",
    );
  });
});
