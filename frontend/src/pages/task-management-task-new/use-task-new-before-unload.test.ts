/**
 * The browser's own question on F5 or closing the browser tab (ui-design
 * §進入、離開與返回 F5 兩列; clarification Q4; spec task-creation 「按 F5 或關閉
 * 瀏覽器分頁時由瀏覽器先問」, the page half).
 */
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useTaskNewBeforeUnload } from "./use-task-new-before-unload";

/** Fires `beforeunload` and says whether the page asked the browser to confirm. */
function asks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("useTaskNewBeforeUnload", () => {
  it("沒改過時按 F5 不問: nothing is registered for an untouched page", () => {
    renderHook(() => {
      useTaskNewBeforeUnload(false);
    });

    expect(asks()).toBe(false);
  });

  it("改過東西時按 F5 由瀏覽器先問: registered once there is unsaved work", () => {
    const { rerender } = renderHook(
      ({ armed }) => {
        useTaskNewBeforeUnload(armed);
      },
      { initialProps: { armed: false } },
    );

    rerender({ armed: true });

    expect(asks()).toBe(true);
  });

  it("is removed after the creation succeeded or the page went away", () => {
    const { rerender, unmount } = renderHook(
      ({ armed }) => {
        useTaskNewBeforeUnload(armed);
      },
      { initialProps: { armed: true } },
    );
    rerender({ armed: false });
    expect(asks()).toBe(false);

    rerender({ armed: true });
    unmount();
    expect(asks()).toBe(false);
  });
});
