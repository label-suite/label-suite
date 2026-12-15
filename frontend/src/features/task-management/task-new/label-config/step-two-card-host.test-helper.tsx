/** Step two's card with its own settings state and a 「下一步」 that follows the conditions. */
import { useState } from "react";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings, type OutputSettingsValue } from "./output-config";
import { StepTwoCard } from "./step-two-card";
import { toConfigDocument } from "./config-document";
import { BLANK_EDITOR } from "./config-editor";
import { IDLE_PREFILL } from "./prefill/prefill-state";
import { stepTwoConditions } from "./step-two-conditions";
import { chosenOutputTypes } from "./step-two-state";
import { taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);

/** Props of {@link StepTwoHost}. */
export interface StepTwoHostProps {
  /** The chosen keys, in tick order. */
  keys: readonly string[];
  /** Changes to the defaults to start with. */
  patch?: Record<string, Record<string, unknown>>;
}

/** The card and a Next button, as the page wires them. */
export function StepTwoHost({ keys, patch = {} }: StepTwoHostProps) {
  const types = new Map(
    OPTIONS_ZH.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type] as const),
    ),
  );
  const [values, setValues] = useState<Record<string, OutputSettingsValue>>(() =>
    Object.fromEntries(
      keys.flatMap((key) => {
        const type = types.get(key);
        return type === undefined
          ? []
          : [[key, { ...defaultSettings(type.settings), ...patch[key] }]];
      }),
    ),
  );
  const chosen = chosenOutputTypes(keys, OPTIONS_ZH, values);
  const draft = {
    inputTypeKey: "single_item",
    outputTypeKeys: keys,
    outputSettings: values,
    itemNames: [],
  };
  const conditions = stepTwoConditions({
    prefillReading: IDLE_PREFILL.status === "reading",
    configProblems: validateTaskConfig(
      toConfigDocument(draft, CATALOG),
      { inputType: "single_item", outputTypes: keys },
      CATALOG,
    ),
    dataProblems: [],
    editorStatus: BLANK_EDITOR.status,
  });
  return (
    <>
      <StepTwoCard
        chosen={chosen}
        conditions={conditions}
        record={null}
        inputFieldCount={1}
        onChange={(outputType, key, value) => {
          setValues((current) => ({
            ...current,
            [outputType]: { ...current[outputType], [key]: value },
          }));
        }}
      />
      <button type="button" disabled={!conditions.canProceed}>
        下一步
      </button>
    </>
  );
}
