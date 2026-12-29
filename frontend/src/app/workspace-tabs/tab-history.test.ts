/**
 * Which tab a history entry belongs to, kept on the entry itself
 * (tab-history-back system-design §主人記在哪裡, §寫主人). The module knows
 * whether it is watching, so every test loads a fresh one.
 */
import type { Location } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TabHistory = typeof import("./tab-history");

let tabHistory: TabHistory;

/** The location the router would give for `url` with `key`. */
function locationAt(url: string, key: string): Location {
  const { pathname, search } = new URL(url, "http://localhost");
  return { pathname, search, hash: "", state: null, key, mask: undefined };
}

/** The browser's current entry. */
function entry(): unknown {
  return window.history.state;
}

beforeEach(async () => {
  vi.resetModules();
  tabHistory = await import("./tab-history");
  window.history.replaceState({ usr: { notice: 1 }, key: "k1", idx: 3 }, "", "/list?page=2");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("markEntry and readEntryTab", () => {
  it("writes the tab beside the router's own fields, and reads it back", () => {
    tabHistory.watchTabHistory();
    const here = locationAt("/list?page=2", "k1");
    expect(tabHistory.readEntryTab(here)).toBeNull();

    tabHistory.markEntry(here, "tab-a");

    expect(entry()).toEqual({ usr: { notice: 1 }, key: "k1", idx: 3, tabId: "tab-a" });
    expect(window.location.pathname + window.location.search).toBe("/list?page=2");
    expect(tabHistory.readEntryTab(here)).toBe("tab-a");
  });

  it("keeps what another part wrote on the entry, as an invitation link does", () => {
    window.history.replaceState({ key: "k1", idx: 3, taskInvitationTaken: true }, "");
    tabHistory.watchTabHistory();

    tabHistory.markEntry(locationAt("/list?page=2", "k1"), "tab-a");

    expect(entry()).toEqual({ key: "k1", idx: 3, taskInvitationTaken: true, tabId: "tab-a" });
  });

  it("takes an entry without a key as the router's default one, as after a page load", () => {
    window.history.replaceState({ idx: 0 }, "", "/list");
    tabHistory.watchTabHistory();
    const here = locationAt("/list", "default");

    tabHistory.markEntry(here, "tab-a");

    expect(entry()).toEqual({ idx: 0, tabId: "tab-a" });
    expect(tabHistory.readEntryTab(here)).toBe("tab-a");
  });

  it.each([
    ["another path", "/other?page=2", "k1"],
    ["another query", "/list?page=3", "k1"],
    ["another key", "/list?page=2", "k2"],
  ])("neither reads nor writes for a location that is not this entry: %s", (_name, url, key) => {
    window.history.replaceState({ key: "k1", idx: 3, tabId: "tab-a" }, "", "/list?page=2");
    tabHistory.watchTabHistory();

    tabHistory.markEntry(locationAt(url, key), "tab-b");

    expect(entry()).toEqual({ key: "k1", idx: 3, tabId: "tab-a" });
    expect(tabHistory.readEntryTab(locationAt(url, key))).toBeNull();
  });

  it("does neither while the browser's history is not watched, as under a memory router", () => {
    const here = locationAt("/list?page=2", "k1");

    tabHistory.markEntry(here, "tab-a");

    expect(entry()).toEqual({ usr: { notice: 1 }, key: "k1", idx: 3 });
    window.history.replaceState({ key: "k1", tabId: "tab-a" }, "");
    expect(tabHistory.readEntryTab(here)).toBeNull();
  });

  it("reads a tab id that is not a text as none", () => {
    window.history.replaceState({ key: "k1", tabId: 7 }, "");
    tabHistory.watchTabHistory();

    expect(tabHistory.readEntryTab(locationAt("/list?page=2", "k1"))).toBeNull();
  });

  it("writes only when the owner changes", () => {
    tabHistory.watchTabHistory();
    const here = locationAt("/list?page=2", "k1");
    tabHistory.markEntry(here, "tab-a");
    const write = vi.spyOn(window.history, "replaceState");

    tabHistory.markEntry(here, "tab-a");
    expect(write).not.toHaveBeenCalled();

    tabHistory.markEntry(here, "tab-b");
    expect(write.mock.calls).toEqual([
      [{ usr: { notice: 1 }, key: "k1", idx: 3, tabId: "tab-b" }, ""],
    ]);
  });

  it("goes on when the browser refuses the write", () => {
    tabHistory.watchTabHistory();
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new DOMException("too many calls", "SecurityError");
    });

    expect(() => {
      tabHistory.markEntry(locationAt("/list?page=2", "k1"), "tab-a");
    }).not.toThrow();
    expect(entry()).toEqual({ usr: { notice: 1 }, key: "k1", idx: 3 });
  });
});
