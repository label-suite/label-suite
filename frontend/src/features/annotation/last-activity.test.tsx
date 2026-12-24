/**
 * The cell 「處理狀況」 (annotator-list-view ui-design §處理狀況; spec 04-01
 * §處理狀況 第 44, 53, 54 條): the last action and, under it, when it was.
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { formatLocalDateTime } from "@/lib/date";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { LastActivity } from "./last-activity";

const AT = "2026-12-23T01:00:00.000Z";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("LastActivity", () => {
  it.each([
    ["draft_saved", "已存草稿"],
    ["submitted", "已送出"],
  ])("[04-01-S95] 最後動作是中文標籤: %s is %s, no code", (action, word) => {
    const { container } = render(<LastActivity action={action} at={AT} />);

    expect(screen.getByText(word)).toBeVisible();
    expect(container).not.toHaveTextContent(action);
  });

  it("writes the time to the minute in the device's time zone, under the action", () => {
    render(<LastActivity action="submitted" at={AT} />);

    const time = screen.getByText(formatLocalDateTime(AT));
    expect(time).toHaveTextContent(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(
      screen.getByText("已送出").compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it("[04-01-S94] 沒有事件就空狀態: nothing at all, neither 0 nor a dash", () => {
    const { container } = render(<LastActivity action={null} at={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("changes the action's name with the interface language and keeps the time", async () => {
    render(<LastActivity action="submitted" at={AT} />);
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    expect(screen.getByText("Submitted")).toBeVisible();
    expect(screen.getByText(formatLocalDateTime(AT))).toBeVisible();
  });
});
