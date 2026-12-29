/**
 * Sorting the member list (spec task-members 「成員清單點表頭換排序」「成員清單
 * 聽得到排序」「手機上成員清單的排序按鈕」「換排序時焦點留在表頭」「影響還在查時換
 * 排序」). What is checked here is what the tab asks for and shows; the order
 * itself is the backend's, and the stand-in does not sort.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { useLocation, useNavigationType } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { openOptions } from "@/test/list-filters";
import { server } from "@/test/msw-server";

import { taskData } from "../task-detail-fixtures.test-helper";
import {
  MEMBERS_URL,
  envelope,
  impactData,
  memberError,
  leaderRow,
  memberRow,
  memberUrl,
  overviewData,
  renderMembers,
} from "./member-fixtures.test-helper";
import { MembersTab } from "./members-tab";

const HUA = memberRow({ name: "林小華" });
const ROUTE = MEMBERS_URL.split("?")[1] ?? "";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/**
 * Serves 45 members, the leader of a page named by the order asked for;
 * `answer` may take its place. Returns every query, in order.
 */
function serve(
  answer: (n: number) => Response | Promise<Response> | undefined = () => undefined,
): URLSearchParams[] {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get(memberUrl("task-member-overview"), ({ request }) => {
      const query = new URL(request.url).searchParams;
      queries.push(query);
      const rows = [leaderRow({ name: query.get("sort") ?? "default" }), HUA];
      return answer(queries.length) ?? HttpResponse.json(envelope(overviewData(rows, {}, 45)));
    }),
  );
  return queries;
}

/** Renders the tab at the address with `query` added, and reports where it is. */
function setup(query = "", onRetry: () => void = vi.fn()) {
  let search = "";
  let navigation = "";
  function Probe() {
    search = useLocation().search;
    navigation = useNavigationType();
    return null;
  }
  const view = renderMembers(
    <>
      <Probe />
      <MembersTab task={taskData()} onRetry={onRetry} onAccessLoss={vi.fn()} notify={vi.fn()} />
    </>,
    `${MEMBERS_URL}${query}`,
  );
  /** What the address has besides the task and the tab. */
  const added = () => search.replace(`?${ROUTE}`, "");
  return { ...view, added, navigation: () => navigation };
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

/** The member list's card; the scroll region of its table has the same name. */
function list() {
  const [card] = screen.getAllByRole("region", { name: /^(目前成員清單|Current members)$/ });
  if (card === undefined) throw new Error("no member list");
  return within(card);
}

function head(name: string): HTMLElement {
  return within(list().getByRole("columnheader", { name })).getByRole("button");
}

/** The columns that say a direction, with it. */
function directions(): (string | null)[][] {
  return list()
    .getAllByRole("columnheader")
    .filter((each) => each.hasAttribute("aria-sort"))
    .map((each) => [each.textContent, each.getAttribute("aria-sort")]);
}

/** The rows for the order `name` are there. */
async function listed(name: string): Promise<void> {
  expect(await screen.findByRole("cell", { name })).toBeVisible();
}

describe("表頭", () => {
  it.each([
    ["姓名", "name.asc", "ascending"],
    ["審核負荷", "review_load.asc", "ascending"],
    ["加入時間", "joined_at.desc", "descending"],
    ["最後活動", "last_active.desc", "descending"],
  ])(
    "[03-03-S471] 成員清單點表頭換排序: %s; the old rows stay until the new ones are there",
    async (column, sort, direction) => {
      const slow = held();
      const queries = serve((n) =>
        n === 1
          ? undefined
          : slow.wait.then(() =>
              HttpResponse.json(envelope(overviewData([leaderRow({ name: "新的順序" })], {}, 45))),
            ),
      );
      const { user, added, navigation } = setup("&mm_page=2");
      await listed("default");
      expect(directions()).toEqual([["加入時間", "ascending"]]);

      await user.click(head(column));

      expect(added()).toBe(`&mm_sort=${sort}`);
      expect(navigation()).toBe("REPLACE");
      expect(directions()).toEqual([[column, direction]]);
      expect(screen.getByRole("cell", { name: "default" })).toBeVisible();
      expect(list().getByRole("table")).toHaveAttribute("aria-busy", "true");
      await waitFor(() => {
        expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
          sort,
          limit: "20",
          offset: "0",
        });
      });
      slow.release();

      await listed("新的順序");
      expect(screen.queryByRole("cell", { name: "default" })).toBeNull();
      expect(head(column)).toHaveFocus();
    },
  );

  it("only four columns sort, and the list has no filter", async () => {
    serve();
    setup();
    await listed("default");

    expect(
      list()
        .getAllByRole("columnheader")
        .map((each) => [each.textContent, each.querySelector("button, svg") !== null]),
    ).toEqual([
      ["姓名", true],
      ["電子郵件", false],
      ["任務角色", false],
      ["審核負荷", true],
      ["狀態", false],
      ["加入時間", true],
      ["最後活動", true],
      ["操作", false],
    ]);
    expect(document.querySelectorAll('[data-slot="filter"]')).toHaveLength(1);
    expect(list().queryByRole("searchbox")).toBeNull();
  });

  it("換排序時焦點留在表頭, while the read is out and after it", async () => {
    const slow = held();
    serve((n) =>
      n === 1
        ? undefined
        : slow.wait.then(() =>
            HttpResponse.json(envelope(overviewData([leaderRow({ name: "新的順序" })]))),
          ),
    );
    const { user } = setup();
    await listed("default");
    act(() => {
      head("審核負荷").focus();
    });

    await user.keyboard("{Enter}");

    expect(head("審核負荷")).toHaveFocus();
    expect(screen.getByRole("cell", { name: "林小華" })).toBeVisible();
    slow.release();
    await listed("新的順序");
    expect(head("審核負荷")).toHaveFocus();
  });

  it("影響還在查時換排序: the check is dropped, no dialog opens and the button is free", async () => {
    const slow = held();
    serve();
    server.use(
      http.get(memberUrl(`task-membership-impacts/${HUA.id}`), async () => {
        await slow.wait;
        return HttpResponse.json(envelope(impactData()));
      }),
    );
    const { user } = setup();
    await listed("default");
    const disable = () => screen.getByRole("button", { name: "停用林小華（標記員）" });
    await user.click(disable());
    expect(disable()).toHaveAttribute("aria-busy", "true");

    await user.click(head("姓名"));

    await listed("name.asc");
    expect(disable()).not.toHaveAttribute("aria-busy", "true");
    // Nothing else is being read, so the next body read is the check's answer.
    const bodies = vi.spyOn(Response.prototype, "text");
    slow.release();
    await waitFor(() => {
      expect(bodies).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await bodies.mock.results[0]?.value;
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    bodies.mockRestore();
  });
});

describe("換排序時讀取失敗", () => {
  const failed = () => memberError(503, "DATABASE_UNAVAILABLE");
  const retry = () => screen.findByRole("button", { name: "重試" });

  it("moves the focus from the head that is gone to 「重試」, which reads the new order", async () => {
    serve((n) => (n === 2 ? failed() : undefined));
    const view = setup("", () => void view.client.refetchQueries());
    await listed("default");
    act(() => {
      head("姓名").focus();
    });

    await view.user.keyboard("{Enter}");

    expect(await retry()).toHaveFocus();
    expect(view.added()).toBe("&mm_sort=name.asc");
    await view.user.keyboard("{Enter}");
    await listed("name.asc");
  });

  it("leaves the focus where the person went meanwhile", async () => {
    const slow = held();
    serve((n) => (n === 2 ? slow.wait.then(failed) : undefined));
    const { user } = setup();
    await listed("default");
    const outside = document.createElement("button");
    document.body.append(outside);

    await user.click(head("姓名"));
    await user.click(outside);
    slow.release();

    expect(await retry()).toBeVisible();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("moves nothing when the first read fails", async () => {
    serve(failed);
    setup();

    expect(await retry()).toBeVisible();
    expect(document.body).toHaveFocus();
  });

  it("moves it as well when the order was seen before and its rows come from the cache", async () => {
    const slow = held();
    const queries = serve((n) => (n === 3 ? slow.wait.then(failed) : undefined));
    const { user } = setup("&mm_sort=name.asc");
    await listed("name.asc");
    await user.click(head("審核負荷"));
    await listed("review_load.asc");

    await user.click(head("姓名"));

    await listed("name.asc");
    expect(head("姓名")).toHaveFocus();
    await waitFor(() => {
      expect(queries).toHaveLength(3);
    });
    slow.release();
    expect(await retry()).toHaveFocus();
  });

  it("moves nothing when the rows are read again for another reason and that fails", async () => {
    serve((n) => (n === 3 ? failed() : undefined));
    const { user, client } = setup();
    await listed("default");
    await user.click(head("姓名"));
    await listed("name.asc");

    await act(() => client.invalidateQueries());

    expect(await retry()).toBeVisible();
    expect(document.body).toHaveFocus();
  });

  it("moves nothing when another page cannot be read, also after a sort that was", async () => {
    serve((n) => (n === 3 ? failed() : undefined));
    const { user } = setup();
    await listed("default");
    await user.click(head("姓名"));
    await listed("name.asc");

    await user.click(screen.getByRole("button", { name: "下一頁" }));

    expect(await retry()).toBeVisible();
    expect(document.body).toHaveFocus();
  });
});

const OPTIONS = {
  "zh-TW": [
    "姓名：筆劃少到多",
    "姓名：筆劃多到少",
    "審核負荷：少到多",
    "審核負荷：多到少",
    "加入時間：新到舊",
    "加入時間：舊到新",
    "最後活動：新到舊",
    "最後活動：舊到新",
  ],
  en: [
    "Name: fewest strokes first",
    "Name: most strokes first",
    "Review load: low to high",
    "Review load: high to low",
    "Joined at: newest first",
    "Joined at: oldest first",
    "Last active: newest first",
    "Last active: oldest first",
  ],
} as const;

describe("手機的排序按鈕", () => {
  const sortButton = () => list().getByRole("button", { name: /^(排序，|Sort, )/ });

  it.each([
    ["zh-TW", "加入時間：舊到新", "排序，加入時間：舊到新"],
    ["en", "Joined at: oldest first", "Sort, Joined at: oldest first"],
  ] as const)("[03-03-S481] 手機上成員清單的排序按鈕: %s", async (language, words, name) => {
    await changeInterfaceLanguage(language);
    serve();
    const { user } = setup();
    await listed("default");
    expect(sortButton()).toHaveTextContent(words);
    expect(sortButton()).toHaveAccessibleName(name);
    // From 768px the heads take its place; jsdom has no width.
    expect(sortButton().closest('[data-slot="list-toolbar"]')).toHaveClass("md:hidden");

    await user.click(sortButton());

    expect(openOptions().map((each) => each.textContent)).toEqual(OPTIONS[language]);
    expect(openOptions().map((each) => each.getAttribute("aria-selected"))).toEqual(
      OPTIONS[language].map((each) => String(each === words)),
    );
  });

  const HEARD = {
    "zh-TW": [
      "已依姓名排序：筆劃少到多",
      "已依姓名排序：筆劃多到少",
      "已依審核負荷排序：少到多",
      "已依審核負荷排序：多到少",
      "已依加入時間排序：新到舊",
      "已依加入時間排序：舊到新",
      "已依最後活動排序：新到舊",
      "已依最後活動排序：舊到新",
    ],
    en: [
      "Sorted by Name: fewest strokes first",
      "Sorted by Name: most strokes first",
      "Sorted by Review load: low to high",
      "Sorted by Review load: high to low",
      "Sorted by Joined at: newest first",
      "Sorted by Joined at: oldest first",
      "Sorted by Last active: newest first",
      "Sorted by Last active: oldest first",
    ],
  } as const;
  const NAMES = {
    "zh-TW": ["姓名", "審核負荷", "加入時間", "最後活動"],
    en: ["Name", "Review load", "Joined at", "Last active"],
  } as const;
  /** The dates offer the newest first, the other two the smallest. */
  const DIRECTIONS = [
    "ascending",
    "descending",
    "ascending",
    "descending",
    "descending",
    "ascending",
    "descending",
    "ascending",
  ];

  /** What is heard about the order. */
  function spoken(): string[] {
    return screen
      .getAllByRole("status")
      .flatMap(({ textContent }) => (/^(已依|Sorted)/.test(textContent) ? textContent : []));
  }

  it.each(
    (["zh-TW", "en"] as const).flatMap((language) =>
      HEARD[language].map((heard, index) => ({ language, index, heard })),
    ),
  )("[03-03-S482] 成員清單聽得到排序: $heard", async ({ language, index, heard }) => {
    await changeInterfaceLanguage(language);
    serve();
    // Sorted by another column before.
    const before = index < 2 ? "review_load.desc" : "name.asc";
    const { user } = setup(`&mm_sort=${before}`);
    await listed(before);
    expect(spoken()).toEqual([]);

    await user.click(sortButton());
    await user.click(screen.getByRole("option", { name: OPTIONS[language][index] }));

    await waitFor(() => {
      expect(spoken()).toEqual([heard]);
    });
    expect(sortButton()).toHaveFocus();
    expect(directions()).toEqual([[NAMES[language][Math.floor(index / 2)], DIRECTIONS[index]]]);
  });

  it("says nothing of the order when the language changes", async () => {
    serve();
    setup("&mm_sort=name.asc");
    await listed("name.asc");

    await act(() => changeInterfaceLanguage("en"));

    expect(await screen.findByRole("columnheader", { name: "Review load" })).toBeInTheDocument();
    expect(spoken()).toEqual([]);
  });
});
