/**
 * The mark that an invitation link had stopped working (invitation-expiry
 * system-design §代碼與記號什麼時候丟掉): set once, taken once, and heard by the
 * page that says it.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  clearInvalidInvitation,
  markInvalidInvitation,
  takeInvalidInvitation,
  useInvalidInvitation,
} from "./invalid-invitation";

afterEach(() => {
  clearInvalidInvitation();
});

describe("the mark of a link that stopped working", () => {
  it("is taken once", () => {
    expect(takeInvalidInvitation()).toBe(false);

    markInvalidInvitation();

    expect(takeInvalidInvitation()).toBe(true);
    expect(takeInvalidInvitation()).toBe(false);
  });

  it("is gone once cleared", () => {
    markInvalidInvitation();
    clearInvalidInvitation();

    expect(takeInvalidInvitation()).toBe(false);
  });

  it("tells whoever is watching", () => {
    const { result } = renderHook(() => useInvalidInvitation());
    expect(result.current).toBe(false);

    act(() => {
      markInvalidInvitation();
    });
    expect(result.current).toBe(true);

    act(() => {
      clearInvalidInvitation();
    });
    expect(result.current).toBe(false);
  });

  it("stays out of the browser's storage", () => {
    markInvalidInvitation();

    expect(window.sessionStorage).toHaveLength(0);
    expect(window.localStorage).toHaveLength(0);
  });
});
