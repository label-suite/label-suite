/**
 * The row that saves and submits, on its own (annotation-submission ui-design
 * §操作列). What it does for an annotator is tested on the page.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ActionRow } from "./action-row";

it("[04-02-S168] 審核員看不到這個指示器: no state and no draft, and the button stays at the right", async () => {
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
