import {
  QueryClientProvider,
  onlineManager,
  useMutation,
  useQuery,
  type QueryClient,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";

import { isAuthError } from "@/api/api-error";
import type { ErrorResponse, HealthDataResponse } from "@/api/generated/label-suite.schemas";
import { apiFetch } from "@/api/mutator";
import {
  HEALTH_URL,
  TEST_API_BASE_URL,
  errorBody,
  healthOkHandler,
} from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";

import { createQueryClient } from "./query-client";

/** Answers the health check with `body` and `status`, counting the requests. */
function countHealthRequests(status: number, body: ErrorResponse): { count: () => number } {
  let requests = 0;
  server.use(
    http.get(HEALTH_URL, () => {
      requests += 1;
      return HttpResponse.json(body, { status });
    }),
  );
  return { count: () => requests };
}

/**
 * 401 and 403 error codes are defined by 01-01 and are not in the backend
 * contract yet; these placeholder codes only make the envelopes complete.
 * The tests depend on the status, not the code.
 */
function authEnvelope(status: 401 | 403): ErrorResponse {
  return {
    ...errorBody({ code: "INTERNAL_ERROR" }),
    code: status === 401 ? "TEST_PLACEHOLDER_401" : "TEST_PLACEHOLDER_403",
    message: "placeholder",
  };
}

/** Counts, from now on, every health check request MSW sees start. */
function countStartedHealthRequests(): { count: () => number } {
  let started = 0;
  server.events.on("request:start", ({ request }) => {
    if (request.method === "GET" && new URL(request.url).pathname === "/api/v1/health") {
      started += 1;
    }
  });
  return { count: () => started };
}

/** Lets a macrotask pass, so a read an event started would have begun. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

/** The window regaining focus as TanStack Query hears it: `visibilitychange` on `window`. */
function focusWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
}

/** The connection going away and coming back: `offline`, then `online`, on `window`. */
function reconnect(): void {
  act(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
}

afterEach(() => {
  server.events.removeAllListeners();
  // onlineManager is a module-level singleton: the next test starts online.
  onlineManager.setOnline(true);
});

/** Reads the health check through `client`, a fresh one with the app's defaults unless given. */
function renderHealthQuery(client: QueryClient = createQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return renderHook(
    () =>
      useQuery({
        queryKey: ["health"],
        queryFn: ({ signal }) =>
          apiFetch<HealthDataResponse>({ url: "/api/v1/health", method: "GET", signal }),
      }),
    { wrapper },
  );
}

describe("createQueryClient", () => {
  it("does not retry a query after a server error", async () => {
    const requests = countHealthRequests(500, errorBody({ code: "INTERNAL_ERROR" }));

    const { result } = renderHealthQuery();

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(requests.count()).toBe(1);
  });

  it("does not resend a failed write", async () => {
    let requests = 0;
    server.use(
      http.post(`${TEST_API_BASE_URL}/api/v1/echo`, () => {
        requests += 1;
        return HttpResponse.json(errorBody({ code: "DATABASE_UNAVAILABLE" }), { status: 503 });
      }),
    );
    const client = createQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(
      () =>
        useMutation({
          mutationFn: (name: string) =>
            apiFetch<undefined>({ url: "/api/v1/echo", method: "POST", data: { name } }),
        }),
      { wrapper },
    );

    result.current.mutate("a");

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(requests).toBe(1);
  });

  it("does not retry after a 401 and reports it as an auth error", async () => {
    const requests = countHealthRequests(401, authEnvelope(401));

    const { result } = renderHealthQuery();

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(requests.count()).toBe(1);
    expect(isAuthError(result.current.error)).toBe(true);
  });

  it("does not treat a 403 as an auth error and does not retry it", async () => {
    const requests = countHealthRequests(403, authEnvelope(403));

    const { result } = renderHealthQuery();

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(requests.count()).toBe(1);
    expect(isAuthError(result.current.error)).toBe(false);
  });

  it("keeps the other TanStack Query defaults", () => {
    const defaults = createQueryClient().getDefaultOptions();

    expect(defaults).toEqual({
      queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      mutations: { retry: false },
    });
  });
});

describe("createQueryClient: when a query reads again", () => {
  it("視窗回焦時不重讀: the window regaining focus sends no second request", async () => {
    server.use(healthOkHandler());
    const requests = countStartedHealthRequests();
    const { result } = renderHealthQuery();
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    focusWindow();
    await settle();

    expect(requests.count()).toBe(1);
  });

  it("恢復連線時不重讀: going offline and back online sends no second request", async () => {
    server.use(healthOkHandler());
    const requests = countStartedHealthRequests();
    const { result } = renderHealthQuery();
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    reconnect();
    await settle();

    expect(requests.count()).toBe(1);
  });

  it("重新掛載時照常重讀: mounting again over the same cache reads again, twice in all", async () => {
    server.use(healthOkHandler());
    const requests = countStartedHealthRequests();
    const client = createQueryClient();
    const first = renderHealthQuery(client);
    await waitFor(() => {
      expect(first.result.current.isSuccess).toBe(true);
    });
    first.unmount();

    const second = renderHealthQuery(client);

    await waitFor(() => {
      expect(requests.count()).toBe(2);
    });
    await waitFor(() => {
      expect(second.result.current.isFetching).toBe(false);
    });
    await settle();
    expect(requests.count()).toBe(2);
  });

  it("離線時發起的讀取在恢復連線時送出一次: a read started offline goes out once when back online", async () => {
    server.use(healthOkHandler());
    const requests = countStartedHealthRequests();
    const client = createQueryClient();
    // The app is already up, listening for the connection, when it goes away.
    client.mount();
    onTestFinished(() => {
      client.unmount();
    });
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    const { result } = renderHealthQuery(client);
    await settle();

    expect(requests.count()).toBe(0);
    expect(result.current.fetchStatus).toBe("paused");

    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    await settle();
    expect(requests.count()).toBe(1);
  });
});
