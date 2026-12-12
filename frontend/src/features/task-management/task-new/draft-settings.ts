/**
 * The step-two settings part of the New Task draft (design D5): which output
 * types keep settings, filling defaults on entering step two, and changing
 * one key. Pure transitions over `TaskNewDraft`.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import type { TaskNewDraft, TaskNewStep } from "./draft-transitions";
import { defaultSettings, type OutputSettingsValue } from "./label-config/output-config";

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
 * Moves to a step. Entering step two gives each chosen output type without
 * settings its defaults, in the language of that moment.
 */
export function moveToStep(
  draft: TaskNewDraft,
  step: TaskNewStep,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const moved = { ...draft, step };
  return step === 2 ? fillDefaultSettings(moved, options) : moved;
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
