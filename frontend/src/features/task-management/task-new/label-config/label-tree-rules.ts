/**
 * The settings checks of a `label_tree` field (design D5). The backend's twin is
 * `backend/app/modules/task/label_tree_rules.py`; both answer the shared case list
 * `backend/tests/unit/task/output_settings_cases.json`.
 *
 * The tree is walked with a loop, never recursion, and the walk stops at
 * `maxNodes + 1` visits, so a huge or deeply nested value costs at most that
 * many visits. The value is checked as it is, without normalising it first: a
 * coloured branch is `branch_color` and `children` that are not an array are
 * `wrong_type`; neither is fixed silently.
 */
import type { LabelTreeField } from "@/api/generated/label-suite.schemas";

import type { SettingsPath, SettingsProblemCode } from "./validate-label-config";

type Found = [SettingsPath, SettingsProblemCode][];

/** A label colour: `#RRGGBB` in either case. */
export const LABEL_COLOR = /^#[0-9A-Fa-f]{6}$/;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Code points, as the backend's `len()` counts them. */
function codePoints(value: string): number {
  return Array.from(value).length;
}

function textProblems(path: SettingsPath, value: unknown, limit: number): Found {
  if (typeof value !== "string") return [[path, "wrong_type"]];
  if (value.trim() === "") return [[path, "blank_item"]];
  return codePoints(value) > limit ? [[path, "too_long"]] : [];
}

function colorProblems(path: SettingsPath, node: Readonly<Record<string, unknown>>): Found {
  const color = node.color;
  const children = node.children;
  const isBranch = Array.isArray(children) && children.length > 0;
  if (isBranch && color !== null && color !== undefined) {
    return [[[...path, "color"], "branch_color"]];
  }
  if (color === null || color === undefined) return [];
  if (typeof color !== "string") return [[[...path, "color"], "wrong_type"]];
  return LABEL_COLOR.test(color) ? [] : [[[...path, "color"], "invalid_color"]];
}

function nodeProblems(
  path: SettingsPath,
  node: Readonly<Record<string, unknown>>,
  seen: Set<string>,
  limit: number,
): Found {
  const found = textProblems([...path, "name"], node.name, limit);
  found.push(...colorProblems(path, node));
  const id = node.id;
  found.push(...textProblems([...path, "id"], id, limit));
  if (typeof id === "string" && id.trim() !== "") {
    if (seen.has(id)) found.push([[...path, "id"], "duplicate_id"]);
    seen.add(id);
  }
  if (!Array.isArray(node.children)) found.push([[...path, "children"], "wrong_type"]);
  return found;
}

type Visit = [SettingsPath, unknown, number];

function childVisits(path: SettingsPath, children: unknown, depth: number): Visit[] {
  if (!Array.isArray(children)) return [];
  return children
    .map((child: unknown, i): Visit => [[...path, "children", i], child, depth + 1])
    .reverse();
}

/**
 * Returns the problems of one `label_tree` value, in depth-first walk order.
 *
 * A node on level `maxDepth + 1` is `too_deep` and its subtree is not walked,
 * so a branch reports only its shallowest such node; the node after `maxNodes`
 * adds one `too_many_nodes` at `path` and ends the walk. An id or a name is
 * `blank_item` when blank and `too_long` over `maxTextLength` code points; a
 * later repeated id is `duplicate_id`; a branch with a colour is only
 * `branch_color`. The caller sorts one field's problems by code order and turns
 * an empty required tree into `required`. A pure function.
 *
 * @param field the declared field and its three limits
 * @param path the field's path in the fragment, e.g. `["label_options"]`
 * @param value the tree, normally an array of nodes; not `null`
 */
export function validateLabelTree(
  field: LabelTreeField,
  path: SettingsPath,
  value: unknown,
): Found {
  if (!Array.isArray(value)) return [[path, "wrong_type"]];
  const found: Found = [];
  const seen = new Set<string>();
  const stack: Visit[] = value.map((node: unknown, i): Visit => [[...path, i], node, 1]).reverse();
  let visited = 0;
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const [nodePath, node, depth] = next;
    visited += 1;
    if (visited > field.maxNodes) {
      found.push([path, "too_many_nodes"]);
      break;
    }
    if (depth > field.maxDepth) {
      found.push([nodePath, "too_deep"]);
      continue;
    }
    if (!isRecord(node)) {
      found.push([nodePath, "wrong_type"]);
      continue;
    }
    found.push(...nodeProblems(nodePath, node, seen, field.maxTextLength));
    stack.push(...childVisits(nodePath, node.children, depth));
  }
  return found;
}
