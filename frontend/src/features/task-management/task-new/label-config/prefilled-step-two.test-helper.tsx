/**
 * Step two after a dataset prefill, the way the page builds it (design D4,
 * D7): the records are scanned as the Worker does, merged, planned, the
 * preview record's positions checked, and the card drawn with the seeded
 * settings, the leave conditions and the previews' prefill. Records live in
 * memory; no data file is read and no answer data is involved (Hard Rule 6).
 */
import { useState } from "react";

import type { FieldRole } from "../field-role";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { BLANK_EDITOR } from "./config-editor";
import { toConfigDocument } from "./config-document";
import { dataProblemsOf, previewPrefillFrom } from "./draft-preview";
import { defaultValues, previewRecord } from "./label-config.test-helper";
import type { OutputSettingsValue } from "./output-config";
import { checkPrefillPositions, firstInputCell } from "./prefill/check-prefill-positions";
import { mergePrefillSummaries } from "./prefill/merge-prefill";
import { planPrefill } from "./prefill/plan-prefill";
import { fileOf, PREFILL_LIMITS } from "./prefill/prefill.test-helper";
import { StepTwoCard } from "./step-two-card";
import { stepTwoConditions } from "./step-two-conditions";
import { chosenOutputTypes } from "./step-two-state";
import { taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);

/** Props of {@link PrefilledStepTwo}. */
export interface PrefilledStepTwoProps {
  /** The dataset's records, in order; the first is the preview record. */
  records: readonly Record<string, unknown>[];
  /** Each column's role; the output columns are prefilled. */
  roles: Record<string, FieldRole>;
  /** The chosen output types, in tick order. */
  keys: string[];
  /** The chosen input type. */
  inputType?: string;
}

/** The plan and the previews' prefill of a case. */
function prefillOf({ records, roles, keys, inputType = "single_item" }: PrefilledStepTwoProps) {
  const outputs = Object.keys(roles).filter((column) => roles[column] === "output");
  const merged = mergePrefillSummaries([fileOf(records, outputs)], PREFILL_LIMITS);
  const defaults = defaultValues(keys);
  const draft = {
    inputTypeKey: inputType,
    outputTypeKeys: keys,
    outputSettings: defaults,
    itemNames: [],
  };
  const plan = planPrefill(merged, draft, CATALOG);
  const record = previewRecord(records[0] ?? {}, roles);
  const checked = checkPrefillPositions(merged.firstRecord, firstInputCell(record));
  return { plan, record, checked, settings: plan.outputSettings ?? defaults };
}

/** The card with its own settings state and a 「下一步」 following the conditions. */
export function PrefilledStepTwo(props: PrefilledStepTwoProps) {
  const { keys, inputType = "single_item" } = props;
  const [start] = useState(() => prefillOf(props));
  const [values, setValues] = useState<Record<string, OutputSettingsValue>>(start.settings);
  const prefill = { plan: start.plan, checked: start.checked, version: 1 };
  const problems = dataProblemsOf({ outputSettings: values, prefill }, CATALOG.declarations);
  const draft = {
    inputTypeKey: inputType,
    outputTypeKeys: keys,
    outputSettings: values,
    itemNames: [],
  };
  const conditions = stepTwoConditions({
    prefillReading: false,
    configProblems: validateTaskConfig(
      toConfigDocument(draft, CATALOG),
      { inputType, outputTypes: keys },
      CATALOG,
    ),
    dataProblems: problems,
    editorStatus: BLANK_EDITOR.status,
  });
  return (
    <>
      <StepTwoCard
        chosen={chosenOutputTypes(keys, OPTIONS_ZH, values)}
        conditions={conditions}
        record={start.record}
        inputFieldCount={1}
        previewPrefill={previewPrefillFrom(prefill, problems)}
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
