/**
 * What a route declares about its workspace tab (workspace-tabs design D2):
 * its page kind, how its title is made, where its task id comes from, its
 * icon, its identity rule and whether it reports unsaved changes. The tab
 * layer defines the shape only; every value comes from the route, so the
 * layer never lists page kinds (Hard Rule 5). React Router types `handle` as
 * unknown, so the declaration is checked here instead of asserted.
 */
import type { NavKey } from "@/components/app-shell/types";
import { isRecord } from "@/lib/type-guards";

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

/**
 * A chip picked by a "prefix plus positive integer" parameter value, such as
 * `r3` (task-detail-overview design D2): the number fills the chip's `name`.
 */
export interface NumberedChip {
  /** The fixed prefix before the number, such as `r`. */
  prefix: string;
  /** The chip shown when the value is the prefix plus a positive integer. */
  chip: ChipValue;
  /** The interpolation name the number fills, such as `round`. */
  name: string;
}

/** How a page with a chip picks it from the URL. */
export interface ChipRule {
  /** The query parameter whose value picks the chip. */
  param: string;
  /** Parameter value -> chip. */
  values: Readonly<Record<string, ChipValue>>;
  /** The chip for a "prefix plus positive integer" value, tried after `values`. */
  numbered?: NumberedChip;
  /** The chip when the parameter is absent or has a value neither listed nor numbered. */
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
 * A query parameter that tells two locations apart: a name alone compares the
 * value as it is; with `values`, a value that is absent, empty or not listed
 * counts as `default` (workspace-tab-content design D2). It decides which tab
 * a location belongs to, never what the user may see.
 */
export type IdentityParam =
  | string
  | {
      /** The query parameter's name. */
      name: string;
      /** The values it may have. */
      values: readonly string[];
      /** The one of `values` that any other value counts as. */
      default: string;
    };

/**
 * How two locations are told apart: by the whole view state (path plus the
 * sorted, non-empty query), one per kind, or by the path plus the named
 * query parameters. With `params`, every other parameter is the page's
 * content: changing it keeps the tab and its page.
 */
export type IdentityRule = "viewState" | "single" | { params: readonly IdentityParam[] };

/** Where the task id is: a route parameter (a string) or a query parameter. */
export type TaskIdParam = string | { query: string };

/** A route's `handle.workspaceTab`. */
export interface WorkspaceTabDeclaration {
  /** The page kind, an id the tab layer never enumerates. */
  kind: string;
  /** A page-name translation key (no chip), or a chip rule. */
  title: string | ChipTitle;
  /** The route or query parameter holding the task id, the last step of the name fallback. */
  taskIdParam?: TaskIdParam;
  /** The sidebar item whose icon the tab shows. */
  iconNavKey: NavKey;
  /** How locations of this kind are deduplicated. */
  identity: IdentityRule;
  /** Whether the page reports unsaved changes. */
  reportsUnsaved: boolean;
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

function readNumbered(value: unknown): NumberedChip | null {
  if (!isRecord(value) || !isText(value.prefix) || !isText(value.name)) return null;
  const chip = readChipValue(value.chip);
  return chip === null ? null : { prefix: value.prefix, chip, name: value.name };
}

function readChipValues(value: unknown): Record<string, ChipValue> | null {
  if (!isRecord(value)) return null;
  const values: Record<string, ChipValue> = {};
  for (const [name, chip] of Object.entries(value)) {
    const read = readChipValue(chip);
    if (read === null) return null;
    values[name] = read;
  }
  return values;
}

/** An optional field: absent is fine, present must read. */
function readOptional<T>(value: unknown, read: (raw: unknown) => T | null): T | null | undefined {
  return value === undefined ? undefined : read(value);
}

function readChipRule(value: unknown): ChipRule | null {
  if (!isRecord(value) || !isText(value.param)) return null;
  const values = readChipValues(value.values);
  const fallback = readChipValue(value.fallback);
  const numbered = readOptional(value.numbered, readNumbered);
  const interpolate = readOptional(value.interpolate, readTextRecord);
  if (values === null || fallback === null || numbered === null || interpolate === null) {
    return null;
  }
  return {
    param: value.param,
    values,
    ...(numbered === undefined ? {} : { numbered }),
    fallback,
    ...(interpolate === undefined ? {} : { interpolate }),
  };
}

function readTaskIdParam(value: unknown): TaskIdParam | null {
  if (isText(value)) return value;
  return isRecord(value) && isText(value.query) ? { query: value.query } : null;
}

function readTitle(value: unknown): string | ChipTitle | null {
  if (isText(value)) return value;
  if (!isRecord(value) || !isText(value.kindNameKey)) return null;
  const chip = readChipRule(value.chip);
  return chip === null ? null : { chip, kindNameKey: value.kindNameKey };
}

function readIdentityParam(value: unknown): IdentityParam | null {
  if (isText(value)) return value;
  if (!isRecord(value) || !isText(value.name) || !Array.isArray(value.values)) return null;
  const listed: unknown[] = value.values;
  const values = listed.filter(isText);
  const fallback = values.find((each) => each === value.default);
  if (values.length !== listed.length || fallback === undefined) return null;
  return { name: value.name, values, default: fallback };
}

/** An identity rule read from untyped data, or null when it is not one. */
export function readIdentity(value: unknown): IdentityRule | null {
  if (value === "viewState" || value === "single") return value;
  if (!isRecord(value) || !Array.isArray(value.params)) return null;
  const params: IdentityParam[] = [];
  for (const each of value.params) {
    const param = readIdentityParam(each);
    if (param === null) return null;
    params.push(param);
  }
  return { params };
}

/** One handle's declaration, or null when it has none or it is not valid. */
function readOne(handle: unknown): WorkspaceTabDeclaration | null {
  if (!isRecord(handle) || !isRecord(handle.workspaceTab)) return null;
  const declared = handle.workspaceTab;
  const title = readTitle(declared.title);
  const identity = readIdentity(declared.identity);
  const iconNavKey = NAV_KEYS.find((key) => key === declared.iconNavKey);
  const taskIdParam = readOptional(declared.taskIdParam, readTaskIdParam);
  if (
    !isText(declared.kind) ||
    title === null ||
    identity === null ||
    iconNavKey === undefined ||
    typeof declared.reportsUnsaved !== "boolean" ||
    taskIdParam === null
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
