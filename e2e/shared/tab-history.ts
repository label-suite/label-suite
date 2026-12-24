/**
 * Steps for Back and Forward between workspace tabs (change tab-history-back;
 * #1396). The shell keeps the router, and every listener after its own, from
 * hearing of an entry of another tab, so a step waits for the entry itself:
 * its place in the history. There is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";

/** Where the browser stands in its history, and whose entry it is. */
export interface Entry {
  /** The entry's place. */
  idx: number;
  /** The tab it belongs to. */
  tabId: string;
}

/** What the current entry carries. */
export function carried(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => ({ ...(history.state as Record<string, unknown>) }));
}

/** Where the browser stands now. */
export async function entry(page: Page): Promise<Entry> {
  const { idx, tabId } = await carried(page);
  return { idx: Number(idx), tabId: String(tabId) };
}

/** Presses Back or Forward; done once the browser stands there and the entry is the active tab's. */
export async function press(page: Page, way: "back" | "forward"): Promise<void> {
  const before = await entry(page);
  await (way === "back" ? page.goBack() : page.goForward());
  await expect
    .poll(() => entry(page))
    .toEqual({ idx: before.idx + (way === "back" ? -1 : 1), tabId: before.tabId });
}
