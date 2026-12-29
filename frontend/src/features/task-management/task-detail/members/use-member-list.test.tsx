/**
 * Reading member management (spec task-members 「成員管理的載入中、載入失敗與
 * 沒有未儲存變更」「成員清單的頁碼記在網址的 mm_page 與 mm_limit」): loading,
 * ready, the tab's own failure, a lost permission, and a page past the last.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { TASK_ID } from "../task-detail-fixtures.test-helper";
import {
  envelope,
  leaderRow,
  memberError,
  memberUrl,
  overviewData,
} from "./member-fixtures.test-helper";
import { useMemberList } from "./use-member-list";
import { useMemberListParams } from "./use-member-list-params";

function setup(url: string) {
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, { initialEntries: [url] }, children),
    );
  return renderHook(
    () => {
      const pages = useMemberListParams();
      return { pages, read: useMemberList(TASK_ID, pages), location: useLocation() };
    },
    { wrapper },
  );
}

const BASE = `/task-management/task-detail?task_id=${TASK_ID}&tab=member-management`;

describe("useMemberList", () => {
  it("is loading first and then ready with the overview", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () =>
        HttpResponse.json(envelope(overviewData([leaderRow()]))),
      ),
    );
    const { result } = setup(BASE);
    expect(result.current.read.status).toBe("loading");

    await waitFor(() => {
      expect(result.current.read.status).toBe("ready");
    });
    expect(result.current.read.overview?.members.total).toBe(1);
  });

  it("asks the page's range", async () => {
    const asked: string[] = [];
    server.use(
      http.get(memberUrl("task-member-overview"), ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json(envelope(overviewData([leaderRow()], {}, 30)));
      }),
    );
    const { result } = setup(`${BASE}&mm_page=2`);

    await waitFor(() => {
      expect(result.current.read.status).toBe("ready");
    });
    expect(asked[0]).toBe("?limit=20&offset=20");
  });

  it("fails on its own for a 500", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () => memberError(500, "INTERNAL_ERROR")),
    );
    const { result } = setup(BASE);

    await waitFor(() => {
      expect(result.current.read.status).toBe("failed");
    });
  });

  it.each([
    [403, "PERMISSION_DENIED"],
    [404, "NOT_FOUND"],
  ])("hands %d %s to the page", async (status, code) => {
    server.use(http.get(memberUrl("task-member-overview"), () => memberError(status, code)));
    const { result } = setup(BASE);

    await waitFor(() => {
      expect(result.current.read.status).toBe("accessLoss");
    });
  });

  it("replaces mm_page=9 away when the list has 3 rows (S71)", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () =>
        HttpResponse.json(envelope(overviewData([leaderRow()], {}, 3))),
      ),
    );
    const { result } = setup(`${BASE}&mm_page=9`);

    await waitFor(() => {
      expect(result.current.location.search).toBe(`?task_id=${TASK_ID}&tab=member-management`);
    });
  });

  it.each([
    ["", null],
    ["&mm_sort=name.desc", "name.desc"],
    ["&mm_sort=review_load.asc", "review_load.asc"],
    ["&mm_sort=last_active.desc", "last_active.desc"],
    ["&mm_sort=joined_at.asc", null],
    ["&mm_sort=status.asc", null],
  ])("sends the order of %j only when it is valid and not the default", async (query, sent) => {
    const asked: (string | null)[] = [];
    server.use(
      http.get(memberUrl("task-member-overview"), ({ request }) => {
        asked.push(new URL(request.url).searchParams.get("sort"));
        return HttpResponse.json(envelope(overviewData()));
      }),
    );
    const { result } = setup(`${BASE}${query}`);

    await waitFor(() => {
      expect(result.current.read.status).toBe("ready");
    });
    expect(asked).toEqual([sent]);
  });

  it("keeps the old rows until the new order answers", async () => {
    let answer: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(memberUrl("task-member-overview"), async ({ request }) => {
        const sorted = new URL(request.url).searchParams.has("sort");
        if (sorted) await slow;
        const name = sorted ? "新的" : "舊的";
        return HttpResponse.json(envelope(overviewData([leaderRow({ name })])));
      }),
    );
    const { result } = setup(BASE);
    await waitFor(() => {
      expect(result.current.read.status).toBe("ready");
    });

    act(() => {
      result.current.pages.setSort({ column: "name", direction: "asc" });
    });

    const shown = () => result.current.read.overview?.members.items.map((row) => row.name);
    expect(result.current.read).toMatchObject({ status: "ready", paging: true });
    expect(shown()).toEqual(["舊的"]);
    answer();
    await waitFor(() => {
      expect(shown()).toEqual(["新的"]);
    });
    expect(result.current.read.paging).toBe(false);
  });
});
