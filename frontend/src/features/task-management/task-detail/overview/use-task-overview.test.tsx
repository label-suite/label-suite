/**
 * Reading the overview (trial-rounds design D7; spec task-overview 「概覽自己
 * 載入並在資料改變後更新」). MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { getGetTaskOverviewQueryKey } from "@/api/generated/label-suite";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import {
  draftOverview,
  overviewError,
  overviewHandler,
  runningOverview,
} from "./overview-fixtures.test-helper";
import { useTaskOverview } from "./use-task-overview";

function renderRead(...answers: Parameters<typeof overviewHandler>) {
  const read = overviewHandler(...answers);
  server.use(read.handler);
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useTaskOverview(TASK_ID), { wrapper });
  const readAgain = () =>
    act(() => client.invalidateQueries({ queryKey: getGetTaskOverviewQueryKey(TASK_ID) }));
  return { ...view, requests: read.requests, readAgain };
}

describe("useTaskOverview", () => {
  it("is loading, then ready with the overview, after one request", async () => {
    const view = renderRead(draftOverview());

    expect(view.result.current).toEqual({ status: "loading", overview: null });
    await waitFor(() => {
      expect(view.result.current).toEqual({ status: "ready", overview: draftOverview() });
    });
    expect(view.requests()).toBe(1);
  });

  it.each([
    [500, "INTERNAL_ERROR", "failed"],
    [403, "CSRF_FAILED", "failed"],
    [403, "PERMISSION_DENIED", "accessLoss"],
    [404, "NOT_FOUND", "accessLoss"],
  ])("reads %i %s as %s", async (status, code, expected) => {
    const view = renderRead(overviewError(status, code));

    await waitFor(() => {
      expect(view.result.current).toEqual({ status: expected, overview: null });
    });
  });

  it("shows the new overview after it is read again", async () => {
    const view = renderRead(draftOverview(), runningOverview());
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await view.readAgain();

    await waitFor(() => {
      expect(view.result.current.overview).toEqual(runningOverview());
    });
  });

  it("keeps the last overview when reading again fails", async () => {
    const view = renderRead(draftOverview(), overviewError(500, "INTERNAL_ERROR"));
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await view.readAgain();

    expect(view.requests()).toBe(2);
    expect(view.result.current).toEqual({ status: "ready", overview: draftOverview() });
  });

  it("gives up the last overview when reading again finds the permission gone", async () => {
    const view = renderRead(draftOverview(), overviewError(403, "PERMISSION_DENIED"));
    await waitFor(() => {
      expect(view.result.current.status).toBe("ready");
    });

    await view.readAgain();

    await waitFor(() => {
      expect(view.result.current).toEqual({ status: "accessLoss", overview: null });
    });
  });
});
