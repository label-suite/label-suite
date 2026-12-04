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

  it("keeps an optional supporting line with the notice", () => {
    showToast({ variant: "error", message: "Email already exists", description: "a@example.com" });

    expect(getToastSnapshot()).toMatchObject({
      message: "Email already exists",
      description: "a@example.com",
    });
  });
});
