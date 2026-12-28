/**
 * The annotator's list as a whole while its conditions and the language change
 * (annotator-list-view ui-design §畫面狀態, §響應式與 a11y 朗讀; spec 04-01 §語言切換,
 * §空的與找不到). What the search finds is the platform's; MSW only answers.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  TASK_ID,
  itemData,
  itemsBody,
  itemsHandler,
  taskData,
  taskDataHandler,
} from "./annotation-fixtures.test-helper";
import { LIST_PATH, renderAnnotationList } from "./render-annotation-list.test-helper";

const LIST = `${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** Answers with as many rows as `total` says for the request's query. */
function serve(total: (query: URLSearchParams, language: string) => number, itemCount = 80) {
  const items = itemsHandler((request) => {
    const query = new URL(request.url).searchParams;
    const language = request.headers.get("Accept-Language") ?? "";
    const limit = Number(query.get("limit"));
    const offset = Number(query.get("offset"));
    const all = total(query, language);
    const rows = Array.from({ length: Math.max(0, Math.min(limit, all - offset)) }, (_, index) =>
      itemData({
        datasetItemId: `d${String(offset + index)}`,
        sampleId: `S-${String(offset + index)}`,
        summary: language === "en" ? "5 items" : "5 筆資料",
        status: "submitted",
        lastAction: "submitted",
        lastActivityAt: "2026-12-23T01:00:00.000Z",
      }),
    );
    return HttpResponse.json(itemsBody({ items: rows, total: all, limit, offset }));
  });
  server.use(taskDataHandler(taskData({ itemCount })), items);
  return items;
}

/** Everything a screen reader is told by the status lines now. */
function said(): string {
  return screen
    .getAllByRole("status")
    .map((line) => line.textContent)
    .join("");
}

describe("切換語言", () => {
  it("[04-01-S102] 語言切換重新套用文字: the guide, the headers, the options, the states and the summary", async () => {
    serve(() => 45);
    const view = renderAnnotationList({ url: `${LIST}&status=submitted&page=2` });
    await screen.findByText("S-20");

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    expect((await screen.findAllByText("5 items"))[0]).toBeVisible();
    expect(screen.getByText(/^Select a sample to annotate/)).toBeVisible();
    expect(screen.getAllByRole("columnheader").map((head) => head.textContent)).toEqual([
      "ID",
      "Status",
      "Completed At",
      "Text Summary",
      "Processing",
      "Actions",
    ]);
    const select = screen.getByRole("combobox", { name: "Filter by status" });
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["All statuses", "Submitted", "Saved", "Pending"]);
    expect(select).toHaveValue("submitted");
    expect(screen.queryByText("已送出")).toBeNull();
    expect(screen.queryByText("5 筆資料")).toBeNull();
    expect(view.location()).toBe(`${LIST}&status=submitted&page=2`);
  });

  it("切換語言後搜尋照新的字: the search stays, its result is the new language's", async () => {
    serve((_, language) => (language === "en" ? 0 : 3));
    const q = encodeURIComponent("已送出");
    const view = renderAnnotationList({ url: `${LIST}&q=${q}` });
    await screen.findByText("S-0");

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    expect((await screen.findAllByText("No matching data."))[0]).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("已送出");
    expect(view.location()).toBe(`${LIST}&q=${q}`);
  });
});

describe("讀螢幕聽得到結果", () => {
  /** 12 rows for "a", as many for "b", none for "x", 1 for "one", 1,234 without a search. */
  const COUNTS: Record<string, number> = { a: 12, b: 12, x: 0, one: 1 };

  async function openAll() {
    serve((query) => COUNTS[query.get("search") ?? ""] ?? 1234, 1234);
    renderAnnotationList({ url: LIST });
    await screen.findByText("S-0");
    return userEvent.setup();
  }

  it("says nothing of its own when the list is first there", async () => {
    await openAll();
    expect(said()).toBe("");
  });

  it("says how many were found, again for the same number, and the words when there are none", async () => {
    const user = await openAll();
    const box = screen.getByRole("searchbox");
    await user.type(box, "a");
    expect(said()).toBe("");
    await waitFor(() => {
      expect(said()).toBe("找到 12 筆");
    });
    const first = screen.getByText("找到 12 筆");
    await user.clear(box);
    await user.type(box, "b");
    await waitFor(() => {
      expect(first).not.toBeInTheDocument();
      expect(said()).toBe("找到 12 筆");
    });
    await user.clear(box);
    await user.type(box, "x");
    await waitFor(() => {
      expect(said()).toBe("找不到符合條件的資料。");
    });
    expect(box).toHaveFocus();
  });

  it("says the whole number after clearing, with a comma, and the page's words after paging", async () => {
    const user = await openAll();
    await user.type(screen.getByRole("searchbox"), "a");
    await waitFor(() => {
      expect(said()).toBe("找到 12 筆");
    });
    await user.click(screen.getByRole("button", { name: "清除篩選" }));
    await waitFor(() => {
      expect(said()).toBe("找到 1,234 筆");
    });
    expect(screen.getByRole("region", { name: "標記清單" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "下一頁" }));
    await waitFor(() => {
      expect(said()).toBe("共 1234 筆 · 第 2 / 62 頁");
    });
  });

  it("says one item in English in the singular", async () => {
    await changeInterfaceLanguage("en");
    const user = await openAll();
    await user.type(screen.getByRole("searchbox"), "one");
    await waitFor(() => {
      expect(said()).toBe("1 item found");
    });
  });
});

describe("兩種空的", () => {
  it("offers 「清除篩選」 above the list and in it, both clear and go to the table", async () => {
    for (const place of [0, 1]) {
      serve((query) => (query.has("status") ? 0 : 3));
      const user = userEvent.setup();
      const view = renderAnnotationList({ url: `${LIST}&status=pending&limit=50` });
      const line = await screen.findAllByText("找不到符合條件的資料。");
      expect(line[0]).toBeInTheDocument();
      const buttons = screen.getAllByRole("button", { name: "清除篩選" });
      expect(buttons).toHaveLength(2);

      await user.click(buttons[place] as HTMLElement);

      expect(await screen.findByText("S-0")).toBeVisible();
      expect(view.location()).toBe(`${LIST}&limit=50`);
      await waitFor(() => {
        expect(screen.getByRole("region", { name: "標記清單" })).toHaveFocus();
      });
      view.unmount();
    }
  });

  it("has no button in a list without any data, whatever the conditions", async () => {
    serve(() => 0, 0);
    renderAnnotationList({ url: `${LIST}&status=pending` });
    expect((await screen.findAllByText("目前尚無資料。"))[0]).toBeVisible();
    expect(screen.queryByText("找不到符合條件的資料。")).toBeNull();
    // The one that is left belongs to the filter row.
    const buttons = screen.getAllByRole("button", { name: "清除篩選" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.closest("[role=search]")).not.toBeNull();
  });
});
