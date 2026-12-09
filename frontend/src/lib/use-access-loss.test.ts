import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { useAccessLoss, type AccessLossOptions } from "./use-access-loss";

interface Deferred {
  promise: Promise<boolean>;
  resolve: (value: boolean) => void;
  reject: (error: Error) => void;
}

function deferred(): Deferred {
  let resolve: (value: boolean) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<boolean>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(options: Partial<AccessLossOptions> = {}) {
  const client = new QueryClient();
  const recheck = options.recheck ?? vi.fn(() => Promise.resolve(true));
  const clears = options.clears ?? (() => false);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const view = renderHook(() => useAccessLoss({ clears, recheck, rearm: options.rearm }), {
    wrapper,
  });
  return { client, recheck, ...view };
}

describe("useAccessLoss", () => {
  it("drops the queries picked by clears when a loss is reported", async () => {
    const { client, result } = setup({ clears: (key) => key[0] === "mine" });
    client.setQueryData(["mine"], 1);
    client.setQueryData(["other"], 2);
    act(() => {
      result.current.report();
    });
    expect(client.getQueryData(["mine"])).toBeUndefined();
    expect(client.getQueryData(["other"])).toBe(2);
    expect(result.current.lost).toBe(true);
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
  });

  it("removes no query when clears always answers false", async () => {
    const { client, result } = setup();
    client.setQueryData(["mine"], 1);
    act(() => {
      result.current.report();
    });
    expect(client.getQueryData(["mine"])).toBe(1);
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
  });

  it("is checking, and not stillAllowed, until the recheck answers", async () => {
    const pending = deferred();
    const { result } = setup({ recheck: () => pending.promise });
    expect(result.current.outcome).toBe("idle");
    act(() => {
      result.current.report();
    });
    expect(result.current.outcome).toBe("checking");
    expect(result.current.stillAllowed).toBe(false);
    await act(() => {
      pending.resolve(true);
      return Promise.resolve();
    });
    expect(result.current.outcome).toBe("allowed");
    expect(result.current.stillAllowed).toBe(true);
  });

  it("rechecks only once without rearm", async () => {
    const { result, recheck } = setup();
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
    act(() => {
      result.current.report();
    });
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(result.current.outcome).toBe("allowed");
  });

  it("rechecks again after allowed with rearm, and ends denied when the recheck says false", async () => {
    const answers = [true, false];
    const recheck = vi.fn(() => Promise.resolve(answers.shift() ?? false));
    const { result } = setup({ recheck, rearm: true });
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
    act(() => {
      result.current.report();
    });
    expect(result.current.outcome).toBe("checking");
    expect(result.current.stillAllowed).toBe(false);
    await waitFor(() => {
      expect(result.current.outcome).toBe("denied");
    });
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  it("does not recheck after denied even with rearm", async () => {
    const recheck = vi.fn(() => Promise.resolve(false));
    const { result } = setup({ recheck, rearm: true });
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("denied");
    });
    act(() => {
      result.current.report();
    });
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(result.current.outcome).toBe("denied");
  });

  it("turns a thrown recheck into failed without throwing, and rechecks on the next report with rearm", async () => {
    const recheck = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(true);
    const { result } = setup({ recheck, rearm: true });
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("failed");
    });
    expect(result.current.stillAllowed).toBe(false);
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  it("turns a synchronous throw of recheck into failed", async () => {
    const recheck = vi.fn((): Promise<boolean> => {
      throw new Error("boom");
    });
    const { result } = setup({ recheck });
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("failed");
    });
  });

  it("returns to idle on reset, clears lost and allows a new recheck", async () => {
    const { result, recheck } = setup();
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
    act(() => {
      result.current.reset();
    });
    expect(result.current.outcome).toBe("idle");
    expect(result.current.lost).toBe(false);
    act(() => {
      result.current.report();
    });
    await waitFor(() => {
      expect(result.current.outcome).toBe("allowed");
    });
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  it("drops a recheck that started before reset and answers after it", async () => {
    const pending = deferred();
    const { result } = setup({ recheck: () => pending.promise });
    act(() => {
      result.current.report();
    });
    act(() => {
      result.current.reset();
    });
    await act(() => {
      pending.resolve(false);
      return Promise.resolve();
    });
    expect(result.current.outcome).toBe("idle");
    expect(result.current.lost).toBe(false);
  });
});
