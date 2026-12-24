/**
 * The question before a workspace tab with unsaved answers is closed
 * (annotation-submission ui-design §確認視窗). The whole way through the shell is
 * tested on the page; here is what only React's development mode does.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import {
  clearWorkspaceTabs,
  commitWorkspaceTabs,
  getWorkspaceTabsSnapshot,
  subscribeWorkspaceTabs,
  unsavedConfirmFor,
} from "@/features/app-shell";

import { useWorkspaceUnsaved } from "./use-workspace-unsaved";

const TAB = "tab-a";
const ITEMS = [{ itemId: "i", position: 3 }];

vi.mock("@/features/annotation", () => ({
  discardTabAnswers: vi.fn(),
  hasUnsavedAnswers: () => true,
  subscribeUnsavedAnswers: () => () => undefined,
  unsavedAnswers: () => ITEMS,
}));

afterEach(() => {
  clearWorkspaceTabs();
});

it("still asks when the shell asks as soon as the page is there, and the page is mounted twice", async () => {
  commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, activeId: TAB });
  const answered = vi.fn();
  // The shell waits for the page it has just switched to, and asks it at once.
  let isAsked = false;
  const stop = subscribeWorkspaceTabs(() => {
    const confirm = unsavedConfirmFor(TAB);
    if (isAsked || confirm === undefined) return;
    isAsked = true;
    void confirm().then(answered);
  });
  const { result } = renderHook(() => useWorkspaceUnsaved(TAB), {
    wrapper: ({ children }) => (
      <StrictMode>
        <MemoryRouter>{children}</MemoryRouter>
      </StrictMode>
    ),
  });

  await waitFor(() => {
    expect(result.current.items).toEqual(ITEMS);
  });
  expect(answered).not.toHaveBeenCalled();
  act(() => {
    result.current.onDiscard();
  });
  await waitFor(() => {
    expect(answered).toHaveBeenCalledExactlyOnceWith(true);
  });
  stop();
});

it("answers the question before with 「取消」 when it is asked once more", async () => {
  commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, activeId: TAB });
  const { result } = renderHook(() => useWorkspaceUnsaved(TAB), { wrapper: MemoryRouter });
  const [first, second] = [vi.fn(), vi.fn()];
  await act(async () => {
    void unsavedConfirmFor(TAB)?.().then(first);
    void unsavedConfirmFor(TAB)?.().then(second);
    await Promise.resolve();
  });

  expect(first).toHaveBeenCalledExactlyOnceWith(false);
  expect(second).not.toHaveBeenCalled();
  expect(result.current.items).toEqual(ITEMS);
  await act(async () => {
    result.current.onDiscard();
    await Promise.resolve();
  });
  expect(second).toHaveBeenCalledExactlyOnceWith(true);
});
