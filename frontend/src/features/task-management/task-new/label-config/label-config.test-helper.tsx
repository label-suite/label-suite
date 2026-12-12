/**
 * Step-two test helpers: the shipped stand-in declarations with their
 * default settings, and a stateful settings panel to type into.
 */
import { render } from "@testing-library/react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings, type OutputSettingsValue } from "./output-config";
import { chosenOutputTypes, type ChosenOutputType } from "./step-two-state";
import { StatefulSettings, type StatefulSettingsProps } from "./stateful-settings.test-helper";

/** The defaults of `keys` from the stand-in declarations. */
export function defaultValues(
  keys: readonly string[],
  options: TaskCreationOptionsData = OPTIONS_ZH,
): Record<string, OutputSettingsValue> {
  const types = new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type] as const),
    ),
  );
  return Object.fromEntries(
    keys.map((key) => {
      const type = types.get(key);
      if (type === undefined) throw new Error(`no output type ${key}`);
      return [key, defaultSettings(type.settings)];
    }),
  );
}

/** The chosen output types of `keys` with their defaults (or `values`), in that order. */
export function chosenOf(
  keys: readonly string[],
  values: Record<string, OutputSettingsValue> = defaultValues(keys),
  options: TaskCreationOptionsData = OPTIONS_ZH,
): ChosenOutputType[] {
  return chosenOutputTypes(keys, options, values);
}

/** Renders the settings panel for `keys`, keeping its edits. */
export function renderSettings(props: StatefulSettingsProps) {
  return render(<StatefulSettings {...props} />);
}
