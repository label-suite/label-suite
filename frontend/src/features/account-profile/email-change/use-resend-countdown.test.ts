/**
 * The resend cooldown as a per-second countdown (spec account-email-change
 * 「重新寄送驗證信與六十秒冷卻」; ui-design.md §狀態管理 逐秒倒數; design
 * decision 13). The backend's remaining seconds are the source; the hook only
 * counts them down for display.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PendingEmailChangeData } from "@/api/generated/label-suite.schemas";

import { useResendCountdown } from "./use-resend-countdown";

/** Props of the hook under test. */
interface HookProps {
  /** The pending change as the profile reads it. */
  pending: PendingEmailChangeData | null | undefined;
}

function pendingWith(seconds: number): PendingEmailChangeData {
  return { email: "new@example.com", resendAvailableInSeconds: seconds };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useResendCountdown", () => {
  it("starts from the profile's remaining seconds and counts down once a second", () => {
    const { result } = renderHook(({ pending }: HookProps) => useResendCountdown(pending), {
      initialProps: { pending: pendingWith(40) },
    });

    expect(result.current.seconds).toBe(40);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.seconds).toBe(39);
  });

  it("stops at 0 and stays there", () => {
    const { result } = renderHook(({ pending }: HookProps) => useResendCountdown(pending), {
      initialProps: { pending: pendingWith(1) },
    });

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.seconds).toBe(0);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.seconds).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("restarts from the seconds a submit or resend answered with", () => {
    const { result } = renderHook(({ pending }: HookProps) => useResendCountdown(pending), {
      initialProps: { pending: pendingWith(0) },
    });

    act(() => {
      result.current.start(60);
    });
    expect(result.current.seconds).toBe(60);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.seconds).toBe(57);
  });

  it("follows a newer read of the profile and drops to 0 when the change is gone", () => {
    const initialProps: HookProps = { pending: pendingWith(0) };
    const { result, rerender } = renderHook(
      ({ pending }: HookProps) => useResendCountdown(pending),
      { initialProps },
    );

    rerender({ pending: pendingWith(35) });
    expect(result.current.seconds).toBe(35);

    rerender({ pending: null });
    expect(result.current.seconds).toBe(0);
  });
});
