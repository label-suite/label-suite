/**
 * The task list's conditions in the URL (task-list design decision 8; ui-design
 * §網址上的查詢條件, §網址與 API 參數的換算): six parameters read with
 * fallbacks, the URL tidied by replacing the history entry, and every change
 * written the same way.
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  SEARCH_DELAY_MS,
  readTaskListParams,
  tidyTaskListSearch,
  toListTasksParams,
  useTaskListParams,
} from "./use-task-list-params";

const KEYS = ["single_label", "entity_recognition", "relation_identification"];
const LIST = "/task-management/task-list";

afterEach(async () => {
  vi.useRealTimers();
  await changeInterfaceLanguage("zh-TW");
});

describe("readTaskListParams", () => {
  it("uses the defaults for an empty query", () => {
    expect(readTaskListParams(new URLSearchParams(), KEYS)).toEqual({
      keyword: "",
      outputType: null,
      runStage: null,
      status: null,
      sort: { column: "updated_at", direction: "desc" },
      limit: 20,
      page: 1,
    });
  });

  it("reads every known value", () => {
    expect(
      readTaskListParams(
        new URLSearchParams(
          "keyword=%20情緒%20&output_type=entity_recognition&run_stage=official_run&status=draft&sort=task_name.desc&limit=50&page=3",
        ),
        KEYS,
      ),
    ).toEqual({
      keyword: "情緒",
      outputType: "entity_recognition",
      runStage: "official_run",
      status: "draft",
      sort: { column: "task_name", direction: "desc" },
      limit: 50,
      page: 3,
    });
  });

  it.each([
    ["limit=30", { limit: 20 }],
    ["status=archived", { status: null }],
    ["run_stage=none", { runStage: null }],
    ["page=abc", { page: 1 }],
    ["page=0", { page: 1 }],
    ["page=-2", { page: 1 }],
    ["page=1.5", { page: 1 }],
    ["output_type=unknown_type", { outputType: null }],
    ["keyword=%20%20", { keyword: "" }],
  ])("treats %s as not set", (query, expected) => {
    expect(readTaskListParams(new URLSearchParams(query), KEYS)).toMatchObject(expected);
  });

  it("keeps an output type as it is while the catalog is not known", () => {
    expect(readTaskListParams(new URLSearchParams("output_type=unknown_type"), null)).toMatchObject(
      { outputType: "unknown_type" },
    );
  });
});

describe("tidyTaskListSearch and toListTasksParams", () => {
  it("drops invalid values and leaves parameters it does not know alone (S07)", () => {
    const tidy = tidyTaskListSearch(
      new URLSearchParams("scope=all&status=archived&limit=30&page=abc&keyword=%20a%20"),
      KEYS,
    );
    expect(tidy.toString()).toBe("scope=all&keyword=a");
  });

  it("tidies a leading-zero page to its number", () => {
    expect(tidyTaskListSearch(new URLSearchParams("status=draft&page=007"), KEYS).toString()).toBe(
      "status=draft&page=7",
    );
  });

  it("keeps parameters it does not know when the page changes", () => {
    expect(
      tidyTaskListSearch(new URLSearchParams("from=mail&status=draft&page=abc"), KEYS).toString(),
    ).toBe("from=mail&status=draft");
  });

  it("turns the page into an offset and leaves empty conditions out", () => {
    expect(
      toListTasksParams(
        readTaskListParams(new URLSearchParams("status=draft&limit=50&page=3"), KEYS),
      ),
    ).toEqual({ status: "draft", limit: 50, offset: 100 });
    expect(
      toListTasksParams(
        readTaskListParams(
          new URLSearchParams("keyword=x&output_type=single_label&run_stage=dry_run"),
          KEYS,
        ),
      ),
    ).toEqual({
      keyword: "x",
      outputType: "single_label",
      annotationStage: "dry_run",
      limit: 20,
      offset: 0,
    });
  });

  it.each([
    ["", undefined],
    ["sort=updated_at.desc", undefined],
    ["sort=updated_at.asc", "updated_at.asc"],
    ["sort=task_name.asc", "task_name.asc"],
    ["sort=task_name.desc", "task_name.desc"],
  ])("sends the order only when it is not the default: %s", (query, sent) => {
    const params = toListTasksParams(readTaskListParams(new URLSearchParams(query), KEYS));

    expect(params.sort).toBe(sent);
    expect("sort" in params).toBe(sent !== undefined);
  });
});

/**
 * Renders the hook at `url` and reports the location, the last navigation type
 * and, for every render, the query it saw and whether the list was ready.
 */
function renderAt(url: string, keys: readonly string[] | null = KEYS) {
  let location = "";
  let navigation = "";
  const entries: string[] = [];
  const renders: { search: string; known: boolean; ready: boolean }[] = [];
  function Probe({ children }: { children: ReactNode }) {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    navigation = useNavigationType();
    if (entries.at(-1) !== location) entries.push(location);
    return children;
  }
  const result = renderHook(
    ({ outputTypeKeys }: { outputTypeKeys: readonly string[] | null }) => {
      const control = useTaskListParams({ outputTypeKeys });
      const { search } = useLocation();
      renders.push({ search, known: outputTypeKeys !== null, ready: control.ready });
      return control;
    },
    {
      initialProps: { outputTypeKeys: keys },
      wrapper: ({ children }) => (
        <MemoryRouter useTransitions={false} initialEntries={[url]}>
          <Probe>{children}</Probe>
        </MemoryRouter>
      ),
    },
  );
  return { ...result, location: () => location, navigation: () => navigation, entries, renders };
}

describe("useTaskListParams", () => {
  it("[03-01-S17] 重新整理還原查詢條件: the keyword and two filters come back from the URL", () => {
    const view = renderAt(`${LIST}?keyword=情緒&status=draft&run_stage=dry_run`);

    expect(view.result.current.params).toMatchObject({
      keyword: "情緒",
      status: "draft",
      runStage: "dry_run",
    });
    expect(view.result.current.text).toBe("情緒");
    expect(view.result.current.ready).toBe(true);
  });

  it("[03-01-S18] 網址上的每頁筆數無效: 20 per page and a tidied URL, by replacing", () => {
    const view = renderAt(`${LIST}?limit=37&status=draft`);

    expect(view.result.current.params.limit).toBe(20);
    expect(view.location()).toBe(`${LIST}?status=draft`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("[03-01-S19] 網址上的篩選值無效: no status filter and a tidied URL", () => {
    const view = renderAt(`${LIST}?status=not_a_status`);

    expect(view.result.current.params.status).toBeNull();
    expect(view.location()).toBe(LIST);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("[03-01-S20] 網址上的頁次無效: page=abc loads the first page and leaves the URL without page", () => {
    const view = renderAt(`${LIST}?page=abc`);

    expect(view.result.current.params.page).toBe(1);
    expect(view.location()).toBe(LIST);
  });

  it("reads page=9 as page 9 until an answer shows it is past the last page, then loads the first page", () => {
    const view = renderAt(`${LIST}?page=9&status=draft`);
    expect(view.result.current.params.page).toBe(9);

    act(() => {
      view.result.current.correctOverflow(2);
    });

    expect(view.result.current.params.page).toBe(1);
    expect(view.location()).toBe(`${LIST}?status=draft`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("[03-01-S66] stops on the new last page when the overflow follows a language switch", async () => {
    const view = renderAt(`${LIST}?keyword=draft&sort=task_name.asc&page=3`);

    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    act(() => {
      view.result.current.correctOverflow(2);
    });

    expect(view.result.current.params.page).toBe(2);
    expect(view.location()).toBe(`${LIST}?keyword=draft&sort=task_name.asc&page=2`);
  });

  it("uses the language mark once: a later overflow goes back to the first page", async () => {
    const view = renderAt(`${LIST}?page=3`);
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    act(() => {
      view.result.current.settleLanguage();
    });

    act(() => {
      view.result.current.correctOverflow(2);
    });

    expect(view.result.current.params.page).toBe(1);
  });

  it("[03-01-S93] 重新整理還原排序: the order comes back from the URL, which stays as it is", () => {
    const view = renderAt(`${LIST}?sort=task_name.desc`);

    expect(view.result.current.params.sort).toEqual({ column: "task_name", direction: "desc" });
    expect(view.result.current.ready).toBe(true);
    expect(view.entries).toEqual([`${LIST}?sort=task_name.desc`]);
  });

  it.each([
    ["no such column", "owner.asc"],
    ["a column that cannot be sorted", "status.asc"],
    ["a wrong direction", "task_name.up"],
  ])("[03-01-S94] 網址上的排序無效: %s; the list is read only once the URL is tidy", (_, sort) => {
    const view = renderAt(`${LIST}?status=draft&sort=${sort}`);

    expect(view.result.current.params.sort).toEqual({ column: "updated_at", direction: "desc" });
    expect(view.location()).toBe(`${LIST}?status=draft`);
    expect(view.navigation()).toBe("REPLACE");
    const untidy = view.renders.filter(({ search }) => search.includes("sort"));
    expect(untidy.length).toBeGreaterThan(0);
    expect(untidy.map(({ ready }) => ready)).not.toContain(true);
    expect(view.result.current.ready).toBe(true);
  });

  it("goes to the first page with another order, and keeps everything else", () => {
    const view = renderAt(
      `${LIST}?keyword=a&output_type=single_label&status=draft&limit=50&page=3`,
    );

    act(() => {
      view.result.current.setSort({ column: "task_name", direction: "asc" });
    });

    expect(view.location()).toBe(
      `${LIST}?keyword=a&output_type=single_label&status=draft&limit=50&sort=task_name.asc`,
    );
    expect(view.navigation()).toBe("REPLACE");
    act(() => {
      view.result.current.setSort({ column: "updated_at", direction: "desc" });
    });
    expect(view.location()).toBe(
      `${LIST}?keyword=a&output_type=single_label&status=draft&limit=50`,
    );
  });

  it("is no condition: the order alone shows no Clear, and clearing keeps it", () => {
    const view = renderAt(`${LIST}?sort=task_name.desc`);
    expect(view.result.current.filtered).toBe(false);
    expect(view.result.current.showClear).toBe(false);
    act(() => {
      view.result.current.setStatus("draft");
    });
    expect(view.result.current.showClear).toBe(true);

    act(() => {
      view.result.current.clearFilters();
    });

    expect(view.location()).toBe(`${LIST}?sort=task_name.desc`);
  });

  it("[03-01-S73] 篩選與換頁不留瀏覽紀錄: every filter, order and page change replaces the entry", () => {
    const view = renderAt(LIST);

    act(() => {
      view.result.current.setStatus("draft");
    });
    expect(view.navigation()).toBe("REPLACE");
    act(() => {
      view.result.current.setRunStage("dry_run");
    });
    act(() => {
      view.result.current.setSort({ column: "task_name", direction: "asc" });
    });
    expect(view.navigation()).toBe("REPLACE");
    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.location()).toBe(
      `${LIST}?status=draft&run_stage=dry_run&sort=task_name.asc&page=2`,
    );
    expect(view.navigation()).toBe("REPLACE");
  });

  it("goes back to the first page when a filter, the output type or the page size changes", () => {
    const view = renderAt(`${LIST}?page=3`);

    act(() => {
      view.result.current.setOutputType("single_label");
    });
    expect(view.result.current.params.page).toBe(1);
    act(() => {
      view.result.current.setPage(3);
    });
    act(() => {
      view.result.current.setLimit(50);
    });

    expect(view.result.current.params).toMatchObject({ page: 1, limit: 50 });
    expect(view.location()).toBe(`${LIST}?output_type=single_label&limit=50`);
  });

  it("搜尋輸入停頓後才寫網址: the keyword is written 300 ms after the last keystroke, from the first page", () => {
    vi.useFakeTimers();
    const view = renderAt(`${LIST}?page=2`);

    act(() => {
      view.result.current.setText("情");
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS - 1);
    });
    act(() => {
      view.result.current.setText("情緒");
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS - 1);
    });
    expect(view.location()).toBe(`${LIST}?page=2`);
    expect(view.result.current.showClear).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(view.location()).toBe(`${LIST}?keyword=${encodeURIComponent("情緒")}`);
    expect(view.navigation()).toBe("REPLACE");
  });

  it("[03-01-S22] treats a box of spaces as no keyword: nothing is written and Clear does not show", () => {
    vi.useFakeTimers();
    const view = renderAt(LIST);

    act(() => {
      view.result.current.setText("   ");
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });

    expect(view.location()).toBe(LIST);
    expect(view.result.current.showClear).toBe(false);
  });

  it("keeps at most 200 characters in the box", () => {
    const view = renderAt(LIST);

    act(() => {
      view.result.current.setText("a".repeat(250));
    });

    expect(view.result.current.text).toHaveLength(200);
  });

  it("[03-01-S21] clears the keyword and the three filters and keeps the page size", () => {
    const view = renderAt(
      `${LIST}?keyword=a&output_type=single_label&run_stage=dry_run&status=draft&limit=50&page=2`,
    );

    act(() => {
      view.result.current.clearFilters();
    });

    expect(view.location()).toBe(`${LIST}?limit=50`);
    expect(view.result.current.text).toBe("");
    expect(view.result.current.filtered).toBe(false);
  });

  it("leaves an unknown output type in the URL and waits until the catalog is known", () => {
    const view = renderAt(`${LIST}?output_type=mystery`, null);

    expect(view.result.current.ready).toBe(false);
    expect(view.location()).toBe(`${LIST}?output_type=mystery`);

    view.rerender({ outputTypeKeys: KEYS });

    expect(view.location()).toBe(LIST);
    expect(view.result.current.params.outputType).toBeNull();
    expect(view.result.current.ready).toBe(true);
  });

  it("is not ready in the render where the catalog arrives and the URL is still untidy", () => {
    const view = renderAt(`${LIST}?output_type=mystery`, null);

    view.rerender({ outputTypeKeys: KEYS });

    const untidy = view.renders.filter((each) => each.known && each.search !== "");
    expect(untidy.length).toBeGreaterThan(0);
    expect(untidy.map((each) => each.ready)).not.toContain(true);
    expect(view.result.current.ready).toBe(true);
  });

  it("tidies an invalid page and keeps offset, which it does not know", () => {
    const view = renderAt(`${LIST}?status=draft&offset=20&page=abc`);

    expect(view.entries).toEqual([
      `${LIST}?status=draft&offset=20&page=abc`,
      `${LIST}?status=draft&offset=20`,
    ]);
  });
});

describe("useTaskListParams while typed text waits for the pause", () => {
  /** Renders at `query` with the pause held, and types `text` without letting it run out. */
  function typedAt(query: string, text: string) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt(`${LIST}${query}`);
    act(() => {
      view.result.current.setText(text);
    });
    return view;
  }

  it("writes the waiting text with a page change, in one write", () => {
    const view = typedAt("?keyword=old", " new ");

    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.entries).toEqual([`${LIST}?keyword=old`, `${LIST}?keyword=new&page=2`]);
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });
    expect(view.location()).toBe(`${LIST}?keyword=new&page=2`);
  });

  it("writes the waiting text with a page-size change, back on the first page", () => {
    const view = typedAt("?keyword=old&page=3", "new");

    act(() => {
      view.result.current.setLimit(50);
    });

    expect(view.location()).toBe(`${LIST}?keyword=new&limit=50`);
  });

  it("writes the waiting text with a filter change, back on the first page", () => {
    const view = typedAt("?keyword=old&page=3", "new");

    act(() => {
      view.result.current.setStatus("draft");
    });

    expect(view.location()).toBe(`${LIST}?keyword=new&status=draft`);
  });

  it("writes the waiting text with another order, back on the first page", () => {
    const view = typedAt("?keyword=old&page=3", "new");

    act(() => {
      view.result.current.setSort({ column: "task_name", direction: "asc" });
    });

    expect(view.location()).toBe(`${LIST}?keyword=new&sort=task_name.asc`);
  });

  it("writes at most 200 characters of the waiting text", () => {
    const view = typedAt("", "a".repeat(250));

    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.location()).toBe(`${LIST}?keyword=${"a".repeat(200)}&page=2`);
  });

  it("停頓之後接著打不掉字: a letter typed while the applied keyword reaches the URL stays", () => {
    const view = typedAt("?status=draft&page=2", "ab");
    const { setText } = view.result.current;

    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
      setText("abc");
    });
    expect(view.location()).toBe(`${LIST}?status=draft&keyword=ab`);
    expect(view.result.current.text).toBe("abc");

    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });
    expect(view.location()).toBe(`${LIST}?status=draft&keyword=abc`);
    expect(view.result.current.text).toBe("abc");
  });

  it.each<[string, (view: ReturnType<typeof typedAt>) => void]>([
    [
      "a filter",
      (view) => {
        view.result.current.setStatus("draft");
      },
    ],
    [
      "a page",
      (view) => {
        view.result.current.setPage(2);
      },
    ],
    [
      "a page size",
      (view) => {
        view.result.current.setLimit(50);
      },
    ],
  ])("keeps a letter typed right after %s took the waiting text along", (_name, change) => {
    const view = typedAt("", "ab");
    const { setText } = view.result.current;

    act(() => {
      change(view);
      setText("abc");
    });
    expect(view.location()).toContain("keyword=ab");
    expect(view.result.current.text).toBe("abc");
  });

  it("keeps a letter typed right after the filters were cleared", () => {
    const view = typedAt("?keyword=old&status=draft", "old");
    const { setText } = view.result.current;

    act(() => {
      view.result.current.clearFilters();
      setText("n");
    });
    expect(view.location()).toBe(LIST);
    expect(view.result.current.text).toBe("n");
  });

  it("corrects an overflow with the applied keyword, in its place, not the waiting text", () => {
    const view = typedAt("?keyword=old&status=draft&page=9", "new");

    act(() => {
      view.result.current.correctOverflow(2);
    });

    expect(view.location()).toBe(`${LIST}?keyword=old&status=draft`);
    expect(view.result.current.text).toBe("new");
  });
});

describe("useTaskListParams and the search box (page-url-params)", () => {
  it("任務列表的網址帶太長的關鍵字: the first 200 characters are searched and shown", () => {
    const view = renderAt(`${LIST}?keyword=${"a".repeat(201)}`);

    expect(view.result.current.params.keyword).toBe("a".repeat(200));
    expect(view.result.current.text).toBe("a".repeat(200));
    expect(view.location()).toBe(`${LIST}?keyword=${"a".repeat(200)}`);
  });

  it("選字途中不寫進網址: another condition takes the settled text, and the chosen word is written once", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt(`${LIST}?keyword=old`);

    act(() => {
      view.result.current.composition.onCompositionStart();
    });
    act(() => {
      view.result.current.setText("oldㄒㄧ");
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS * 2);
    });
    act(() => {
      view.result.current.setStatus("draft");
    });
    expect(view.location()).toBe(`${LIST}?keyword=old&status=draft`);
    expect(view.result.current.text).toBe("oldㄒㄧ");

    act(() => {
      view.result.current.composition.onCompositionEnd({ currentTarget: { value: "old新" } });
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });
    expect(view.entries.map((entry) => decodeURIComponent(entry))).toEqual([
      `${LIST}?keyword=old`,
      `${LIST}?keyword=old&status=draft`,
      `${LIST}?keyword=old新&status=draft`,
    ]);
  });
});

describe("useTaskListParams and a keyboard that keeps an English word open", () => {
  it("writes the word after the pause, though it is still open", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt(LIST);

    act(() => {
      view.result.current.composition.onCompositionStart();
    });
    act(() => {
      view.result.current.composition.onCompositionUpdate({ data: "apple" });
    });
    act(() => {
      view.result.current.setText("apple");
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });

    expect(view.location()).toBe(`${LIST}?keyword=apple`);
    expect(view.result.current.text).toBe("apple");
  });
});
