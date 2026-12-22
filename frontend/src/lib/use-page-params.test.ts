import { act, renderHook } from "@testing-library/react";
import { createElement, useEffect, useEffectEvent, type ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  readPageParams,
  tidyPageSearch,
  toApiRange,
  usePageParams,
  writePageParams,
  type PageParamsOptions,
  type RewriteOwnParams,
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

/** A list's own rule for these tests: `q=bad` is an invalid `q`, and `offset` is retired. */
const tidyQuery: RewriteOwnParams = (search) => {
  const own = new URLSearchParams(search);
  if (own.get("q") === "bad") own.delete("q");
  own.delete("offset");
  return own;
};

/** A rule that sets `q` to `value`, keeping its place. */
function setQuery(value: string): RewriteOwnParams {
  return (search) => {
    const own = new URLSearchParams(search);
    own.set("q", value);
    return own;
  };
}

describe("tidyPageSearch", () => {
  it("tidies the page alone when the list has no parameters of its own", () => {
    const search = new URLSearchParams("q=bad&offset=20&page=abc&limit=30");
    expect(tidyPageSearch(search).toString()).toBe("q=bad&offset=20");
  });

  it("tidies the list's own parameters and the prefixed page together", () => {
    const search = new URLSearchParams("q=bad&page=3&offset=20&mm_page=007");
    expect(tidyPageSearch(search, { prefix: "mm_", tidyOwn: tidyQuery }).toString()).toBe(
      "page=3&mm_page=7",
    );
    expect(search.toString()).toBe("q=bad&page=3&offset=20&mm_page=007");
  });
});

describe("usePageParams with the list's own parameters", () => {
  /**
   * Renders the hook at `/x?query`, recording each navigation and each
   * render's `isTidy`; `entryPage` is gone to in an effect of the first render.
   */
  function setup(
    query: string,
    options: () => PageParamsOptions = () => ({}),
    entryPage: number | null = null,
  ) {
    const visits: string[] = [];
    const tidiness: boolean[] = [];
    let lastKey = "";
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: [`/x${query}`] }, children);
    const view = renderHook(
      () => {
        const control = usePageParams(options());
        const location = useLocation();
        const navigation = useNavigationType();
        if (location.key !== lastKey) {
          lastKey = location.key;
          visits.push(`${navigation} ${location.search}`);
        }
        tidiness.push(control.isTidy);
        const goTo = useEffectEvent(control.setPage);
        useEffect(() => {
          if (entryPage !== null) goTo(entryPage);
        }, []);
        return { control, location };
      },
      { wrapper },
    );
    return { ...view, visits, tidiness };
  }

  it("tidies its own parameters and the page in one replacing write on entry", () => {
    const view = setup("?from=mail&q=bad&offset=20&page=abc&limit=30", () => ({
      tidyOwn: tidyQuery,
    }));
    expect(view.visits).toEqual([
      "POP ?from=mail&q=bad&offset=20&page=abc&limit=30",
      "REPLACE ?from=mail",
    ]);
    expect(view.tidiness[0]).toBe(false);
    expect(view.result.current.control.isTidy).toBe(true);
  });

  it("does not navigate when the URL is tidy", () => {
    const view = setup("?q=ok&limit=50&page=2", () => ({ tidyOwn: tidyQuery }));
    expect(view.visits).toEqual(["POP ?q=ok&limit=50&page=2"]);
    expect(view.tidiness).not.toContain(false);
  });

  it("writes once even when tidyOwn is a new function on every render", () => {
    const view = setup("?q=bad&page=abc", () => ({ tidyOwn: (search) => tidyQuery(search) }));
    view.rerender();
    view.rerender();
    expect(view.visits).toEqual(["POP ?q=bad&page=abc", "REPLACE "]);
  });

  it("keeps offset and every other parameter when there is no tidyOwn", () => {
    const view = setup("?offset=20&q=bad&page=abc");
    expect(view.visits).toEqual(["POP ?offset=20&q=bad&page=abc", "REPLACE ?offset=20&q=bad"]);
  });

  it("tidies prefixed parameters and leaves page and limit alone", () => {
    const view = setup("?page=abc&mm_page=abc&mm_limit=30", () => ({ prefix: "mm_" }));
    expect(view.visits).toEqual(["POP ?page=abc&mm_page=abc&mm_limit=30", "REPLACE ?page=abc"]);
  });

  it("applies writeOwn when the page or the page size changes", () => {
    const options = () => ({ tidyOwn: tidyQuery, writeOwn: setQuery("typed") });
    const view = setup("?q=ok&from=mail", options);
    act(() => {
      view.result.current.control.setPage(3);
    });
    expect(view.result.current.location.search).toBe("?q=typed&from=mail&page=3");

    const other = setup("?q=ok&page=3", options);
    act(() => {
      other.result.current.control.setLimit(50);
    });
    expect(other.visits).toEqual(["POP ?q=ok&page=3", "REPLACE ?q=typed&limit=50"]);
  });

  it("applies tidyOwn on those writes when there is no writeOwn", () => {
    // The list corrects its page in the same round as the entry tidying, so
    // the page write still starts from the untidied URL.
    const view = setup("?q=bad&from=mail&page=9", () => ({ tidyOwn: tidyQuery }), 2);
    expect(view.result.current.location.search).toBe("?from=mail&page=2");
    expect(view.visits.slice(1).join()).not.toContain("q=bad");
    expect(view.tidiness.slice(1)).not.toContain(false);
  });

  it("update uses the given rule instead of writeOwn, with the page, in one write", () => {
    const view = setup("?q=ok&from=mail&limit=50&page=3", () => ({
      tidyOwn: tidyQuery,
      writeOwn: setQuery("typed"),
    }));
    act(() => {
      view.result.current.control.update((search) => search, { page: 2 });
    });
    act(() => {
      view.result.current.control.update(setQuery("ok"), { page: 1 });
    });
    expect(view.visits).toEqual([
      "POP ?q=ok&from=mail&limit=50&page=3",
      "REPLACE ?q=ok&from=mail&limit=50&page=2",
      "REPLACE ?q=ok&from=mail&limit=50",
    ]);
  });

  it("keeps both of two updates made one render after the other", () => {
    const { result } = setup("");
    act(() => {
      result.current.control.update(setQuery("ok"), { page: 1 });
    });
    act(() => {
      result.current.control.setPage(2);
    });
    expect(result.current.location.search).toBe("?q=ok&page=2");
  });
});
