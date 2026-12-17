/**
 * The two cells' read and its retry (task-members-settings design D22): the
 * retry hands back the read again, so the page's focus waits for its end.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { DASHBOARD_ENTRY_ACCESS_URL, dashboardEntryAccessBody } from "@/test/dashboard-fixtures";
import { server } from "@/test/msw-server";
import { profileErrorResponse } from "@/test/profile-fixtures";

import { useDashboardEntryAccess } from "./use-dashboard-entry-access";

function setup() {
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useDashboardEntryAccess("owner-1", true), { wrapper });
}

describe("useDashboardEntryAccess", () => {
  it("returns the read again from retry, settled only once it answered", async () => {
    let failing = true;
    let release: () => void = () => undefined;
    server.use(
      http.get(DASHBOARD_ENTRY_ACCESS_URL, async () => {
        if (failing) return profileErrorResponse("DATABASE_UNAVAILABLE", 503);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return HttpResponse.json(dashboardEntryAccessBody());
      }),
    );
    const { result } = setup();
    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });
    const state = result.current;
    if (state.status !== "error") throw new Error("not failed");
    failing = false;

    let settled = false;
    const again = state.retry();
    expect(again).toBeInstanceOf(Promise);
    void Promise.resolve(again).then(() => {
      settled = true;
    });
    await waitFor(() => {
      expect(result.current.status).toBe("loading");
    });
    expect(settled).toBe(false);

    release();
    await waitFor(() => {
      expect(settled).toBe(true);
    });
    expect(result.current.status).toBe("ready");
  });
});
