/**
 * The list's status, search and page in the address (annotator-list-view
 * ui-design §頁面與路由, §邊打邊搜; specs annotation-navigation, annotation-list
 * 「標記員可以篩選與搜尋清單」, page-url-params). The box itself is proven in
 * lib/use-keyword-box.test.ts.
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SEARCH_DELAY_MS } from "@/lib/use-keyword-box";

import { TASK_ID } from "./annotation-fixtures.test-helper";
import { useAnnotationListParams } from "./use-annotation-list-params";

const LIST = `/annotation/annotation-list?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Renders the hook at `query` after the list's own address and notes every address it was at. */
function renderAt(query = "") {
  const visits: string[] = [];
  let lastKey = "";
  function Probe({ children }: { children: ReactNode }) {
    const { key, pathname, search } = useLocation();
    const navigation = useNavigationType();
    if (key !== lastKey) {
      lastKey = key;
      visits.push(`${navigation} ${decodeURIComponent(`${pathname}${search}`.replace(LIST, ""))}`);
    }
    return children;
  }
  const { result } = renderHook(() => useAnnotationListParams(), {
    wrapper: ({ children }) => (
      <MemoryRouter useTransitions={false} initialEntries={[`${LIST}${query}`]}>
        <Probe>{children}</Probe>
      </MemoryRouter>
    ),
  });
  return {
    now: () => result.current,
    visits,
    do: (step: (params: ReturnType<typeof useAnnotationListParams>) => void) => {
      act(() => {
        step(result.current);
      });
    },
    pause: (ms = SEARCH_DELAY_MS) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
  };
}

describe("useAnnotationListParams", () => {
  it("applies a status at once, from the first page, and keeps the page size", () => {
    const list = renderAt("&limit=50&page=3");
    list.do((params) => {
      params.setStatus("saved");
    });
    expect(list.visits).toEqual(["POP &limit=50&page=3", "REPLACE &limit=50&status=saved"]);
    expect(list.now()).toMatchObject({ status: "saved", showClear: true });
    list.do((params) => {
      params.setStatus(null);
    });
    expect(list.visits.at(-1)).toBe("REPLACE &limit=50");
    expect(list.now()).toMatchObject({ status: null, showClear: false });
  });

  it("applies the search after the pause, without the blanks around it, from the first page", () => {
    const list = renderAt("&page=3");
    list.do((params) => {
      params.setText(" 湯頭 ");
    });
    list.pause(SEARCH_DELAY_MS - 1);
    expect(list.visits).toEqual(["POP &page=3"]);
    expect(list.now().showClear).toBe(true);
    list.pause(1);
    expect(list.visits).toEqual(["POP &page=3", "REPLACE &q=湯頭"]);
    expect(list.now().text).toBe(" 湯頭 ");
  });

  it("takes only blanks as no search", () => {
    const list = renderAt();
    list.do((params) => {
      params.setText("   ");
    });
    list.pause();
    expect(list.visits).toEqual(["POP "]);
    expect(list.now().showClear).toBe(false);
  });

  it("takes the waiting text along with a status, a page and a page size, in one write each", () => {
    const list = renderAt();
    list.do((params) => {
      params.setText("a");
    });
    list.do((params) => {
      params.setStatus("pending");
    });
    list.do((params) => {
      params.setText("ab");
    });
    list.do((params) => {
      params.page.setPage(2);
    });
    list.do((params) => {
      params.setText("abc");
    });
    list.do((params) => {
      params.page.setLimit(50);
    });
    list.pause();
    expect(list.visits).toEqual([
      "POP ",
      "REPLACE &status=pending&q=a",
      "REPLACE &status=pending&q=ab&page=2",
      "REPLACE &status=pending&q=abc&limit=50",
    ]);
  });

  it("清除篩選: clears the status, the search and what still waits, and writes nothing back", () => {
    const list = renderAt("&status=saved&q=old&limit=50&page=2");
    list.do((params) => {
      params.setText("older");
    });
    list.do((params) => {
      params.clearFilters();
    });
    expect(list.now()).toMatchObject({ text: "", status: null, showClear: false });
    list.pause(SEARCH_DELAY_MS * 3);
    expect(list.visits).toEqual(["POP &status=saved&q=old&limit=50&page=2", "REPLACE &limit=50"]);
  });

  it("goes back to the first page with the search the address has, not the one still waiting", () => {
    const list = renderAt("&q=old&page=9");
    list.do((params) => {
      params.setText("new");
    });
    list.do((params) => {
      params.correctOverflow();
    });
    expect(list.visits.at(-1)).toBe("REPLACE &q=old");
    expect(list.now().text).toBe("new");
  });

  it("a search in the address that is too long is taken off, the box is empty", () => {
    const list = renderAt(`&status=saved&q=${"a".repeat(201)}&limit=50`);
    expect(list.now()).toMatchObject({ text: "", status: "saved" });
    expect(list.visits.at(-1)).toBe("REPLACE &status=saved&limit=50");
    list.pause();
    expect(list.visits).toHaveLength(2);
  });

  it("選字途中不寫進網址, 鍵盤一直不選定的英文字照樣寫進網址", () => {
    const list = renderAt("&q=old");
    list.do(({ composition }) => {
      composition.onCompositionStart();
    });
    list.do(({ composition, setText }) => {
      composition.onCompositionUpdate({ data: "ㄊㄞ" });
      setText("oldㄊㄞ");
    });
    list.pause(SEARCH_DELAY_MS * 2);
    expect(list.visits).toHaveLength(1);
    list.do(({ composition }) => {
      composition.onCompositionEnd({ currentTarget: { value: "old台" } });
    });
    list.pause();
    list.do(({ composition }) => {
      composition.onCompositionStart();
    });
    list.do(({ composition, setText }) => {
      composition.onCompositionUpdate({ data: "apple" });
      setText("old台apple");
    });
    list.pause();
    expect(list.visits.slice(1)).toEqual(["REPLACE &q=old台", "REPLACE &q=old台apple"]);
  });
});
