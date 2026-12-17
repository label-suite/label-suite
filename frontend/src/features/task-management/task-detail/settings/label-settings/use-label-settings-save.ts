/**
 * The label settings section's 「儲存」 (task-settings-edit design D11; spec
 * 03-03 §標記設定 第 24–29 條; clarification Q70): a text not applied yet stops
 * the save with a notice; a settings problem stops it on the blocker line; else
 * the whole configuration goes out with the stored revision and the file name
 * an applied upload brought (null keeps the stored one). The save never resets
 * another value, so there is no impact question.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { chosenOutputTypes, stepTwoProblems } from "../../../task-new/label-config/step-two-state";
import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { useSettingsContext } from "../settings-context";
import { updateSettingsEdit } from "../settings-edit-store";
import { useSectionSave } from "../use-section-save";
import { useSaveTaskSettings } from "../use-task-settings";
import type { LabelEdit } from "./label-settings-editor";
import { labelConfigBody } from "./label-settings-form";

/** The save's state and action. */
export interface LabelSettingsSave {
  /** True while a save is out. */
  saving: boolean;
  /** 「儲存」. */
  save: (edit: LabelEdit) => void;
}

/** The label settings section's save. */
export function useLabelSettingsSave(): LabelSettingsSave {
  const { t } = useTranslation("taskDetail");
  const { task, detail, options, editKey, notify } = useSettingsContext();
  const saves = useSaveTaskSettings(task.id);
  const apply = useSectionSave("labeling");
  const [saving, setSaving] = useState(false);

  const send = async (edit: LabelEdit) => {
    const catalog = taskConfigCatalog(options);
    setSaving(true);
    const body = labelConfigBody(edit.draft, edit.revision, edit.fileName, detail, catalog);
    const result = await saves.saveLabelConfig(body);
    setSaving(false);
    const left = apply(result);
    // The settings were checked before sending, so a refusal has no field to show.
    if (left.kind !== "done") {
      updateSettingsEdit(editKey, (current) => ({ ...current, outcome: "failed" }));
    }
  };

  const save = (edit: LabelEdit) => {
    if (edit.editor.status !== "synced") {
      notify({
        variant: "warning",
        message: t("settings.labeling.unapplied"),
        placement: "bottom-end",
      });
      return;
    }
    const chosen = chosenOutputTypes(detail.outputTypes, options, edit.draft.outputSettings);
    if (stepTwoProblems(chosen).length > 0) return;
    updateSettingsEdit(editKey, (current) => ({ ...current, outcome: null }));
    void send(edit);
  };

  return { saving, save };
}
