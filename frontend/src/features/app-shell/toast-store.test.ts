/**
 * The shell's single notice cell (workspace-tabs design D11): one notice at a
 * time, a new one replaces the old under a new key.
 */
import { afterEach, describe, expect, it } from "vitest";

import { dismissToast, getToastSnapshot, showToast } from "./toast-store";

afterEach(() => {
  dismissToast();
});

describe("toast store", () => {
  it("holds only the latest notice, each under a new key", () => {
    showToast({ variant: "info", message: "first" });
    const first = getToastSnapshot();
    showToast({ variant: "warning", message: "second" });
    const second = getToastSnapshot();

    expect(second).toMatchObject({ variant: "warning", message: "second" });
    expect(second?.key).not.toBe(first?.key);
  });

  it("is empty after dismissing", () => {
    showToast({ variant: "info", message: "x" });
    dismissToast();

    expect(getToastSnapshot()).toBeNull();
  });

  it("gives back what closes this notice, and never a newer one", () => {
    const closeFirst = showToast({ variant: "error", message: "first" });
    const closeSecond = showToast({ variant: "error", message: "second" });

    closeFirst();
    expect(getToastSnapshot()).toMatchObject({ message: "second" });

    closeSecond();
    expect(getToastSnapshot()).toBeNull();
  });

  it("keeps an optional supporting line with the notice", () => {
    showToast({ variant: "error", message: "Email already exists", description: "a@example.com" });

    expect(getToastSnapshot()).toMatchObject({
      message: "Email already exists",
      description: "a@example.com",
    });
  });

  it("[07-01-S81] keeps the failed request's trace id with the notice as given", () => {
    showToast({
      variant: "error",
      message: "這次的變更沒有儲存",
      description: "平台暫時沒有回應，帳號維持原狀。請稍後再試。",
      traceId: "9c1d7e2a",
    });

    expect(getToastSnapshot()).toMatchObject({ variant: "error", traceId: "9c1d7e2a" });
  });

  it("leaves the trace id key out when the request has none", () => {
    showToast({ variant: "success", message: "saved" });

    expect(getToastSnapshot()).not.toHaveProperty("traceId");
  });
});
