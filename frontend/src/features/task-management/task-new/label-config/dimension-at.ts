/**
 * The dimension a problem is about, as its sentence reads it: the list item at
 * the problem's path, or the single dimension's four flat keys. The panels'
 * messages and the settings editor's error line both use it.
 */
import type { TaskDimensionKeys, TaskOutputSettings } from "@/api/generated/label-suite.schemas";
import { rangeText } from "@/components/answer-controls/dimension-range";

import type { SettingsPath } from "./validate-label-config";

/** What a dimension's sentences name. */
export interface NamedDimension {
  /** Its name; "" when it has none. */
  name: string;
  /** Its maximum less its minimum; "" when one of them is not a finite number. */
  range: string;
}

const PLAIN: TaskDimensionKeys = { name: "name", min: "min", max: "max", step: "step" };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function read(values: Readonly<Record<string, unknown>>, keys: TaskDimensionKeys): NamedDimension {
  const name = values[keys.name];
  const min = values[keys.min];
  const max = values[keys.max];
  return {
    name: typeof name === "string" ? name : "",
    range: isFiniteNumber(min) && isFiniteNumber(max) ? rangeText(min, max) : "",
  };
}

/** The dimension at `path` of one output type's `settings`. */
export function dimensionAt(
  declaration: TaskOutputSettings,
  path: SettingsPath,
  settings: unknown,
): NamedDimension {
  const values = isRecord(settings) ? settings : {};
  const [key, index] = path;
  const list = typeof key === "string" ? values[key] : undefined;
  if (typeof index === "number") {
    const item: unknown = Array.isArray(list) ? list[index] : undefined;
    return read(isRecord(item) ? item : {}, PLAIN);
  }
  const field = declaration.fields.find((entry) => entry.kind === "dimension");
  return field?.kind === "dimension" ? read(values, field.dimensionKeys) : { name: "", range: "" };
}
