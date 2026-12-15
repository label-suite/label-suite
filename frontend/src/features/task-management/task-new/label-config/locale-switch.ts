/**
 * Switching the language under step two's settings (design D3; system-design
 * 約束第 8 條; clarification Q13). Field by field: a value still equal to the
 * previous language's default (the field's `default`, or the type's
 * `template` value for that key) becomes the new language's; an edited value
 * and a value the prefill seeded stay. With an unsaved or failed settings
 * editor nothing changes (S142).
 */
import type {
  TaskCreationOptionsData,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";

import type { ConfigEditorStatus } from "./config-editor";
import { defaultSettings, type OutputSettingsValue } from "./output-config";

/** What the switch reads of the draft. */
export interface LocaleSwitchInput {
  /** The chosen output types. */
  outputTypeKeys: readonly string[];
  /** Their settings. */
  outputSettings: Readonly<Record<string, OutputSettingsValue>>;
  /** The settings the prefill seeded, as `[outputType, key]`; never switched. */
  seeded: readonly (readonly [string, string])[];
  /** The settings editor's status. */
  editorStatus: ConfigEditorStatus;
}

function declarations(options: TaskCreationOptionsData): Map<string, TaskOutputSettings> {
  return new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type.settings] as const),
    ),
  );
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** One type's settings with every still-default value in the new language; null when none moves. */
function switchOne(
  settings: OutputSettingsValue,
  previous: TaskOutputSettings,
  next: TaskOutputSettings,
  kept: ReadonlySet<string>,
): OutputSettingsValue | null {
  const before = defaultSettings(previous);
  const after = defaultSettings(next);
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (kept.has(key)) continue;
    if (Object.hasOwn(before, key) && same(value, before[key]) && !same(value, after[key])) {
      changed[key] = after[key];
      continue;
    }
    const template = previous.template;
    const nextTemplate = next.template;
    if (template === null || nextTemplate === null || !Object.hasOwn(template, key)) continue;
    if (same(value, template[key]) && !same(value, nextTemplate[key]))
      changed[key] = nextTemplate[key];
  }
  return Object.keys(changed).length === 0 ? null : { ...settings, ...changed };
}

/**
 * The settings after a language switch.
 *
 * @returns the same object when nothing changes
 */
export function switchLocale(
  input: LocaleSwitchInput,
  previous: TaskCreationOptionsData,
  next: TaskCreationOptionsData,
): Readonly<Record<string, OutputSettingsValue>> {
  if (input.editorStatus !== "synced" || previous === next) return input.outputSettings;
  const before = declarations(previous);
  const after = declarations(next);
  let result: Record<string, OutputSettingsValue> | null = null;
  for (const key of input.outputTypeKeys) {
    const settings = input.outputSettings[key];
    const old = before.get(key);
    const fresh = after.get(key);
    if (settings === undefined || old === undefined || fresh === undefined) continue;
    const kept = new Set(input.seeded.filter(([type]) => type === key).map(([, field]) => field));
    const switched = switchOne(settings, old, fresh, kept);
    if (switched !== null) result = { ...(result ?? input.outputSettings), [key]: switched };
  }
  return result ?? input.outputSettings;
}
