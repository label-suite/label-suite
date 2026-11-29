/**
 * The stored copy of the tabs (workspace-tabs design D1). It holds exactly
 * the fields of the design's table and nothing a page typed (Hard Rule 6).
 * Reading treats a different version or shape as no data, and drops every
 * tab or closed entry whose URL is not a same-site path (Hard Rule 9).
 */
import type { NavKey } from "@/components/app-shell/types";

import { chipTones, readIdentity } from "./declaration";
import { NAV_KEYS } from "../route-declaration";
import type {
  ClosedTab,
  TabDisplay,
  TaskName,
  WorkspaceTab,
  WorkspaceTabsState,
} from "./tab-model";

/** The format version; a stored copy with another one is ignored. */
export const FORMAT_VERSION = 1;

/** A restored copy: whose it is, and the tabs. */
export interface RestoredTabs {
  /** The signed-in user the copy belongs to. */
  ownerId: string;
  /** The restored state; blocked marks are never stored, so none come back. */
  state: WorkspaceTabsState;
}

/**
 * A same-site path: one leading `/`, not `//` or `/\` (which browsers read as
 * another host), no scheme, and no control or whitespace characters, which
 * browsers strip before parsing (so `/\t/evil` would become `//evil`).
 */
export function isSameSitePath(url: unknown): url is string {
  if (typeof url !== "string" || !url.startsWith("/")) return false;
  if (url[1] === "/" || url[1] === "\\") return false;
  return !/[\s\u0000-\u001f\u007f]/u.test(url);
}

/** The stored copy as a JSON string. */
export function serializeWorkspaceTabs(state: WorkspaceTabsState, ownerId: string): string {
  const tabs = state.tabs.map((tab) => ({
    id: tab.id,
    url: tab.url,
    display: tab.display,
    taskName: { zh: tab.taskName.zh, en: tab.taskName.en },
    taskId: tab.taskId,
    lastActiveAt: tab.lastActiveAt,
    unsaved: tab.unsaved,
    scrollY: tab.scrollY,
  }));
  const recentlyClosed = state.recentlyClosed.map((entry) => ({
    url: entry.url,
    display: entry.display,
    taskName: { zh: entry.taskName.zh, en: entry.taskName.en },
    taskId: entry.taskId,
  }));
  return JSON.stringify({
    version: FORMAT_VERSION,
    ownerId,
    tabs,
    activeId: state.activeId,
    recentlyClosed,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function textOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function readTitle(value: unknown): TabDisplay["title"] | null {
  if (!isRecord(value)) return null;
  if (isText(value.pageNameKey)) return { pageNameKey: value.pageNameKey };
  const tone = chipTones.find((candidate) => candidate === value.chipTone);
  const values = value.chipValues;
  if (!isText(value.chipKey) || !isText(value.kindNameKey) || tone === undefined) return null;
  if (!isRecord(values) || !Object.values(values).every((each) => typeof each === "string")) {
    return null;
  }
  return {
    chipKey: value.chipKey,
    chipValues: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])),
    chipTone: tone,
    kindNameKey: value.kindNameKey,
  };
}

function readDisplay(value: unknown): TabDisplay | null {
  if (!isRecord(value) || !isText(value.kind) || typeof value.reportsUnsaved !== "boolean") {
    return null;
  }
  const title = readTitle(value.title);
  const identity = readIdentity(value.identity);
  const iconNavKey: NavKey | undefined = NAV_KEYS.find((key) => key === value.iconNavKey);
  if (title === null || identity === null || iconNavKey === undefined) return null;
  return { kind: value.kind, title, iconNavKey, identity, reportsUnsaved: value.reportsUnsaved };
}

function readTaskName(value: unknown): TaskName | null {
  if (!isRecord(value) || !textOrNull(value.zh) || !textOrNull(value.en)) return null;
  return { zh: value.zh, en: value.en };
}

/** One closed entry, or null when its shape is wrong or its URL is not same-site. */
function readClosed(value: unknown): ClosedTab | null {
  if (!isRecord(value) || !isSameSitePath(value.url) || !textOrNull(value.taskId)) return null;
  const display = readDisplay(value.display);
  const taskName = readTaskName(value.taskName);
  if (display === null || taskName === null) return null;
  return { url: value.url, display, taskName, taskId: value.taskId };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** One tab, or null when its shape is wrong or its URL is not same-site. */
function readTab(value: unknown): WorkspaceTab | null {
  const closed = readClosed(value);
  if (closed === null || !isRecord(value) || !isText(value.id)) return null;
  const { lastActiveAt, unsaved, scrollY } = value;
  if (!isFiniteNumber(lastActiveAt) || !isFiniteNumber(scrollY) || typeof unsaved !== "boolean") {
    return null;
  }
  return { ...closed, id: value.id, lastActiveAt, unsaved, scrollY };
}

function notNull<T>(value: T | null): value is T {
  return value !== null;
}

/**
 * The stored copy read back, or null when there is none, it is not JSON, or
 * its version or top-level shape is wrong. Invalid entries are dropped one
 * by one; an active id that points at no remaining tab becomes null.
 */
export function parseWorkspaceTabs(raw: string | null): RestoredTabs | null {
  if (raw === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.version !== FORMAT_VERSION || !isText(data.ownerId)) return null;
  if (!Array.isArray(data.tabs) || !Array.isArray(data.recentlyClosed)) return null;
  const tabEntries: unknown[] = data.tabs;
  const closedEntries: unknown[] = data.recentlyClosed;
  const tabs = tabEntries.map(readTab).filter(notNull);
  const recentlyClosed = closedEntries.map(readClosed).filter(notNull);
  const activeId = tabs.some((tab) => tab.id === data.activeId) ? String(data.activeId) : null;
  return {
    ownerId: data.ownerId,
    state: { tabs, activeId, recentlyClosed, blockedIds: [] },
  };
}
