/**
 * The list parameters in the URL (user-management ui-design §URL 狀態; UXC-11):
 * q, role, status, limit and page, read with fallbacks and written back by
 * replacing the history entry, defaults left out.
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readUserListParams, SEARCH_DELAY_MS, useUserListParams } from "./use-user-list-params";

afterEach(() => {
  vi.useRealTimers();
});

describe("readUserListParams", () => {
  it("uses the defaults for an empty query", () => {
    expect(readUserListParams(new URLSearchParams())).toEqual({
      q: "",
      role: null,
      status: null,
      sort: { column: "created_at", direction: "desc" },
      limit: 20,
      page: 1,
    });
  });

  it("reads every known value, the status as the API spells it", () => {
    expect(
      readUserListParams(
        new URLSearchParams(
          "q=%20lin%20&role=super_admin&status=inactive&sort=email.desc&limit=50&page=2",
        ),
      ),
    ).toEqual({
      q: "lin",
      role: "super_admin",
      status: "inactive",
      sort: { column: "email", direction: "desc" },
      limit: 50,
      page: 2,
    });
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
    ["page=-2", { page: 1 }],
    ["page=1.5", { page: 1 }],
    ["page=abc", { page: 1 }],
    ["offset=40", { page: 1 }],
  ])("treats %s as not set", (query, expected) => {
    expect(readUserListParams(new URLSearchParams(query))).toMatchObject(expected);
  });
});

/** Renders the hook at `url` and reports the location after each change, and every navigation in order. */
function renderAt(url: string) {
  let location = "";
  let navigation = "";
  let lastKey = "";
  const visits: string[] = [];
  function Probe({ children }: { children: ReactNode }) {
    const current = useLocation();
    location = `${current.pathname}${current.search}`;
    navigation = useNavigationType();
    if (current.key !== lastKey) {
      lastKey = current.key;
      visits.push(`${navigation} ${current.search}`);
    }
    return children;
  }
  const result = renderHook(() => useUserListParams(), {
    wrapper: ({ children }) => (
      <MemoryRouter useTransitions={false} initialEntries={[url]}>
        <Probe>{children}</Probe>
      </MemoryRouter>
    ),
  });
  return { ...result, location: () => location, navigation: () => navigation, visits };
}

describe("useUserListParams", () => {
  it("[06-01-S14] moves to a page and keeps the keyword and filters", () => {
    const view = renderAt("/admin/user-management?q=lin&role=user");

    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.location()).toBe("/admin/user-management?q=lin&role=user&page=2");
    expect(view.result.current.page).toBe(2);
  });

  it("[06-01-S15] changes the page size, back to the first page, filters kept", () => {
    const view = renderAt("/admin/user-management?status=inactive&page=3");

    act(() => {
      view.result.current.setLimit(50);
    });

    expect(view.location()).toBe("/admin/user-management?status=inactive&limit=50");
  });

  it("[06-01-S10] applies the typed text, trimmed, after the pause and from the first page", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt("/admin/user-management?page=2");

    act(() => {
      view.result.current.setText(" Mei ");
    });
    expect(view.location()).toBe("/admin/user-management?page=2");
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });

    expect(view.location()).toBe("/admin/user-management?q=Mei");
    expect(view.result.current.text).toBe(" Mei ");
  });

  it("drops the page when the keyword or a filter changes", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt("/admin/user-management?page=2");

    act(() => {
      view.result.current.setText("Mei");
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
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

  it("[06-01-S11] clears the keyword, the filters and the page, and keeps the page size", () => {
    const view = renderAt("/admin/user-management?q=x&role=user&status=active&limit=50&page=2");
    expect(view.result.current.hasFilters).toBe(true);

    act(() => {
      view.result.current.clearFilters();
    });

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(view.result.current.hasFilters).toBe(false);
  });

  it("keeps parameters it does not know when the page changes (06-01-S98)", () => {
    const view = renderAt("/admin/user-management?from=mail&q=lin");

    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.location()).toBe("/admin/user-management?from=mail&q=lin&page=2");
  });

  it("tidies the URL on entry: no offset, no invalid page, unknown parameters kept", () => {
    const view = renderAt("/admin/user-management?from=mail&offset=20&page=abc&q=%20lin%20");

    expect(view.location()).toBe("/admin/user-management?from=mail&q=lin");
    expect(view.navigation()).toBe("REPLACE");
    expect(view.result.current.params.page).toBe(1);
  });

  it("tidies an invalid filter and an invalid page in one write", () => {
    const view = renderAt("/admin/user-management?from=mail&role=nobody&page=abc&limit=30");

    expect(view.visits).toEqual([
      "POP ?from=mail&role=nobody&page=abc&limit=30",
      "REPLACE ?from=mail",
    ]);
  });

  it("leaves no old offset behind when the page or the page size changes", () => {
    const view = renderAt("/admin/user-management?q=lin&offset=20&page=abc");

    act(() => {
      view.result.current.setPage(2);
    });
    act(() => {
      view.result.current.setLimit(50);
    });

    expect(view.visits).toEqual([
      "POP ?q=lin&offset=20&page=abc",
      "REPLACE ?q=lin",
      "REPLACE ?q=lin&page=2",
      "REPLACE ?q=lin&limit=50",
    ]);
  });

  it("tidies a leading-zero page to its number", () => {
    const view = renderAt("/admin/user-management?page=007");

    expect(view.location()).toBe("/admin/user-management?page=7");
    expect(view.result.current.page).toBe(7);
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

describe("useUserListParams and the order", () => {
  const PATH = "/admin/user-management";

  it("[06-01-S108] 使用者管理重新整理還原排序: the order comes back from the URL, which stays as it is", () => {
    const view = renderAt(`${PATH}?sort=email.desc`);

    expect(view.result.current.params.sort).toEqual({ column: "email", direction: "desc" });
    expect(view.visits).toEqual(["POP ?sort=email.desc"]);
  });

  it.each([
    ["a column that cannot be sorted", "role.asc"],
    ["a wrong direction", "name.up"],
  ])("[06-01-S109] 使用者管理網址上的排序無效: %s", (_, sort) => {
    const view = renderAt(`${PATH}?from=mail&role=user&sort=${sort}&offset=20`);

    expect(view.result.current.params.sort).toEqual({ column: "created_at", direction: "desc" });
    expect(view.visits).toEqual([
      `POP ?from=mail&role=user&sort=${sort}&offset=20`,
      "REPLACE ?from=mail&role=user",
    ]);
  });

  it("goes to the first page with another order and keeps the rest; the default leaves the URL", () => {
    const view = renderAt(`${PATH}?from=mail&q=lin&role=user&status=inactive&limit=50&page=3`);

    act(() => {
      view.result.current.setSort({ column: "name", direction: "asc" });
    });
    act(() => {
      view.result.current.setSort({ column: "created_at", direction: "desc" });
    });

    const kept = "?from=mail&q=lin&role=user&status=inactive&limit=50";
    expect(view.visits.slice(1)).toEqual([`REPLACE ${kept}&sort=name.asc`, `REPLACE ${kept}`]);
  });

  it("is no condition, and clearing the filters keeps it", () => {
    const view = renderAt(`${PATH}?sort=name.asc`);
    expect(view.result.current.hasFilters).toBe(false);
    act(() => {
      view.result.current.setStatus("inactive");
    });
    expect(view.result.current.hasFilters).toBe(true);

    act(() => {
      view.result.current.clearFilters();
    });

    expect(view.location()).toBe(`${PATH}?sort=name.asc`);
    expect(view.result.current.hasFilters).toBe(false);
  });
});

describe("useUserListParams while typed text waits for the pause (issue #952)", () => {
  /** Renders at `url` with the pause held, and types `text` without letting it run out. */
  function typedAt(url: string, text: string) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt(url);
    act(() => {
      view.result.current.setText(text);
    });
    return view;
  }

  /** Lets the pause run out. */
  function passThePause() {
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });
  }

  it("[06-01-S13] takes the cleared box as no keyword when the status changes", () => {
    const view = typedAt("/admin/user-management?q=old&page=2", "");

    act(() => {
      view.result.current.setStatus("deleted");
    });

    expect(view.location()).toBe("/admin/user-management?status=deleted");
    passThePause();
    expect(view.location()).toBe("/admin/user-management?status=deleted");
    expect(view.result.current.text).toBe("");
  });

  it("[06-01-S12] takes the waiting text as the keyword when the role changes", () => {
    const view = typedAt("/admin/user-management?q=old", " new ");

    act(() => {
      view.result.current.setRole("super_admin");
    });

    expect(view.location()).toBe("/admin/user-management?q=new&role=super_admin");
    passThePause();
    expect(view.location()).toBe("/admin/user-management?q=new&role=super_admin");
    expect(view.result.current.text).toBe(" new ");
  });

  it("[06-01-S15] takes the waiting text as the keyword when the page size changes", () => {
    const view = typedAt("/admin/user-management?q=old&page=2", "");

    act(() => {
      view.result.current.setLimit(50);
    });

    expect(view.location()).toBe("/admin/user-management?limit=50");
  });

  it("[06-01-S14] takes the waiting text as the keyword when the page changes", () => {
    const view = typedAt("/admin/user-management?q=old", "new");

    act(() => {
      view.result.current.setPage(2);
    });

    expect(view.location()).toBe("/admin/user-management?q=new&page=2");
    passThePause();
    expect(view.location()).toBe("/admin/user-management?q=new&page=2");
  });

  it("takes the waiting text as the keyword when the order changes", () => {
    const view = typedAt("/admin/user-management?q=old&page=2", "new");

    act(() => {
      view.result.current.setSort({ column: "name", direction: "asc" });
    });

    expect(view.location()).toBe("/admin/user-management?q=new&sort=name.asc");
  });

  it("counts the waiting text as a condition, and an emptied box or blanks as none", () => {
    const typed = typedAt("/admin/user-management", "n");
    expect(typed.result.current.hasFilters).toBe(true);
    const emptied = typedAt("/admin/user-management?q=old", "");
    expect(emptied.result.current.hasFilters).toBe(false);
    const blank = typedAt("/admin/user-management", "   ");
    expect(blank.result.current.hasFilters).toBe(false);
  });

  it("[06-01-S14] keeps the waiting text when a new account sends the list back to page 1", () => {
    const view = typedAt("/admin/user-management?q=old&page=2", "new");

    act(() => {
      view.result.current.setPage(1);
    });

    expect(view.location()).toBe("/admin/user-management?q=new");
  });

  it("[06-01-S11] drops the waiting text with the filters, so the pause writes nothing back", () => {
    const view = typedAt("/admin/user-management?role=user&limit=50&page=2", "new");

    act(() => {
      view.result.current.clearFilters();
    });

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(view.result.current.text).toBe("");
    passThePause();
    expect(view.location()).toBe("/admin/user-management?limit=50");
  });

  it("停頓之後接著打不掉字: a letter typed while the applied keyword reaches the URL stays", () => {
    const view = typedAt("/admin/user-management?role=user&page=2", "li");
    const { setText } = view.result.current;

    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
      setText("lin");
    });
    expect(view.location()).toBe("/admin/user-management?role=user&q=li");
    expect(view.result.current.text).toBe("lin");
    passThePause();
    expect(view.location()).toBe("/admin/user-management?role=user&q=lin");
  });

  it("a page correction that carries the box's text keeps what is typed after it", () => {
    const view = typedAt("/admin/user-management?page=9", "li");
    const { setPage, setText } = view.result.current;

    act(() => {
      setPage(1);
      setText("lin");
    });
    expect(view.location()).toBe("/admin/user-management?q=li");
    expect(view.result.current.text).toBe("lin");
  });

  it("keeps a letter typed right after a filter or the page size took the waiting text along", () => {
    const view = typedAt("/admin/user-management", "l");

    act(() => {
      view.result.current.setStatus("active");
      view.result.current.setText("li");
    });
    expect(view.location()).toBe("/admin/user-management?q=l&status=active");
    expect(view.result.current.text).toBe("li");

    act(() => {
      view.result.current.setLimit(50);
      view.result.current.setText("lin");
    });
    expect(view.location()).toBe("/admin/user-management?q=li&status=active&limit=50");
    expect(view.result.current.text).toBe("lin");
  });

  it("keeps a letter typed right after the filters were cleared", () => {
    const view = typedAt("/admin/user-management?q=old&role=user", "old");

    act(() => {
      view.result.current.clearFilters();
      view.result.current.setText("n");
    });
    expect(view.location()).toBe("/admin/user-management");
    expect(view.result.current.text).toBe("n");
  });
});

describe("useUserListParams and an input method (page-url-params)", () => {
  it("選字途中不寫進網址: another condition takes the settled text, and the chosen word is written once", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt("/admin/user-management?q=old");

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
      view.result.current.setStatus("active");
    });
    expect(view.location()).toBe("/admin/user-management?q=old&status=active");
    expect(view.result.current.text).toBe("oldㄒㄧ");

    act(() => {
      view.result.current.composition.onCompositionEnd({ currentTarget: { value: "old新" } });
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
    });
    expect(view.visits.map((visit) => decodeURIComponent(visit))).toEqual([
      "POP ?q=old",
      "REPLACE ?q=old&status=active",
      "REPLACE ?q=old新&status=active",
    ]);
  });
});

describe("useUserListParams and a keyboard that keeps an English word open", () => {
  it("writes the word after the pause, though it is still open", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const view = renderAt("/admin/user-management");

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

    expect(view.location()).toBe("/admin/user-management?q=apple");
    expect(view.result.current.text).toBe("apple");
  });
});
