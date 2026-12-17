import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  readPageParams,
  toApiRange,
  usePageParams,
  writePageParams,
} from "./use-page-params";

function read(query: string) {
  return readPageParams(new URLSearchParams(query));
}

function write(query: string, page: number, limit: 20 | 50 | 100 = 20): string {
  return writePageParams(new URLSearchParams(query), { page, limit }).toString();
}

describe("constants", () => {
  it("offers 20, 50 and 100 rows with 20 as the default", () => {
    expect(PAGE_SIZES).toEqual([20, 50, 100]);
    expect(DEFAULT_PAGE_SIZE).toBe(20);
  });
});

describe("readPageParams", () => {
  it("reads the first page of 20 rows when nothing is set", () => {
    expect(read("")).toEqual({ page: 1, limit: 20 });
  });

  it.each(["30", "0", ""])("treats limit=%j as 20", (value) => {
    expect(read(`limit=${value}`).limit).toBe(20);
  });

  it.each(["50", "100"])("keeps limit=%s", (value) => {
    expect(read(`limit=${value}`).limit).toBe(Number(value));
  });

  it.each(["0", "-2", "1.5", "abc", "", "99999999999999999999"])(
    "treats page=%j as the first page",
    (value) => {
      expect(read(`page=${value}`).page).toBe(1);
    },
  );

  it("reads a leading-zero page as its number", () => {
    expect(read("page=007").page).toBe(7);
  });

  it("does not read offset", () => {
    expect(read("offset=40")).toEqual({ page: 1, limit: 20 });
  });
});

describe("writePageParams", () => {
  it("leaves out the defaults", () => {
    expect(write("page=3&limit=50", 1, 20)).toBe("");
  });

  it("writes non-default values", () => {
    expect(write("", 3)).toBe("page=3");
    expect(write("", 2, 50)).toBe("limit=50&page=2");
  });

  it("tidies a leading-zero page to its number", () => {
    expect(write("page=007", 7)).toBe("page=7");
  });

  it("keeps unknown parameters in place and in order", () => {
    expect(write("status=draft&from=mail&page=abc", 1)).toBe("status=draft&from=mail");
    expect(write("status=draft&from=mail", 2)).toBe("status=draft&from=mail&page=2");
    expect(write("a=1&page=2&b=2", 3)).toBe("a=1&page=3&b=2");
  });

  it("collapses repeated page and limit into one", () => {
    expect(write("status=draft&page=2&page=3", 4)).toBe("status=draft&page=4");
    expect(write("limit=50&limit=100&page=2", 2, 100)).toBe("limit=100&page=2");
  });

  it("leaves a page-tidy URL untouched when nothing changes", () => {
    expect(write("page=2&limit=50", 2, 50)).toBe("page=2&limit=50");
  });

  it("does not change the input", () => {
    const base = new URLSearchParams("page=2");
    writePageParams(base, { page: 5, limit: 20 });
    expect(base.toString()).toBe("page=2");
  });

  it("does not touch offset", () => {
    expect(write("offset=20", 2)).toBe("offset=20&page=2");
  });
});

describe("toApiRange", () => {
  it("is offset 0 on the first page", () => {
    expect(toApiRange({ page: 1, limit: 100 })).toEqual({ limit: 100, offset: 0 });
  });

  it("is (page - 1) * limit", () => {
    expect(toApiRange({ page: 3, limit: 20 })).toEqual({ limit: 20, offset: 40 });
    expect(toApiRange({ page: 7, limit: 20 })).toEqual({ limit: 20, offset: 120 });
  });
});

describe("usePageParams", () => {
  function setup(initial: string) {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: [initial] }, children);
    return renderHook(
      () => ({
        control: usePageParams(),
        location: useLocation(),
        navigation: useNavigationType(),
      }),
      { wrapper },
    );
  }

  it("reads page and limit and exposes the API range", () => {
    const { result } = setup("/x?page=3&limit=50&q=a");
    expect(result.current.control.params).toEqual({ page: 3, limit: 50 });
    expect(result.current.control.range).toEqual({ limit: 50, offset: 100 });
  });

  it("changes the page and keeps unknown parameters", () => {
    const { result } = setup("/x?q=a");
    act(() => {
      result.current.control.setPage(2);
    });
    expect(result.current.location.search).toBe("?q=a&page=2");
  });

  it("never goes below the first page", () => {
    const { result } = setup("/x?page=3");
    act(() => {
      result.current.control.setPage(-4);
    });
    expect(result.current.location.search).toBe("");
  });

  it("goes back to the first page when the page size changes", () => {
    const { result } = setup("/x?page=3");
    act(() => {
      result.current.control.setLimit(50);
    });
    expect(result.current.location.search).toBe("?limit=50");
  });

  it("replaces the history entry instead of adding one", () => {
    const { result } = setup("/x");
    act(() => {
      result.current.control.setPage(2);
    });
    expect(result.current.navigation).toBe("REPLACE");
  });
});

describe("prefixed page parameters", () => {
  const prefix = "mm_";

  function setup(initial: string) {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: [initial] }, children);
    return renderHook(
      () => ({
        control: usePageParams({ prefix }),
        location: useLocation(),
        navigation: useNavigationType(),
      }),
      { wrapper },
    );
  }

  it("reads mm_page and mm_limit and ignores page and limit", () => {
    const search = new URLSearchParams("page=3&limit=50&mm_page=2&mm_limit=100");
    expect(readPageParams(search, prefix)).toEqual({ page: 2, limit: 100 });
  });

  it("writes mm_page and mm_limit and never page, limit or offset", () => {
    const written = writePageParams(new URLSearchParams(""), { page: 2, limit: 50 }, prefix);
    expect(written.toString()).toBe("mm_limit=50&mm_page=2");
  });

  it("tidies mm_page=abc&mm_limit=30 away to the first page of 20 rows", () => {
    const search = new URLSearchParams("mm_page=abc&mm_limit=30");
    const params = readPageParams(search, prefix);
    expect(params).toEqual({ page: 1, limit: 20 });
    expect(writePageParams(search, params, prefix).toString()).toBe("");
  });

  it("keeps page, section, task_id and tab when it writes", () => {
    const base = new URLSearchParams("task_id=T&tab=member-management&page=3&section=review");
    expect(writePageParams(base, { page: 2, limit: 20 }, prefix).toString()).toBe(
      "task_id=T&tab=member-management&page=3&section=review&mm_page=2",
    );
  });

  it("goes to page 2 and then drops mm_page when the page size changes", () => {
    const { result } = setup("/x?task_id=T&page=3");
    act(() => {
      result.current.control.setPage(2);
    });
    expect(result.current.location.search).toBe("?task_id=T&page=3&mm_page=2");
    act(() => {
      result.current.control.setLimit(50);
    });
    expect(result.current.location.search).toBe("?task_id=T&page=3&mm_limit=50");
    expect(result.current.navigation).toBe("REPLACE");
  });

  it("converts to the same API range", () => {
    const { result } = setup("/x?mm_page=3&mm_limit=50");
    expect(result.current.control.range).toEqual(toApiRange({ page: 3, limit: 50 }));
    expect(result.current.control.range).toEqual({ limit: 50, offset: 100 });
  });
});
