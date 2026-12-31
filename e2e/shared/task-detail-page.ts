/**
 * Locators and steps the task detail journeys share (task-detail-overview
 * tasks 6.1; design D11): opening the page, its header, its tab row and the
 * overview. The page's own tab row and panel are named, so they never match
 * the workspace tab strip, whose items are tabs too. Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { fulfillError, type Gate } from "./api-stubs.ts";
import { expect } from "./fixtures/index.ts";

export const DETAIL_PATH = "/task-management/task-detail";
export const DENIED_NOTICE = "無權限檢視任務詳情";
export const NOT_FOUND_TITLE = "找不到任務";
export const DENIED_TITLE = "無權限檢視此任務";
export const FALLBACK_TITLE = "任務詳情";
export const BACK_TO_LIST = "回任務列表";
export const REVIEWER_NOTICE = "審核員無權限檢視成員管理，已導回概覽。";
export const NOT_AVAILABLE = "這個分頁尚未開放，其他分頁可以照常使用。";
export const PAGE_ERROR_TITLE = "任務詳情載入失敗";
export const PAGE_ERROR_DESCRIPTION = "請重試或稍後再回到任務詳情。";

/** The six tab names in their fixed order. */
export const ALL_TABS = ["概覽", "設定", "成員管理", "標記進度", "標記結果", "工時紀錄"] as const;

/** The five tabs a caller without the project leader role sees. */
export const REVIEWER_TABS = ["概覽", "設定", "標記進度", "標記結果", "工時紀錄"] as const;

/** One tab's name. */
export type DetailTabName = (typeof ALL_TABS)[number];

/** Each tab's `tab` value in the address; the overview has none. */
export const TAB_VALUES: Record<DetailTabName, string | null> = {
  概覽: null,
  設定: "settings",
  成員管理: "member-management",
  標記進度: "annotation-progress",
  標記結果: "annotation-results",
  工時紀錄: "work-log",
};

/** The task detail address of `taskId`, with `extra` query parameters appended. */
export function detailHref(taskId: string, extra = ""): string {
  return `${DETAIL_PATH}?task_id=${taskId}${extra}`;
}

/** Matches the task detail of `taskId` with exactly `extra` after `task_id`. */
export function detailUrl(taskId: string, extra = ""): RegExp {
  const escaped = detailHref(taskId, extra).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^[a-z]+://[^/]+${escaped}$`);
}

/** The page's only h1. */
export function title(page: Page): Locator {
  return page.getByRole("heading", { level: 1 });
}

/** The header element that holds the h1, the stage word and the breadcrumb. */
export function header(page: Page): Locator {
  return title(page).locator("xpath=ancestor::header[1]");
}

/** The breadcrumb under the h1. */
export function breadcrumb(page: Page): Locator {
  return page.getByRole("navigation", { name: "頁面路徑" });
}

/** The page's own tab row. */
export function tabRow(page: Page): Locator {
  return page.getByRole("tablist", { name: "任務詳情分頁" });
}

/** The page's own tabs, left to right. */
export function detailTabs(page: Page): Locator {
  return tabRow(page).getByRole("tab");
}

/** The page's own tab named `name`. */
export function detailTab(page: Page, name: DetailTabName): Locator {
  return tabRow(page).getByRole("tab", { name, exact: true });
}

/** The tab names, left to right. */
export async function tabNames(page: Page): Promise<string[]> {
  return detailTabs(page).allInnerTexts();
}

/** The content panel, named by the selected tab. */
export function panelOf(page: Page, name: DetailTabName): Locator {
  return page.getByRole("tabpanel", { name, exact: true });
}

/** The overview's card. */
export function overview(page: Page): Locator {
  return panelOf(page, "概覽");
}

/** The next-step card. */
export function nextStep(page: Page): Locator {
  return page.getByTestId("next-step-card");
}

/** Expects an unmet condition of the next-step card to lead to what the progress tab has for it. */
export async function expectLinkToProgress(
  page: Page,
  taskId: string,
  condition: string,
): Promise<void> {
  const row = nextStep(page).getByRole("listitem").filter({ hasText: condition });
  await expect(row.getByRole("link", { name: "前往標記進度" })).toHaveAttribute(
    "href",
    detailHref(taskId, "&tab=annotation-progress"),
  );
}

/** The four figure tiles. */
export function metrics(page: Page): Locator {
  return page.getByTestId("overview-metric");
}

/** The current node of the four-step indicator. */
export function currentStep(page: Page): Locator {
  return page.getByTestId("overview-stage-stepper").locator("li[data-state='current']");
}

/** Opens the task detail of `taskId` and waits until the task's header is drawn. */
export async function openDetail(
  page: Page,
  taskId: string,
  name: string,
  extra = "",
): Promise<void> {
  await page.goto(detailHref(taskId, extra));
  await expect(title(page)).toHaveText(name);
  await expect(tabRow(page)).toBeVisible();
}

/** Clicks the tab `name` and waits until it is selected. */
export async function selectTab(page: Page, name: DetailTabName): Promise<void> {
  await detailTab(page, name).click();
  await expect(detailTab(page, name)).toHaveAttribute("aria-selected", "true");
}

/** Whether `url` is a read of the task detail of `taskId` (not a list read). */
export function isTaskRead(url: string, taskId: string): boolean {
  return new URL(url).pathname === `/api/v1/tasks/${taskId}`;
}

/** Counts, from now on, every read of the task detail of `taskId`. */
export function countTaskReads(page: Page, taskId: string): () => number {
  let reads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && isTaskRead(request.url(), taskId)) reads += 1;
  });
  return () => reads;
}

/**
 * Answers every read of the task detail of `taskId` with a `500` until the
 * returned function is called; reads after that go through.
 */
export async function failReads(page: Page, taskId: string): Promise<() => void> {
  let failing = true;
  await page.route(
    (url) => isTaskRead(url.toString(), taskId),
    async (route) => {
      if (!failing || route.request().method() !== "GET") {
        await route.fallback();
        return;
      }
      await fulfillError(route, 500, "INTERNAL_ERROR");
    },
  );
  return () => {
    failing = false;
  };
}

/** Holds every read of the task detail of `taskId` until `held` is opened. */
export async function holdReads(page: Page, taskId: string, held: Gate): Promise<void> {
  await page.route(
    (url) => isTaskRead(url.toString(), taskId),
    async (route) => {
      await held.opened;
      await route.fallback();
    },
  );
}

/** Marks the document so a later check can tell whether the browser reloaded it. */
export async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.assign(window, { __sameDocument: true });
  });
}

/** Whether the document marked by {@link markDocument} is still the one on screen. */
export async function sameDocument(page: Page): Promise<boolean> {
  return page.evaluate(() => Reflect.get(window, "__sameDocument") === true);
}
