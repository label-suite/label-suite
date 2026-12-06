/**
 * The list parameters in the URL (user-management ui-design §URL 狀態; UXC-11):
 * q, role, status, limit and offset, read with fallbacks and written back by
 * replacing the history entry, defaults left out.
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { readUserListParams, useUserListParams } from "./use-user-list-params";

describe("readUserListParams", () => {
  it("uses the defaults for an empty query", () => {
    expect(readUserListParams(new URLSearchParams())).toEqual({
      q: "",
      role: null,
      status: null,
      limit: 20,
      offset: 0,
    });
  });

  it("reads every known value, the status as the API spells it", () => {
    expect(
      readUserListParams(
        new URLSearchParams("q=%20lin%20&role=super_admin&status=inactive&limit=50&offset=50"),
      ),
    ).toEqual({ q: "lin", role: "super_admin", status: "inactive", limit: 50, offset: 50 });
  });

  it("reads the deleted status filter (spec 06-01 §帳號列表, S82)", () => {
    expect(readUserListParams(new URLSearchParams("status=deleted"))).toMatchObject({
      status: "deleted",
    });
  });

  it.each([
    ["role=annotator", { role: null }],
    ["status=disabled", { status: null }],
    ["limit=500", { limit: 20 }],
    ["limit=abc", { limit: 20 }],
    ["offset=-20", { offset: 0 }],
    ["offset=1.5", { offset: 0 }],
  ])("treats %s as not set", (query, expected) => {
    expect(readUserListParams(new URLSearchParams(query))).toMatchObject(expected);
  });
});

/** Renders the hook at `url` and reports the location after each change. */
function renderAt(url: string) {
  let location = "";
  let navigation = "";
  function Probe({ children }: { children: ReactNode }) {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    navigation = useNavigationType();
    return children;
  }
  const result = renderHook(() => useUserListParams(), {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={[url]}>
        <Probe>{children}</Probe>
      </MemoryRouter>
    ),
  });
  return { ...result, location: () => location, navigation: () => navigation };
}

describe("useUserListParams", () => {
  it("[06-01-S14] moves to a page by offset and keeps the keyword and filters", () => {
    const view = renderAt("/admin/user-management?q=lin&role=user");

    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.location()).toBe("/admin/user-management?q=lin&role=user&offset=20");
    expect(view.result.current.page).toBe(2);
  });

  it("[06-01-S15] changes the page size, back to the first page, filters kept", () => {
    const view = renderAt("/admin/user-management?status=inactive&offset=40");

    act(() => {
      view.result.current.setLimit(50);
    });

    expect(view.location()).toBe("/admin/user-management?status=inactive&limit=50");
  });

  it("drops the offset when the keyword or a filter changes", () => {
    const view = renderAt("/admin/user-management?offset=20");

    act(() => {
      view.result.current.setQuery("Mei");
    });
    expect(view.location()).toBe("/admin/user-management?q=Mei");

    act(() => {
      view.result.current.setPage(3);
    });
    act(() => {
      view.result.current.setStatus("inactive");
    });
    expect(view.location()).toBe("/admin/user-management?q=Mei&status=inactive");
  });

  it("[06-01-S11] clears the keyword, the filters and the offset, and keeps the page size", () => {
    const view = renderAt("/admin/user-management?q=x&role=user&status=active&limit=50&offset=50");
    expect(view.result.current.hasFilters).toBe(true);

    act(() => {
      view.result.current.clearFilters();
    });

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(view.result.current.hasFilters).toBe(false);
  });

  it("replaces the history entry instead of adding one", () => {
    const view = renderAt("/admin/user-management");

    act(() => {
      view.result.current.setRole("super_admin");
    });

    expect(view.location()).toBe("/admin/user-management?role=super_admin");
    expect(view.navigation()).toBe("REPLACE");
  });
});
