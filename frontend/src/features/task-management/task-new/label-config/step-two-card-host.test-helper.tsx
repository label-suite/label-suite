/** Step two's card with its own settings state and a 「下一步」 that follows the conditions. */
import { useState } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings, type OutputSettingsValue } from "./output-config";
import { StepTwoCard } from "./step-two-card";
import { toConfigDocument } from "./config-document";
import { BLANK_EDITOR } from "./config-editor";
import { IDLE_PREFILL } from "./prefill/prefill-state";
import { stepTwoConditions } from "./step-two-conditions";
import { chosenOutputTypes } from "./step-two-state";
import { taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

/** Props of {@link StepTwoHost}. */
export interface StepTwoHostProps {
  /** The chosen keys, in tick order. */
  keys: readonly string[];
  /** Changes to the defaults to start with. */
  patch?: Record<string, Record<string, unknown>>;
  /** The creation options; the shipped ones in Chinese when absent. */
  options?: TaskCreationOptionsData;
}

/** The card and a Next button, as the page wires them. */
export function StepTwoHost({ keys, patch = {}, options = OPTIONS_ZH }: StepTwoHostProps) {
  const catalog = taskConfigCatalog(options);
  const types = new Map(
    options.categories.flatMap((category) =>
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
  const chosen = chosenOutputTypes(keys, options, values);
  const draft = {
    inputTypeKey: "single_item",
    outputTypeKeys: keys,
    outputSettings: values,
    itemNames: [],
  };
  const conditions = stepTwoConditions({
    prefillReading: IDLE_PREFILL.status === "reading",
    configProblems: validateTaskConfig(
      toConfigDocument(draft, catalog),
      { inputType: "single_item", outputTypes: keys },
      catalog,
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
