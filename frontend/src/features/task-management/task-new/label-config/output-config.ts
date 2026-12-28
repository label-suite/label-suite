/**
 * One output type's settings value: building it from the declaration's
 * defaults, and cleaning up settings read in from elsewhere (design D5, D6).
 *
 * The declaration arrives in the request's language, so a `text` default is
 * already the language the creation options were read in: building the value
 * when step two is entered takes that step's language, and a later language
 * switch leaves an existing value alone (system-design §前端要遵守的技術約束 第 7 條).
 */
import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

/** One output type's settings fragment, keyed as the declaration's fields. */
export type OutputSettingsValue = Readonly<Record<string, unknown>>;

type SettingField = TaskOutputSettings["fields"][number];

/** The fragment entries a field's default fills: four flat keys for a `dimension`. */
function defaultEntries(field: SettingField): [string, unknown][] {
  if (field.kind === "dimension") {
    const keys = field.dimensionKeys;
    return [
      [keys.name, field.default.name],
      [keys.min, field.default.min],
      [keys.max, field.default.max],
      [keys.step, field.default.step],
    ];
  }
  return [[field.key, structuredClone(field.default)]];
}

/** A fresh settings value from the declaration's defaults, deeply copied. */
export function defaultSettings(declaration: TaskOutputSettings): Record<string, unknown> {
  return Object.fromEntries(declaration.fields.flatMap(defaultEntries));
}

/**
 * The settings with every switch the platform keeps on (`alwaysOn`) that was
 * turned off back on (spec 03-02 §無法判定 第 10–12 條). A value that is not a
 * switch's stays, so the checker still reports it. The same object when there
 * is nothing to change.
 */
export function keepAlwaysOn(
  declaration: TaskOutputSettings,
  settings: OutputSettingsValue,
): OutputSettingsValue {
  const off = turnedOff(declaration, settings);
  return off.length === 0
    ? settings
    : { ...settings, ...Object.fromEntries(off.map((key) => [key, true])) };
}

/** The keys of the switches the platform keeps on that `settings` turn off. */
export function turnedOff(
  declaration: TaskOutputSettings,
  settings: OutputSettingsValue,
): string[] {
  return declaration.fields
    .filter((field) => field.kind === "boolean" && field.alwaysOn && settings[field.key] === false)
    .map((field) => field.key);
}

/**
 * Settings read in from elsewhere (an uploaded or pasted file, #761), cleaned
 * up before the checker sees them: retired keys are removed, and a field
 * missing altogether gets its default. A field present but blank keeps its
 * value, so the checker stops it (`blank_text`); a rejected key is left for
 * the checker to report (`rejected_key`); a switch the platform keeps on is on.
 * The input is not changed.
 */
export function normalizeLoadedSettings(
  declaration: TaskOutputSettings,
  settings: OutputSettingsValue,
): OutputSettingsValue {
  const retired = new Set(declaration.retiredKeys);
  const result: Record<string, unknown> = Object.fromEntries(
    Object.entries(settings)
      .filter(([key]) => !retired.has(key))
      .map(([key, value]) => [key, structuredClone(value)]),
  );
  for (const field of declaration.fields) {
    const entries = defaultEntries(field);
    if (entries.every(([key]) => !Object.hasOwn(result, key))) {
      for (const [key, value] of entries) result[key] = value;
    }
  }
  return keepAlwaysOn(declaration, result);
}
