/**
 * The whole configuration between the store and the settings editor (design
 * D1, D2; system-design §前端要遵守的技術約束 第 4、5 條).
 *
 * - `toConfigDocument` builds `{ input_type, item_names?, outputs }` from the
 *   draft; `fromConfigDocument` is its inverse, called only after
 *   `validateTaskConfig` found no problem.
 * - `normalizeConfigDocument` cleans each output's settings the way #760 cleans
 *   settings read in from elsewhere, before the checker sees them (S153).
 * - `parseConfigText` and `serializeConfig` are the two text formats; both go
 *   through the `yaml` package (core or JSON schema, no custom tags, unique
 *   keys, at most 100 alias expansions), so a syntax error always has a line
 *   and a column.
 *
 * Which keys exist follows the declarations only (Hard Rule 5): item names by
 * the catalog's item-name counts, the source record by `entitySource`.
 */
import { stringify } from "yaml";

import { normalizeLoadedSettings, turnedOff, type OutputSettingsValue } from "./output-config";
import { parseConfigText } from "./config-text";
import type { TaskConfigCatalog } from "./validate-task-config";

export { parseConfigText };
export type { ConfigFormat, ConfigSyntaxError, ParsedConfig, SyntaxErrorKind } from "./config-text";

/** What the document is built from: the part of the draft it mirrors. */
export interface ConfigDraft {
  /** The first step's input type key. */
  inputTypeKey: string | null;
  /** The first step's output type keys, in the chosen order. */
  outputTypeKeys: readonly string[];
  /** Each chosen output type's settings, without the entity-source record. */
  outputSettings: Readonly<Record<string, OutputSettingsValue>>;
  /** The item-name card's text as typed; empty when the input type has no names. */
  itemNames: readonly string[];
}

/** One output of the whole configuration. */
export interface ConfigOutput {
  /** The output type's key. */
  type: string;
  /** Its settings fragment. */
  config: Record<string, unknown>;
}

/** The whole configuration, keyed as data in snake_case (clarification Q14). */
export interface ConfigDocument {
  /** The first step's input type key. */
  input_type: string | null;
  /** The item names, only for an input type that has them. */
  item_names?: string[];
  /** The outputs, in the chosen order. */
  outputs: ConfigOutput[];
}

/** What a checked document writes back to the store, all at once. */
export interface ConfigValues {
  /** Each output type's settings, without the entity-source record. */
  outputSettings: Record<string, OutputSettingsValue>;
  /** The item names; empty when the document has none. */
  itemNames: string[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function declarationOf(catalog: TaskConfigCatalog, key: unknown) {
  if (typeof key !== "string" || !Object.hasOwn(catalog.declarations, key)) return undefined;
  return catalog.declarations[key];
}

/**
 * The whole configuration of the draft. The outputs follow the chosen order;
 * `item_names` appears only when the input type has item names, holding the
 * card's text as typed; an output type whose declared entity source is also
 * chosen records it under the declared key (the integrated mode). The draft is
 * not changed.
 */
export function toConfigDocument(draft: ConfigDraft, catalog: TaskConfigCatalog): ConfigDocument {
  const chosen = new Set(draft.outputTypeKeys);
  const outputs = draft.outputTypeKeys.flatMap((key): ConfigOutput[] => {
    const settings = draft.outputSettings[key];
    if (settings === undefined) return [];
    const config: Record<string, unknown> = structuredClone({ ...settings });
    const source = declarationOf(catalog, key)?.entitySource ?? null;
    if (source !== null && chosen.has(source.outputType)) config[source.key] = source.outputType;
    return [{ type: key, config }];
  });
  const named =
    draft.inputTypeKey !== null && Object.hasOwn(catalog.itemNameCounts, draft.inputTypeKey);
  return {
    input_type: draft.inputTypeKey,
    ...(named ? { item_names: [...draft.itemNames] } : {}),
    outputs,
  };
}

/** One output's settings without its entity-source record, which the choice implies. */
function storedSettings(catalog: TaskConfigCatalog, type: string, config: unknown) {
  if (!isRecord(config)) return {};
  const source = declarationOf(catalog, type)?.entitySource ?? null;
  return Object.fromEntries(
    Object.entries(config)
      .filter(([key]) => source === null || key !== source.key)
      .map(([key, value]) => [key, structuredClone(value)]),
  );
}

/**
 * The inverse of `toConfigDocument`: the store values of a document that
 * `validateTaskConfig` has passed. The entity-source record is dropped, since
 * the first step's choice implies it. The document is not changed.
 */
export function fromConfigDocument(document: unknown, catalog: TaskConfigCatalog): ConfigValues {
  if (!isRecord(document)) return { outputSettings: {}, itemNames: [] };
  const outputs = Array.isArray(document.outputs) ? document.outputs : [];
  const outputSettings = Object.fromEntries(
    outputs.flatMap((item: unknown): [string, OutputSettingsValue][] => {
      if (!isRecord(item) || typeof item.type !== "string") return [];
      return [[item.type, storedSettings(catalog, item.type, item.config)]];
    }),
  );
  const names = document.item_names;
  const itemNames = Array.isArray(names)
    ? names.filter((name: unknown): name is string => typeof name === "string")
    : [];
  return { outputSettings, itemNames };
}

/**
 * A document read in from text, each known output's settings cleaned as #760
 * cleans settings read in from elsewhere: retired keys removed and a missing
 * field given its default in the current language (S153). Anything it cannot
 * read is left for the checker. The input is not changed.
 */
export function normalizeConfigDocument(document: unknown, catalog: TaskConfigCatalog): unknown {
  if (!isRecord(document) || !Array.isArray(document.outputs)) return structuredClone(document);
  const outputs = document.outputs.map((item: unknown) => {
    if (!isRecord(item)) return structuredClone(item);
    const declaration = declarationOf(catalog, item.type);
    if (declaration === undefined || !isRecord(item.config)) return structuredClone(item);
    return { ...structuredClone(item), config: normalizeLoadedSettings(declaration, item.config) };
  });
  return { ...structuredClone(document), outputs };
}

/**
 * The output types of `outputTypeKeys`, in that order, whose settings in
 * `document` turn off a switch the platform keeps on (spec 03-02 S274). Reads
 * the document as parsed: after `normalizeConfigDocument` they are all on.
 */
export function keptOnTypes(
  document: unknown,
  outputTypeKeys: readonly string[],
  catalog: TaskConfigCatalog,
): string[] {
  const outputs: unknown[] =
    isRecord(document) && Array.isArray(document.outputs) ? document.outputs : [];
  return outputTypeKeys.filter((key) => {
    const declaration = declarationOf(catalog, key);
    return outputs.some(
      (item) =>
        declaration !== undefined &&
        isRecord(item) &&
        item.type === key &&
        isRecord(item.config) &&
        turnedOff(declaration, item.config).length > 0,
    );
  });
}

/**
 * The text of a value in one format. YAML uses the core schema, which quotes a
 * string such as `"001"` that would read back as another type, and never
 * writes aliases; JSON is indented by two spaces.
 */
export function serializeConfig(value: unknown, format: "yaml" | "json"): string {
  if (format === "json") return JSON.stringify(value, null, 2);
  return stringify(value, { schema: "core", aliasDuplicateObjects: false });
}
