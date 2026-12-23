/**
 * The identity key that decides whether a location is already open
 * (workspace-tabs design D2; spec 07-02 同一性規則表). Computed from the URL
 * and the stored rule alone, so restored and recently closed entries compare
 * the same way as a fresh arrival.
 */
import type { IdentityParam } from "./declaration";
import { queryOf, type TabDisplay, type WorkspaceTab } from "./tab-model";

/** What the identity of a location is computed from; a route's declaration has both too. */
type IdentitySource = Pick<TabDisplay, "kind" | "identity">;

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

/** The parameter's name and the value it is compared by. */
function comparedParam(param: IdentityParam, query: URLSearchParams): [string, string] {
  if (typeof param === "string") return [param, query.get(param) ?? ""];
  const value = query.get(param.name);
  return [param.name, param.values.find((each) => each === value) ?? param.default];
}

/**
 * The key two locations share exactly when they are the same tab:
 * - `viewState`: the path plus the sorted, non-empty query;
 * - `single`: the kind alone, so the kind has one tab;
 * - `{ params }`: the path plus the named query values, or their defaults.
 */
export function identityKey(display: IdentitySource, url: string): string {
  const { identity, kind } = display;
  if (identity === "single") return JSON.stringify([kind]);
  if (identity === "viewState") return JSON.stringify([kind, pathOf(url), ...sortedPairs(url)]);
  const query = queryOf(url);
  const values = identity.params.map((param) => comparedParam(param, query));
  return JSON.stringify([kind, pathOf(url), ...values]);
}

/**
 * Whether `url` is `tab`'s own page with, at most, other content: the page
 * declares `{ params }` and both identities are equal. Always false for a page
 * told apart another way, whose rules do not change (workspace-tab-content
 * design D1).
 */
export function isSameParamsTab(
  tab: Pick<WorkspaceTab, "display" | "url">,
  arrival: IdentitySource,
  url: string,
): boolean {
  if (typeof arrival.identity === "string") return false;
  return identityKey(tab.display, tab.url) === identityKey(arrival, url);
}
