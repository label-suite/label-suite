/**
 * What the answer controls read from an output type's declared fields and its
 * settings, each by the kind of a field, never by the output type (Hard Rule
 * 5). The settings come from a file or the platform, so every value is looked
 * at before it is used; one of another shape reads as nothing set.
 */
import { paintColor, UNLISTED_COLOR } from "./entity-palette";

/** A declared settings field, as far as the controls look at it. */
export interface AnswerField {
  /** Its key in the settings. */
  readonly key: string;
  /** Its kind, which decides what its value is. */
  readonly kind: string;
  /** Where a `dimension` keeps its four parts; null or absent for any other kind. */
  readonly dimensionKeys?: { name: string; min: string; max: string; step: string } | null;
}

/** An output type's settings, keyed by its fields. */
export type AnswerSettings = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The value of the first field of one of `kinds`; undefined without one. */
function valueOf(
  fields: readonly AnswerField[],
  settings: AnswerSettings,
  ...kinds: string[]
): unknown {
  const field = fields.find((entry) => kinds.includes(entry.kind));
  return field === undefined ? undefined : settings[field.key];
}

/** A label list setting's names and stored colours, in order; malformed rows are skipped. */
export function labelsOf(value: unknown): { name: string; color: string | null }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) =>
    isRecord(item) && typeof item.name === "string" && item.name.trim() !== ""
      ? [{ name: item.name, color: typeof item.color === "string" ? item.color : null }]
      : [],
  );
}

/** The colour to paint for a label of `labels`; its own grey for an unknown one. */
export function colorFor(
  labels: readonly { name: string; color: string | null }[],
  name: string,
): string {
  const found = labels.find((entry) => entry.name === name);
  return found === undefined ? UNLISTED_COLOR : paintColor(found.color);
}

/** The labels to choose from: the first label field's, a list or a tree's roots. */
export function labelSettings(
  fields: readonly AnswerField[],
  settings: AnswerSettings,
): { name: string; color: string | null }[] {
  return labelsOf(valueOf(fields, settings, "label_list", "label_tree"));
}

/** Where a drag lands: the choice field's value; `character` when it has none. */
export function snapSetting(fields: readonly AnswerField[], settings: AnswerSettings): string {
  const value = valueOf(fields, settings, "choice");
  return typeof value === "string" ? value : "character";
}

/**
 * Whether marks may overlap: the switch among `fields`, off when it is not
 * set. The caller leaves the shared 「允許無法判定」 switch out of `fields`.
 */
export function allowsOverlap(fields: readonly AnswerField[], settings: AnswerSettings): boolean {
  return valueOf(fields, settings, "boolean") === true;
}

/** One dimension as its settings write it; the control decides what is usable. */
export interface DimensionSetting {
  /** Its name. */
  name: unknown;
  /** Its lower bound. */
  min: unknown;
  /** Its upper bound. */
  max: unknown;
  /** The distance of two stops. */
  step: unknown;
}

/** The dimensions of a `dimension` field (four flat keys) or a `dimension_list` field. */
export function dimensionSettings(
  fields: readonly AnswerField[],
  settings: AnswerSettings,
): DimensionSetting[] {
  return fields.flatMap(({ key, kind, dimensionKeys: keys }): DimensionSetting[] => {
    if (kind === "dimension" && keys != null) {
      return [
        {
          name: settings[keys.name],
          min: settings[keys.min],
          max: settings[keys.max],
          step: settings[keys.step],
        },
      ];
    }
    const list = kind === "dimension_list" ? settings[key] : undefined;
    return Array.isArray(list)
      ? list.filter(isRecord).map(({ name, min, max, step }) => ({ name, min, max, step }))
      : [];
  });
}

/** The two instruction texts, in field order; blank for one that is not a text. */
export function instructionSettings(
  fields: readonly AnswerField[],
  settings: AnswerSettings,
): { input: string; output: string } {
  const [input = "", output = ""] = fields
    .filter((field) => field.kind === "text")
    .map((field) => settings[field.key])
    .map((value) => (typeof value === "string" ? value : ""));
  return { input, output };
}

/** The one number setting, a length or a count; 0 when it sets no limit. */
export function numberSetting(fields: readonly AnswerField[], settings: AnswerSettings): number {
  const value = valueOf(fields, settings, "number");
  return typeof value === "number" && value > 0 ? value : 0;
}

/** The semantic types of a relation. */
export function relationTypeSettings(
  fields: readonly AnswerField[],
  settings: AnswerSettings,
): string[] {
  const value = valueOf(fields, settings, "tag_list");
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
}

/** One node of a label tree. */
export interface TreeNode {
  /** The stable id. */
  id: string;
  /** The display name as typed. */
  name: string;
  /** The colour; null for a branch. */
  color: string | null;
  /** The children, in order. */
  children: TreeNode[];
}

/** Where a node is: its index on each level from the roots. */
export type NodePath = readonly number[];

/** The tree in `value`; anything that is not a node list is read as empty. */
export function readTree(value: unknown): TreeNode[] {
  if (!Array.isArray(value)) return [];
  return value.map((item: unknown) => {
    const node = isRecord(item) ? item : {};
    return {
      id: typeof node.id === "string" ? node.id : "",
      name: typeof node.name === "string" ? node.name : "",
      color: typeof node.color === "string" ? node.color : null,
      children: readTree(node.children),
    };
  });
}

/** Every node in pre-order, with its path. */
export function walk(tree: readonly TreeNode[], prefix: NodePath = []): [NodePath, TreeNode][] {
  return tree.flatMap((node, index): [NodePath, TreeNode][] => {
    const path = [...prefix, index];
    return [[path, node], ...walk(node.children, path)];
  });
}

/** One node of a label tree to choose from. */
export interface SelectorNode {
  /** The node id, what is selected. */
  id: string;
  /** Its display name. */
  name: string;
  /** Its names from the root, 「emotion › joy」. */
  path: string;
  /** Its level, roots being 1. */
  depth: number;
}

/** A node with the ids from its root on, as a dataset's label paths write them. */
export interface TreeOption extends SelectorNode {
  /** The ids from the root to the node itself. */
  idPath: readonly string[];
}

/** Every node of the label tree in pre-order, with its full name path. */
export function treeOptions(
  fields: readonly AnswerField[],
  settings: AnswerSettings,
): TreeOption[] {
  const found = new Map<string, TreeOption>();
  for (const [path, node] of walk(readTree(valueOf(fields, settings, "label_tree")))) {
    const parent = found.get(path.slice(0, -1).join("."));
    found.set(path.join("."), {
      id: node.id,
      name: node.name === "" ? node.id : node.name,
      path: parent === undefined ? node.name : `${parent.path} › ${node.name}`,
      depth: path.length,
      idPath: [...(parent?.idPath ?? []), node.id],
    });
  }
  return [...found.values()];
}
