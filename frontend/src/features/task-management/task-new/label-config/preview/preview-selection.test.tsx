/**
 * The previews of New Task select with a mouse only, as in the prototype. The
 * keyboard and the finger that rests are the workspace's (annotation-answering
 * design D9); the shared controls offer both, and a preview asks for neither.
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { chosenOf, previewRecord } from "../label-config.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";
import { dragSelect, longPress } from "./span-previews.test-helper";

const TEXT = "吸菸導致肺癌";

/** What the browser itself has selected; a preview takes a selection away once it counts. */
const selected = () => window.getSelection()?.toString();

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  window.getSelection()?.removeAllRanges();
});

it.each([
  ["sequence tagging", ["sequence_tagging"]],
  ["entity recognition", ["entity_recognition"]],
  ["relation identification", ["relation_identification"]],
  ["both in one", ["entity_recognition", "relation_identification"]],
])("%s takes a drag, but neither the keyboard nor a finger that rests", async (_, keys) => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const { container } = render(
    <LabelPreviewPanel
      chosen={chosenOf(keys)}
      record={previewRecord({ text: TEXT }, { text: "input" })}
      inputFieldCount={1}
      locale="zh-TW"
    />,
  );
  const text = container.querySelector<HTMLElement>("[data-span-text]");
  if (text === null) throw new Error("no text");
  const pending = () => screen.queryAllByTestId("sequence-span-pending");

  longPress(text, 2, 4);
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(pending()).toHaveLength(0);

  expect(screen.queryByRole("textbox", { name: "原始文本" })).toBeNull();
  for (let i = 0; i < container.querySelectorAll("button").length; i += 1) {
    await user.tab();
    expect(text).not.toHaveFocus();
  }

  dragSelect(text, 2, 4);
  expect(pending()).not.toHaveLength(0);
  expect(selected()).toBe("");
});
