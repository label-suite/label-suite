/**
 * What a route declares about its workspace tab (workspace-tabs design D2):
 * its page kind, how its title is made, where its task id comes from, its
 * icon, its identity rule and whether it reports unsaved changes. The tab
 * layer defines the shape only; every value comes from the route, so the
 * layer never lists page kinds (Hard Rule 5). React Router types `handle` as
 * unknown, so the declaration is checked here instead of asserted.
 */
import type { NavKey } from "@/components/app-shell/types";

import { NAV_KEYS } from "../route-declaration";

/** The four chip tones; each maps to one token pair in the tab view (ui-design §元件與 design token). */
export const chipTones = ["neutral", "warning", "primary", "info"] as const;

export type ChipTone = (typeof chipTones)[number];

/** One chip: its appShell key and its tone. */
export interface ChipValue {
  /** Translation key of the chip text (`devTabFixtures:` prefixed for fixtures). */
  key: string;
  /** Which of the four tones it is drawn in. */
  tone: ChipTone;
}

/** How a page with a chip picks it from the URL. */
export interface ChipRule {
  /** The query parameter whose value picks the chip. */
  param: string;
  /** Parameter value -> chip. */
  values: Readonly<Record<string, ChipValue>>;
  /** The chip when the parameter is absent or has a value not listed. */
  fallback: ChipValue;
  /** Interpolation name -> the query parameter that fills it (the dry run's round). */
  interpolate?: Readonly<Record<string, string>>;
}

/** The title of a page with a chip: the rule, and the page kind's name for the filter. */
export interface ChipTitle {
  /** How the chip is picked. */
  chip: ChipRule;
  /** Translation key of the page kind's name, matched by the overview filter. */
  kindNameKey: string;
}

/**
 * How two locations are told apart: by the whole view state (path plus the
 * sorted, non-empty query), one per kind, or by the path plus the named
 * query parameters.
 */
export type IdentityRule = "viewState" | "single" | { params: readonly string[] };

/** A route's `handle.workspaceTab`. */
export interface WorkspaceTabDeclaration {
  /** The page kind, an id the tab layer never enumerates. */
  kind: string;
  /** A page-name translation key (no chip), or a chip rule. */
  title: string | ChipTitle;
  /** The route parameter holding the task id, the last step of the name fallback. */
  taskIdParam?: string;
  /** The sidebar item whose icon the tab shows. */
  iconNavKey: NavKey;
  /** How locations of this kind are deduplicated. */
  identity: IdentityRule;
  /** Whether the page reports unsaved changes. */
  reportsUnsaved: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function readChipValue(value: unknown): ChipValue | null {
  if (!isRecord(value) || !isText(value.key)) return null;
  const tone = chipTones.find((candidate) => candidate === value.tone);
  return tone === undefined ? null : { key: value.key, tone };
}

function readTextRecord(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, string> = {};
  for (const [name, text] of Object.entries(value)) {
    if (!isText(text)) return null;
    result[name] = text;
  }
  return result;
}

function readChipRule(value: unknown): ChipRule | null {
  if (!isRecord(value) || !isText(value.param) || !isRecord(value.values)) return null;
  const fallback = readChipValue(value.fallback);
  const values: Record<string, ChipValue> = {};
  for (const [name, chip] of Object.entries(value.values)) {
    const read = readChipValue(chip);
    if (read === null) return null;
    values[name] = read;
  }
  if (fallback === null) return null;
  if (value.interpolate === undefined) return { param: value.param, values, fallback };
  const interpolate = readTextRecord(value.interpolate);
  return interpolate === null ? null : { param: value.param, values, fallback, interpolate };
}

function readTitle(value: unknown): string | ChipTitle | null {
  if (isText(value)) return value;
  if (!isRecord(value) || !isText(value.kindNameKey)) return null;
  const chip = readChipRule(value.chip);
  return chip === null ? null : { chip, kindNameKey: value.kindNameKey };
}

/** An identity rule read from untyped data, or null when it is not one. */
export function readIdentity(value: unknown): IdentityRule | null {
  if (value === "viewState" || value === "single") return value;
  if (!isRecord(value) || !Array.isArray(value.params)) return null;
  const params: unknown[] = value.params;
  return params.every(isText) ? { params: params.filter(isText) } : null;
}

/** One handle's declaration, or null when it has none or it is not valid. */
function readOne(handle: unknown): WorkspaceTabDeclaration | null {
  if (!isRecord(handle) || !isRecord(handle.workspaceTab)) return null;
  const declared = handle.workspaceTab;
  const title = readTitle(declared.title);
  const identity = readIdentity(declared.identity);
  const iconNavKey = NAV_KEYS.find((key) => key === declared.iconNavKey);
  const taskIdParam = declared.taskIdParam;
  if (
    !isText(declared.kind) ||
    title === null ||
    identity === null ||
    iconNavKey === undefined ||
    typeof declared.reportsUnsaved !== "boolean" ||
    (taskIdParam !== undefined && !isText(taskIdParam))
  ) {
    return null;
  }
  return {
    kind: declared.kind,
    title,
    ...(taskIdParam === undefined ? {} : { taskIdParam }),
    iconNavKey,
    identity,
    reportsUnsaved: declared.reportsUnsaved,
  };
}

/**
 * The deepest valid workspace-tab declaration among the matched routes' handles.
 *
 * @param handles The `handle` of every matched route, outermost first.
 * @returns The declaration, or null when no route declares a valid one.
 */
export function readWorkspaceTabDeclaration(
  handles: readonly unknown[],
): WorkspaceTabDeclaration | null {
  for (const handle of [...handles].reverse()) {
    const declaration = readOne(handle);
    if (declaration !== null) return declaration;
  }
  return null;
}
