/**
 * The member list's URL page parameters (spec task-members 「成員清單的頁碼記在
 * 網址的 mm_page 與 mm_limit」; S71): invalid values and a page past the last
 * are replaced away, a page-size change goes back to the first page, and
 * every other parameter stays.
 */
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { describe, expect, it } from "vitest";

import { useMemberListParams } from "./use-member-list-params";

const BASE = "/task-management/task-detail?task_id=T&tab=member-management";

function setup(url: string) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(MemoryRouter, { initialEntries: [url] }, children);
  return renderHook(
    () => ({
      pages: useMemberListParams(),
      location: useLocation(),
      navigation: useNavigationType(),
    }),
    { wrapper },
  );
}

describe("useMemberListParams", () => {
  it("reads mm_page and mm_limit into the API range", () => {
    const { result } = setup(`${BASE}&mm_page=2&mm_limit=50`);
    expect(result.current.pages.params).toEqual({ page: 2, limit: 50 });
    expect(result.current.pages.range).toEqual({ limit: 50, offset: 50 });
  });

  it("replaces mm_limit=30 away and reads 20 rows", () => {
    const { result } = setup(`${BASE}&mm_limit=30`);
    expect(result.current.location.search).toBe("?task_id=T&tab=member-management");
    expect(result.current.pages.params.limit).toBe(20);
    expect(result.current.navigation).toBe("REPLACE");
  });

  it("replaces mm_page=abc away", () => {
    const { result } = setup(`${BASE}&mm_page=abc&section=review`);
    expect(result.current.location.search).toBe("?task_id=T&tab=member-management&section=review");
  });

  it("tidies only its own page parameters: offset and every other parameter stay", () => {
    const { result } = setup(`${BASE}&offset=20&mm_page=abc&mm_limit=30&page=abc`);
    expect(result.current.location.search).toBe(
      "?task_id=T&tab=member-management&offset=20&page=abc",
    );
    expect(result.current.navigation).toBe("REPLACE");
  });

  it("replaces a page past the last one away once the total is known (S71)", () => {
    const { result } = setup(`${BASE}&mm_page=9`);
    expect(result.current.pages.params.page).toBe(9);

    act(() => {
      result.current.pages.fitTotal(3);
    });

    expect(result.current.location.search).toBe("?task_id=T&tab=member-management");
    expect(result.current.navigation).toBe("REPLACE");
    expect(result.current.pages.range.offset).toBe(0);
  });

  it("keeps a page that exists", () => {
    const { result } = setup(`${BASE}&mm_page=2`);
    act(() => {
      result.current.pages.fitTotal(25);
    });
    expect(result.current.location.search).toBe("?task_id=T&tab=member-management&mm_page=2");
  });

  it("goes back to the first page on a page-size change, keeping other parameters", () => {
    const { result } = setup(`${BASE}&mm_page=2&page=3`);
    act(() => {
      result.current.pages.setLimit(50);
    });
    expect(result.current.location.search).toBe(
      "?task_id=T&tab=member-management&page=3&mm_limit=50",
    );
    expect(result.current.navigation).toBe("REPLACE");
  });
});
