/**
 * What stays on screen while the list reads again (annotation-list-shell ui-design
 * §畫面狀態): another page of the same task, role and stage keeps its rows, no
 * other list does. Rendered without the shell, so the address changing does not
 * mount the page again, as it does not on the route either.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { server } from "@/test/msw-server";

import {
  TASK_ID,
  itemData,
  itemsBody,
  itemsHandler,
  taskBody,
  taskData,
  taskHandler,
} from "./annotation-fixtures.test-helper";
import { unitsPageHandler } from "./review/review-fixtures.test-helper";
import { renderAnnotationList } from "./render-annotation-list.test-helper";

const DRY = `/annotation/annotation-list?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;
const OFFICIAL = `/annotation/annotation-list?task_id=${TASK_ID}&role=annotator&run_type=official_run`;

describe("清單重讀時留在畫面上的列", () => {
  it("do not stay when only the stage changes: the task information is back first, the list is late", async () => {
    server.use(
      taskHandler((request) =>
        HttpResponse.json(
          taskBody(
            taskData(
              new URL(request.url).searchParams.get("runType") === "official_run"
                ? { runType: "official_run" }
                : {},
            ),
          ),
        ),
      ),
      itemsHandler((request) =>
        new URL(request.url).searchParams.get("runType") === "official_run"
          ? new Promise<Response>(() => undefined)
          : HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-DRY" })] })),
      ),
    );
    const view = renderAnnotationList({ url: DRY });
    await screen.findByText("S-DRY");

    act(() => {
      view.navigate(OFFICIAL);
    });

    await screen.findByText(/共 10 筆資料/);
    expect(screen.queryByText("S-DRY")).toBeNull();
    expect(screen.getByText("載入中")).toBeVisible();
  });

  it("stay when only the page changes", async () => {
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      itemsHandler((request) =>
        new URL(request.url).searchParams.get("offset") === "20"
          ? new Promise<Response>(() => undefined)
          : HttpResponse.json(
              itemsBody({ items: [itemData({ sampleId: "S-P1" })], total: 45, limit: 20 }),
            ),
      ),
    );
    const view = renderAnnotationList({ url: DRY });
    await screen.findByText("S-P1");

    act(() => {
      view.navigate(`${DRY}&page=2`);
    });

    expect(screen.getByText("S-P1")).toBeVisible();
    expect(screen.getByRole("table", { name: "標記清單" })).toHaveAttribute("aria-busy", "true");
  });
});

describe("原來是空的時換條件顯示載入中", () => {
  it("draws the skeleton, not an empty wording, until the answer for the new conditions is there", async () => {
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData({ itemCount: 10 })))),
      itemsHandler(async (request) => {
        if (new URL(request.url).searchParams.get("status") !== null) {
          return HttpResponse.json(itemsBody({ items: [] }));
        }
        await waiting;
        return HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-ALL" })] }));
      }),
    );
    renderAnnotationList({ url: `${DRY}&status=pending` });
    await screen.findAllByText("找不到符合條件的資料。");
    const [clear] = screen.getAllByRole("button", { name: "清除篩選" });
    if (clear === undefined) throw new Error("no way to clear");
    await userEvent.click(clear);

    expect(screen.getByText("載入中")).toBeVisible();
    expect(screen.queryByText("找不到符合條件的資料。")).toBeNull();
    expect(screen.queryByText("目前尚無資料。")).toBeNull();

    release();
    expect(await screen.findByText("S-ALL")).toBeVisible();
    expect(screen.queryByText("載入中")).toBeNull();
  });
});

describe("what the list asks for", () => {
  /** Serves one row and returns the handler with the addresses it was asked. */
  function serve() {
    const items = itemsHandler((request) =>
      HttpResponse.json(
        itemsBody({
          items: [itemData({ sampleId: request.headers.get("Accept-Language") ?? "none" })],
        }),
      ),
    );
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      items,
    );
    return items;
  }

  /** The device reports `timeZone`. */
  function reportZone(timeZone: string | undefined): void {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: timeZone as string,
    });
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await changeInterfaceLanguage("zh-TW");
  });

  it("sends the search with the device's zone, and no zone without a search", async () => {
    reportZone("Asia/Calcutta");
    const items = serve();
    const view = renderAnnotationList({ url: DRY });
    await screen.findByText("zh-TW");
    act(() => {
      view.navigate(`${DRY}&status=saved&q=${encodeURIComponent("湯頭")}`);
    });
    await waitFor(() => {
      expect(items.count()).toBe(2);
    });

    const [plain, searched] = items.urls().map((url) => Object.fromEntries(url.searchParams));
    expect(plain).toEqual({ runType: "dry_run", limit: "20", offset: "0" });
    expect(searched).toEqual({
      runType: "dry_run",
      status: "saved",
      search: "湯頭",
      timeZone: "Asia/Calcutta",
      limit: "20",
      offset: "0",
    });
  });

  it("sends UTC when the device's zone cannot be read", async () => {
    reportZone(undefined);
    const items = serve();
    renderAnnotationList({ url: `${DRY}&q=a` });
    await screen.findByText("zh-TW");
    expect(items.urls()[0]?.searchParams.get("timeZone")).toBe("UTC");
  });

  it("never sends a search that is too long, nor asks for the annotator's rows as a reviewer", async () => {
    const items = serve();
    const units = unitsPageHandler({ items: [] });
    server.use(units);
    renderAnnotationList({ url: `${DRY}&q=${"a".repeat(201)}` });
    await screen.findByText("zh-TW");
    renderAnnotationList({ url: `${DRY.replace("role=annotator", "role=reviewer")}&q=a` });
    await waitFor(() => {
      expect(units.count()).toBe(1);
    });
    expect(units.urls()[0]?.searchParams.get("search")).toBe("a");
    expect(items.count()).toBe(1);
    for (const url of items.urls()) {
      expect(url.searchParams.has("search")).toBe(false);
      expect(url.searchParams.has("timeZone")).toBe(false);
    }
  });

  it("reads again in the new language and keeps the conditions", async () => {
    const items = serve();
    const view = renderAnnotationList({ url: `${DRY}&q=a&page=1` });
    await screen.findByText("zh-TW");
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    expect(await screen.findByText("en")).toBeVisible();
    expect(items.urls().map((url) => url.searchParams.get("search"))).toEqual(["a", "a"]);
    expect(view.location()).toBe(`${DRY}&q=a`);
  });

  it("只畫最後一次的結果: the answer of an earlier search that comes late is not drawn", async () => {
    let releaseFirst: () => void = () => undefined;
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      itemsHandler(async (request) => {
        const search = new URL(request.url).searchParams.get("search");
        if (search === "a") await first;
        return HttpResponse.json(
          itemsBody({ items: [itemData({ sampleId: `S-${search ?? "ALL"}` })] }),
        );
      }),
    );
    const view = renderAnnotationList({ url: DRY });
    await screen.findByText("S-ALL");
    act(() => {
      view.navigate(`${DRY}&q=a`);
    });
    act(() => {
      view.navigate(`${DRY}&q=ab`);
    });
    await screen.findByText("S-ab");
    releaseFirst();
    await act(async () => {
      await first;
    });
    expect(screen.getByText("S-ab")).toBeVisible();
    expect(screen.queryByText("S-a")).toBeNull();
  });
});
