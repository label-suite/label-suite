/**
 * The sampling section's 「儲存」 (task-members-settings design D5, D14; ui-design
 * §三個區塊的儲存狀態, §關掉資料隔離; clarification Q13): the screen checks only
 * "at least 1", the formats and the thresholds' range, putting each message
 * under its field with focus on the first; otherwise one request carries the
 * values, every filled target threshold and, when isolation goes from on to
 * off, the confirmation the dialog took. The platform's refusals come back to
 * the same fields, a threshold's through the list that was sent; one that fits
 * no field shows the general line at the card's foot.
 * `TASK_ISOLATION_OFF_UNCONFIRMED` turns the switch back on so it is asked
 * again. Every other failure goes through the shared section outcome.
 */
import { useState } from "react";

import { useUpdateTaskSampling } from "@/api/generated/label-suite";

import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit, type SettingsEdit } from "../settings-edit-store";
import { useSectionSave } from "../use-section-save";
import { useSettingsWriter } from "../use-task-settings";
import { agreementRows, fillableTypes } from "./agreement-rows";
import {
  NO_SAMPLING_ERRORS,
  SAMPLING_FIELD_IDS,
  checkSamplingValues,
  hasSamplingErrors,
  samplingErrorsFromServer,
  samplingPayload,
  thresholdFieldId,
  type SamplingErrors,
  type SamplingValues,
} from "./sampling-form";

/** The edit a save starts from. */
export interface SamplingSaveSource {
  /** The `revision` read when the edit started. */
  revision: string;
  /** The values stored when the edit started. */
  base: SamplingValues;
  /** The values as edited. */
  draft: SamplingValues;
}

/** The save's state and action. */
export interface SamplingSave {
  /** True while the save is out. */
  saving: boolean;
  /** 「儲存」. */
  save: (source: SamplingSaveSource) => void;
}

/** Puts focus on the first field with a message, in the screen's order. */
function focusFirst(errors: SamplingErrors): void {
  const [first] = [
    ...(errors.samplingValue === null ? [] : [SAMPLING_FIELD_IDS.samplingValue]),
    ...(errors.minAnnotators ? [SAMPLING_FIELD_IDS.minAnnotators] : []),
    ...errors.thresholds.map(thresholdFieldId),
  ];
  if (first !== undefined) document.getElementById(first)?.focus();
}

/** Changes the sampling edit under `key`; another section's edit is left alone. */
function updateSampling(
  key: string,
  change: (edit: Extract<SettingsEdit, { section: "sampling" }>) => SettingsEdit,
): void {
  updateSettingsEdit(key, (edit) => (edit.section === "sampling" ? change(edit) : edit));
}

/** The sampling section's save. */
export function useSamplingSave(): SamplingSave {
  const { task, detail, options, editKey } = useSettingsContext();
  const write = useSettingsWriter(task.id);
  const apply = useSectionSave("sampling");
  const { mutateAsync } = useUpdateTaskSampling();
  const [saving, setSaving] = useState(false);

  const fillable = fillableTypes(agreementRows(detail, options));

  const send = async ({ revision, base, draft }: SamplingSaveSource) => {
    setSaving(true);
    const data = samplingPayload(base, draft, revision, fillable);
    const result = await write((taskId) => mutateAsync({ taskId, data }));
    setSaving(false);
    const left = apply(result);
    if (left.kind === "invalid") {
      const { errors, placedAll } = samplingErrorsFromServer(left.errors, data.agreementThresholds);
      updateSampling(editKey, (edit) => ({
        ...edit,
        errors,
        outcome: placedAll ? edit.outcome : "failed",
      }));
      focusFirst(errors);
      return;
    }
    if (left.kind === "isolationUnconfirmed") {
      updateSampling(editKey, (edit) => ({
        ...edit,
        draft: { ...edit.draft, isolationEnabled: true },
        outcome: "failed",
      }));
    }
  };

  const save = (source: SamplingSaveSource) => {
    const errors = checkSamplingValues(source.draft, fillable);
    if (hasSamplingErrors(errors)) {
      updateSampling(editKey, (edit) => ({ ...edit, errors }));
      focusFirst(errors);
      return;
    }
    updateSampling(editKey, (edit) => ({ ...edit, errors: NO_SAMPLING_ERRORS, outcome: null }));
    void send(source);
  };

  return { saving, save };
}
