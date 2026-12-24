/**
 * Searching platform members (spec task-members 「搜尋平台成員的畫面」; ui-design
 * §資料來源「搜尋平台成員」): nothing is sent below two characters, the typing
 * pauses 300 ms first, a role change asks again, the last request is cancelled
 * and the keyword never reaches the URL.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";
import { SESSION_REFRESH_URL, sessionCreatedResponse } from "@/test/session-fixtures";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import { envelope, memberError, memberUrl, searchItem } from "./member-fixtures.test-helper";
import { useMemberSearch } from "./use-member-search";

interface Asked {
  keyword: string | null;
  taskRole: string | null;
  signal: AbortSignal;
}

function handler(
  answer: (asked: Asked) => Promise<Response> | Response = () =>
    HttpResponse.json(envelope({ items: [searchItem()] })),
): Asked[] {
  const asked: Asked[] = [];
  server.use(
    http.get(memberUrl("task-member-search"), ({ request }) => {
      const url = new URL(request.url);
      const entry = {
        keyword: url.searchParams.get("keyword"),
        taskRole: url.searchParams.get("taskRole"),
        signal: request.signal,
      };
      asked.push(entry);
      return answer(entry);
    }),
  );
  return asked;
}

function setup() {
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, { initialEntries: ["/x?tab=member-management"] }, children),
    );
  return renderHook(() => ({ search: useMemberSearch(TASK_ID, 2), location: useLocation() }), {
    wrapper,
  });
}

describe("useMemberSearch", () => {
  it("shows the hint and sends nothing until two characters", async () => {
    const asked = handler();
    const { result } = setup();
    expect(result.current.search.state).toEqual({ kind: "hint" });

    act(() => {
      result.current.search.setKeyword(" 小 ");
    });
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(result.current.search.state).toEqual({ kind: "hint" });
    expect(asked).toEqual([]);
  });

  it("waits for the pause and sends the trimmed keyword once", async () => {
    const asked = handler();
    const { result } = setup();

    act(() => {
      result.current.search.setKeyword("小");
    });
    act(() => {
      result.current.search.setKeyword("小明 ");
    });
    expect(result.current.search.state).toEqual({ kind: "loading" });
    expect(asked).toEqual([]);

    await waitFor(() => {
      expect(result.current.search.state.kind).toBe("results");
    });
    expect(asked.map((entry) => [entry.keyword, entry.taskRole])).toEqual([["小明", "annotator"]]);
    expect(result.current.location.search).toBe("?tab=member-management");
  });

  it("asks again with the new role and cancels the request still out", async () => {
    let release: () => void = () => undefined;
    const asked = handler(async (entry) => {
      if (entry.taskRole === "annotator") {
        await new Promise<void>((resolve) => {
          release = resolve;
          entry.signal.addEventListener("abort", () => {
            resolve();
          });
        });
      }
      return HttpResponse.json(envelope({ items: [] }));
    });
    const { result } = setup();
    act(() => {
      result.current.search.setKeyword("小明");
    });
    await waitFor(() => {
      expect(asked).toHaveLength(1);
    });

    act(() => {
      result.current.search.setRole("reviewer");
    });

    await waitFor(() => {
      expect(result.current.search.state).toEqual({ kind: "empty" });
    });
    expect(asked.map((entry) => entry.taskRole)).toEqual(["annotator", "reviewer"]);
    expect(asked[0]?.signal.aborted).toBe(true);
    release();
  });

  it("fails on its own and reads again on retry", async () => {
    let count = 0;
    handler(() => {
      count += 1;
      return count === 1
        ? memberError(500, "INTERNAL_ERROR")
        : HttpResponse.json(envelope({ items: [searchItem()] }));
    });
    const { result } = setup();
    act(() => {
      result.current.search.setKeyword("小明");
    });
    await waitFor(() => {
      expect(result.current.search.state).toEqual({ kind: "failed" });
    });

    act(() => {
      result.current.search.retry();
    });

    await waitFor(() => {
      expect(result.current.search.state.kind).toBe("results");
    });
  });

  it("fails, and can be sent again, on a 401 while the sign-in is still good", async () => {
    server.use(http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()));
    handler(() => memberError(401, "AUTH_REQUIRED"));
    const { result } = setup();
    act(() => {
      result.current.search.setKeyword("小明");
    });

    await waitFor(() => {
      expect(result.current.search.state).toEqual({ kind: "failed" });
    });
  });

  it("hands a lost permission to the page", async () => {
    handler(() => memberError(403, "PERMISSION_DENIED"));
    const { result } = setup();
    act(() => {
      result.current.search.setKeyword("小明");
    });

    await waitFor(() => {
      expect(result.current.search.state).toEqual({ kind: "accessLoss" });
    });
  });
});
