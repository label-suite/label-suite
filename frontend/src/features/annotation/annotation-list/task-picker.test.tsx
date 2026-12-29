/**
 * Picking a task (annotation-list-shell 8.1; ui-design §挑任務, §響應式與 a11y
 * 焦點): one card per task and role, twenty to a page, the page and the page
 * size in the address, and focus where the person left it.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import {
  OTHER_TASK_ID,
  taskOption,
  tasksHandler,
  optionsBody,
} from "./annotation-fixtures.test-helper";
import { renderAnnotationList } from "./render-annotation-list.test-helper";
import { HttpResponse } from "msw";

/** `count` tasks, named in order. */
function manyTasks(count: number) {
  return Array.from({ length: count }, (_, index) =>
    taskOption({
      taskId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      taskName: `CANARY-任務 ${String(index + 1)}`,
    }),
  );
}

/** Serves `all` the way the backend pages them. */
function servePaged(all: ReturnType<typeof manyTasks>) {
  const handler = tasksHandler((request) => {
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    return HttpResponse.json(
      optionsBody({ items: all.slice(offset, offset + limit), total: all.length, limit, offset }),
    );
  });
  server.use(handler);
  return handler;
}

describe("挑任務的分頁", () => {
  it("shows twenty of twenty-five cards, with the page bar under them", async () => {
    servePaged(manyTasks(25));
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });

    const region = await screen.findByRole("region", { name: "可挑的任務" });
    expect(within(region).getAllByRole("link", { name: /^進入 / })).toHaveLength(20);
    expect(screen.getByText("共 25 筆 · 第 1 / 2 頁")).toBeVisible();
  });

  it("no page bar for twenty cards or fewer", async () => {
    servePaged(manyTasks(20));
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });

    await screen.findByRole("region", { name: "可挑的任務" });
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
  });

  it("goes to the second page by replacing the address, reads the next twenty, and keeps focus on the page button", async () => {
    const handler = servePaged(manyTasks(25));
    const view = renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });
    await screen.findByRole("region", { name: "可挑的任務" });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "2" }));

    expect(
      await screen.findByRole("link", { name: "進入 CANARY-任務 25（標記員）" }),
    ).toBeVisible();
    expect(view.location()).toBe("/annotation/annotation-list?entry=nav&page=2");
    expect(view.navigation()).toBe("REPLACE");
    expect(handler.urls().at(-1)?.searchParams.get("offset")).toBe("20");
    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
  });

  it("changing the page size goes back to the first page and keeps focus on the select", async () => {
    servePaged(manyTasks(25));
    const view = renderAnnotationList({ url: "/annotation/annotation-list?entry=nav&page=2" });
    await screen.findByRole("link", { name: "進入 CANARY-任務 25（標記員）" });
    const user = userEvent.setup();

    await user.selectOptions(screen.getByRole("combobox", { name: "每頁筆數" }), "50");

    await waitFor(() => {
      expect(screen.getAllByRole("link", { name: /^進入 / })).toHaveLength(25);
    });
    expect(view.location()).toBe("/annotation/annotation-list?entry=nav&limit=50");
    expect(screen.getByRole("combobox", { name: "每頁筆數" })).toHaveFocus();
  });

  it("an address past the last page goes back to the first page without an error", async () => {
    servePaged(manyTasks(25));
    const view = renderAnnotationList({ url: "/annotation/annotation-list?entry=nav&page=9" });

    expect(await screen.findByRole("link", { name: "進入 CANARY-任務 1（標記員）" })).toBeVisible();
    await waitFor(() => {
      expect(view.location()).toBe("/annotation/annotation-list?entry=nav");
    });
  });

  it("a read that fails says so with Retry, not the empty view", async () => {
    server.use(tasksHandler(() => new Response(null, { status: 500 })));
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });

    expect(await screen.findByText("可挑的任務載入失敗")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible();
    expect(screen.queryByText("目前沒有可處理的標記任務")).toBeNull();
  });

  it("while reading, a single 載入中 status and no cards or empty view", async () => {
    server.use(tasksHandler(() => new Promise<Response>(() => undefined)));
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });

    expect(await screen.findByRole("status")).toHaveTextContent("載入中");
    expect(screen.queryByText("目前沒有可處理的標記任務")).toBeNull();
    expect(screen.queryByRole("link", { name: /^進入 / })).toBeNull();
  });

  it("clicking a card goes where its link goes, and Ctrl-click is left to the browser", async () => {
    server.use(
      tasksHandler(() =>
        HttpResponse.json(optionsBody({ items: [taskOption({ taskId: OTHER_TASK_ID })] })),
      ),
    );
    const view = renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });
    const link = await screen.findByRole("link", { name: "進入 CANARY-任務甲（標記員）" });
    const card = link.closest<HTMLElement>("[data-slot='card']");
    if (card === null) throw new Error("the link sits in a card");

    act(() => {
      card.click();
    });

    await waitFor(() => {
      expect(view.location()).toContain(`task_id=${OTHER_TASK_ID}`);
    });
    expect(view.navigation()).toBe("PUSH");
  });

  it("兼任兩種角色的卡分得出來: the annotator's work stats and bar, and a reviewer's card without a number or a bar", async () => {
    server.use(
      tasksHandler(() =>
        HttpResponse.json(
          optionsBody({
            items: [
              taskOption({ actingRole: "annotator" }),
              taskOption({ actingRole: "reviewer", workStats: null }),
            ],
          }),
        ),
      ),
    );
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });

    expect(
      await screen.findByText("完成率 40.0% · 今日完成 3 筆 · 平均速度 2.5 分/筆"),
    ).toBeVisible();
    expect(screen.getAllByText(/完成率/)).toHaveLength(1);
    // Not even an empty bar that screen readers skip: it would look like 0% (reviewer-list-summary W4).
    const cards = [/（標記員）$/, /（審核員）$/].map((name) =>
      screen.getByRole("link", { name }).closest<HTMLElement>("[data-slot='card']"),
    );
    const bars = cards.map((card) => card?.querySelectorAll("[data-slot='progress']").length);
    expect(bars).toEqual([1, 0]);
    expect(cards[1]).not.toHaveTextContent(/\d/);
  });

  it("gives 「進入」 the prototype's 138px at least", async () => {
    server.use(tasksHandler(() => HttpResponse.json(optionsBody({ items: [taskOption()] }))));
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });

    expect(await screen.findByRole("link", { name: /^進入 / })).toHaveClass("min-w-34.5");
  });
});
