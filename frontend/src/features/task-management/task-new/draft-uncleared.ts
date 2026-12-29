/**
 * Saves the browser refused to delete (spec task-creation 「建立成功後一定清掉
 * 瀏覽器裡的資料」): their tab ids are remembered, never their content, so the
 * next opening of the platform deletes them before any save is read.
 */
import type { TabIdStorage } from "./draft-persistence";

/** The localStorage key of the tab ids whose saves are still to be deleted. */
export const UNCLEARED_KEY = "labelSuite.taskNew.uncleared";

/** The tab ids still to be deleted. */
export function unclearedTabs(storage: TabIdStorage | null): string[] {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(UNCLEARED_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Remembers the ids to delete; none forgets them. */
export function rememberUncleared(storage: TabIdStorage | null, ids: readonly string[]): void {
  try {
    if (ids.length === 0) storage?.removeItem(UNCLEARED_KEY);
    else storage?.setItem(UNCLEARED_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Without localStorage the next cleaning of saves no tab claims still deletes them.
  }
}
