/** A settings panel that keeps its own edits, for the tests. */
import { useState } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import type { OutputSettingsValue } from "./output-config";
import { LabelSettingsPanel } from "./settings/label-settings-panel";
import { chosenOutputTypes, stepTwoProblems } from "./step-two-state";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings } from "./output-config";

function defaults(
  keys: readonly string[],
  options: TaskCreationOptionsData,
): Record<string, OutputSettingsValue> {
  const types = new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type] as const),
    ),
  );
  return Object.fromEntries(
    keys.flatMap((key) => {
      const type = types.get(key);
      return type === undefined ? [] : [[key, defaultSettings(type.settings)]];
    }),
  );
}

/** Props of {@link StatefulSettings}. */
export interface StatefulSettingsProps {
  /** The chosen keys, in tick order. */
  keys: readonly string[];
  /** Starting values; the defaults when absent. */
  initial?: Record<string, OutputSettingsValue>;
  /** Called with the values after every change. */
  onValues?: (values: Record<string, OutputSettingsValue>) => void;
  /** The creation options; the shipped ones in Chinese when absent. */
  options?: TaskCreationOptionsData;
}

export function StatefulSettings({
  keys,
  initial,
  onValues,
  options = OPTIONS_ZH,
}: StatefulSettingsProps) {
  const [values, setValues] = useState(initial ?? defaults(keys, options));
  const chosen = chosenOutputTypes(keys, options, values);
  const all = stepTwoProblems(chosen);
  return (
    <LabelSettingsPanel
      chosen={chosen}
      problems={{ first: all[0] ?? null, all, blockerId: "blocker" }}
      footer={null}
      onChange={(outputType, key, value) => {
        setValues((current) => {
          const next = { ...current, [outputType]: { ...current[outputType], [key]: value } };
          onValues?.(next);
          return next;
        });
      }}
    />
  );
}
