/**
 * The step-two settings part of the New Task draft (design D5): which output
 * types keep settings, filling defaults on entering the label settings, and changing
 * one key. Pure transitions over `TaskNewDraft`.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { currentRoles, type TaskNewDraft, type TaskNewStep } from "./draft-transitions";
import { columnsWithRole } from "./field-role";
import type { ConfigDraft } from "./label-config/config-document";
import { regenerateEditor } from "./label-config/config-editor";
import {
  defaultSettings,
  keepAlwaysOn,
  type OutputSettingsValue,
} from "./label-config/output-config";
import { taskConfigCatalog, type TaskConfigCatalog } from "./label-config/validate-task-config";

/** Keeps only the settings of output types still chosen; the rest are dropped. */
export function keepChosenSettings(draft: TaskNewDraft): TaskNewDraft {
  const chosen = new Set(draft.outputTypeKeys);
  const kept = Object.entries(draft.outputSettings).filter(([key]) => chosen.has(key));
  if (kept.length === Object.keys(draft.outputSettings).length) return draft;
  return { ...draft, outputSettings: Object.fromEntries(kept) };
}

/**
 * Gives every chosen output type without settings its declaration's defaults,
 * in the language the options were read in; existing settings stay as they
 * are (design D5). Settings are kept in the chosen order.
 */
export function fillDefaultSettings(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const declarations = new Map(
    (options?.categories ?? []).flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type.settings] as const),
    ),
  );
  const missing = draft.outputTypeKeys.filter(
    (key) => !Object.hasOwn(draft.outputSettings, key) && declarations.has(key),
  );
  if (missing.length === 0) return draft;
  const outputSettings = Object.fromEntries(
    draft.outputTypeKeys.flatMap((key): [string, OutputSettingsValue][] => {
      const existing = draft.outputSettings[key];
      if (existing !== undefined) return [[key, existing]];
      const declaration = declarations.get(key);
      return declaration === undefined ? [] : [[key, defaultSettings(declaration)]];
    }),
  );
  return { ...draft, outputSettings };
}

/**
 * The item-pair names on entering the label settings (spec §項目對名稱 第 3、4、7 條;
 * S140): for an input type with fallback names, step one's Input columns in
 * order, a fallback where there is none. They are set again only when the
 * input type or the Input columns changed since; an input type without names
 * has none.
 */
export function initItemNames(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const type = options?.inputTypes.find((entry) => entry.key === draft.inputTypeKey);
  const fallbacks = type?.itemNameFallbacks ?? null;
  if (fallbacks === null) {
    return draft.itemNames.length === 0 && draft.itemNamesBasis === null
      ? draft
      : { ...draft, itemNames: [], itemNamesBasis: null };
  }
  const columns = draft.dataset.profile?.columns ?? [];
  const inputs = columnsWithRole(columns, currentRoles(draft).roles, "input");
  const basis = JSON.stringify({ type: draft.inputTypeKey, inputs });
  if (basis === draft.itemNamesBasis) return draft;
  return {
    ...draft,
    itemNames: fallbacks.map((fallback, i) => inputs[i] ?? fallback),
    itemNamesBasis: basis,
  };
}

/**
 * Moves to a step. Entering the label settings gives each chosen output type without
 * settings its defaults, in the language of that moment, and sets the item
 * names when the data they come from changed.
 */
export function moveToStep(
  draft: TaskNewDraft,
  step: TaskNewStep,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const moved = { ...draft, step };
  return step === "labelConfig"
    ? initItemNames(fillDefaultSettings(moved, options), options)
    : moved;
}

/** Sets one item name as typed; an empty name is kept and shown as the fallback. */
export function withItemName(draft: TaskNewDraft, index: number, name: string): TaskNewDraft {
  if (index < 0 || index >= draft.itemNames.length) return draft;
  return { ...draft, itemNames: draft.itemNames.map((value, i) => (i === index ? name : value)) };
}

/** The part of the draft the whole config mirrors. */
export function configDraftOf(draft: TaskNewDraft): ConfigDraft {
  return {
    inputTypeKey: draft.inputTypeKey,
    outputTypeKeys: draft.outputTypeKeys,
    outputSettings: draft.outputSettings,
    itemNames: draft.itemNames,
  };
}

/** The draft with every switch the platform keeps on on; the same draft when they all are. */
function withSwitchesOn(draft: TaskNewDraft, catalog: TaskConfigCatalog): TaskNewDraft {
  const before = Object.entries(draft.outputSettings);
  const after = before.map(([key, settings]): [string, OutputSettingsValue] => {
    const declaration = Object.hasOwn(catalog.declarations, key)
      ? catalog.declarations[key]
      : undefined;
    return [key, declaration === undefined ? settings : keepAlwaysOn(declaration, settings)];
  });
  return after.every(([, settings], i) => settings === before[i]?.[1])
    ? draft
    : { ...draft, outputSettings: Object.fromEntries(after) };
}

/**
 * The label settings after a change. A draft a reload brings back may hold a
 * switch turned off that the platform now keeps on: it is on, whatever state
 * the settings editor is in (spec 03-02 §無法判定 第 12 條). Then a synced
 * editor's text follows the settings (S73); an unsaved or failed one is never
 * overwritten. Only a change to what the config mirrors regenerates it.
 */
export function syncEditor(
  previous: TaskNewDraft,
  changed: TaskNewDraft,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  if (options === null) return changed;
  const catalog = taskConfigCatalog(options);
  const next = withSwitchesOn(changed, catalog);
  if (next.configEditor.status !== "synced") return next;
  const unchanged =
    previous.outputSettings === next.outputSettings &&
    previous.itemNames === next.itemNames &&
    previous.inputTypeKey === next.inputTypeKey &&
    previous.outputTypeKeys === next.outputTypeKeys &&
    next.configEditor.text !== "";
  if (unchanged) return next;
  const configEditor = regenerateEditor(next.configEditor, configDraftOf(next), catalog);
  return configEditor === next.configEditor ? next : { ...next, configEditor };
}

/** Sets one key of an output type's settings; the other keys are kept. */
export function withOutputSetting(
  draft: TaskNewDraft,
  outputType: string,
  key: string,
  value: unknown,
): TaskNewDraft {
  const settings = draft.outputSettings[outputType];
  if (settings === undefined) return draft;
  return {
    ...draft,
    outputSettings: { ...draft.outputSettings, [outputType]: { ...settings, [key]: value } },
  };
}
