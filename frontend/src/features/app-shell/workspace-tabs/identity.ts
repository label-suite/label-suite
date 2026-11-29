/**
 * The identity key that decides whether a location is already open
 * (workspace-tabs design D2; spec 07-02 同一性規則表). Computed from the URL
 * and the stored rule alone, so restored and recently closed entries compare
 * the same way as a fresh arrival.
 */
import { queryOf, type TabDisplay } from "./tab-model";

/** The path of a same-site URL, without its query. */
export function pathOf(url: string): string {
  const index = url.indexOf("?");
  return index === -1 ? url : url.slice(0, index);
}

/** Non-empty query pairs, sorted by name then value. */
function sortedPairs(url: string): string[] {
  return [...queryOf(url).entries()]
    .filter(([, value]) => value !== "")
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .sort();
}

/**
 * The key two locations share exactly when they are the same tab:
 * - `viewState`: the path plus the sorted, non-empty query;
 * - `single`: the kind alone, so the kind has one tab;
 * - `{ params }`: the path (which holds the task) plus the named query values.
 */
export function identityKey(display: TabDisplay, url: string): string {
  const { identity, kind } = display;
  if (identity === "single") return JSON.stringify([kind]);
  if (identity === "viewState") return JSON.stringify([kind, pathOf(url), ...sortedPairs(url)]);
  const query = queryOf(url);
  const values = identity.params.map((param) => [param, query.get(param) ?? ""]);
  return JSON.stringify([kind, pathOf(url), ...values]);
}
