/**
 * The row that saves and submits, on its own (annotation-submission ui-design
 * §操作列). What it does for an annotator is tested on the page.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ActionRow } from "./action-row";

it("審核員看不到這個指示器: no state and no draft, and the button stays at the right", async () => {
  const onPress = vi.fn();
  render(<ActionRow state={null} writing={null} note={null} onPress={onPress} />);

  expect(screen.queryByTestId("ws-autosave-status")).toBeNull();
  expect(screen.getByTestId("ws-action-row")).not.toHaveTextContent(/儲存/);
  const [submit, ...others] = screen.getAllByRole("button");
  expect(others).toEqual([]);
  expect(submit).toHaveTextContent("送出標記");
  expect(submit?.parentElement).toHaveClass("justify-end");
  if (submit !== undefined) await userEvent.click(submit);
  expect(onPress).toHaveBeenCalledExactlyOnceWith("submission");
});

it("without a way to press there is no button, only its own sentence and the line above it", () => {
  const { rerender } = render(
    <ActionRow
      state={null}
      writing={null}
      note={null}
      words="你的決策會自動存成草稿"
      region="審核"
    />,
  );

  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("region", { name: "審核" })).toHaveTextContent("你的決策會自動存成草稿");
  expect(screen.queryByTestId("ws-action-note")).toBeNull();

  rerender(
    <ActionRow state={null} writing={null} note="沒有存下來" words="目前不能送出" region="審核" />,
  );
  expect(screen.getByTestId("ws-action-note")).toHaveTextContent("沒有存下來");
  expect(screen.getByRole("status")).toHaveTextContent("沒有存下來");
  expect(screen.getByTestId("ws-action-words")).toHaveTextContent("目前不能送出");
});

it("a consequence stands left of the button, which has words of its own and is described by it", async () => {
  const onPress = vi.fn();
  render(
    <ActionRow
      state={null}
      writing={null}
      note="沒有存下來"
      consequence="送出後即定稿"
      submit={{ words: "送出審核", testId: "ws-review-submit-btn" }}
      onPress={onPress}
    />,
  );

  const button = screen.getByRole("button", { name: "送出審核" });
  expect(button).toBe(screen.getByTestId("ws-review-submit-btn"));
  expect(button).toHaveAccessibleDescription("送出後即定稿 沒有存下來");
  expect(button.previousElementSibling).toHaveTextContent("送出後即定稿");
  await userEvent.click(button);
  expect(onPress).toHaveBeenCalledExactlyOnceWith("submission");
});
