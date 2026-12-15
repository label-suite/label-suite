/**
 * Step two's chosen output types and their problems (design D3, D5): the
 * panels follow step one's tick order (Q16) and are numbered from 1; the
 * problems are every type's checker result, panel by panel, so the first one
 * is the first problem on screen.
 */
import type {
  TaskCreationOptionsData,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";

import type { OutputSettingsValue } from "./output-config";
import { validateLabelConfig, type SettingsProblem } from "./validate-label-config";

/** One chosen output type as step two shows it. */
export interface ChosenOutputType {
  /** The output type's key. */
  key: string;
  /** Its name in the current language. */
  name: string;
  /** Its settings declaration. */
  declaration: TaskOutputSettings;
  /** Its settings value. */
  settings: OutputSettingsValue;
  /** Its panel number, from 1 in tick order. */
  number: number;
  /**
   * The name of the type its entities come from (`entitySource`), in the
   * current language, whether chosen or not; null without an entity source.
   */
  entitySourceName: string | null;
}

/** The chosen output types that have a declaration and settings, in tick order. */
export function chosenOutputTypes(
  keys: readonly string[],
  options: TaskCreationOptionsData,
  values: Readonly<Record<string, OutputSettingsValue>>,
): ChosenOutputType[] {
  const types = new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type] as const),
    ),
  );
  return keys
    .flatMap((key) => {
      const type = types.get(key);
      const settings = values[key];
      const source = type?.settings.entitySource ?? null;
      const entitySourceName =
        source === null ? null : (types.get(source.outputType)?.name ?? null);
      return type === undefined || settings === undefined
        ? []
        : [{ key, name: type.name, declaration: type.settings, settings, entitySourceName }];
    })
    .map((type, index) => ({ ...type, number: index + 1 }));
}

/** Every problem of the chosen types, panel by panel. */
export function stepTwoProblems(chosen: readonly ChosenOutputType[]): SettingsProblem[] {
  return chosen.flatMap((type) => validateLabelConfig(type.key, type.declaration, type.settings));
}
