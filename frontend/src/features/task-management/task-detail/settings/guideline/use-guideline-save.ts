/**
 * The guideline section's 「儲存」 (task-members-settings design D4, D14; ui-design
 * §三個區塊的儲存狀態): a text over the limit stops it with focus on that
 * field; otherwise one multipart request carries the `payload` (revision,
 * both texts, the kept attachments by index and the switch) and the files
 * added this time. Failures are sorted by code alone, through the shared
 * section outcome: `TASK_GUIDELINE_LOCKED` and `TASK_NOT_DRAFT` end the edit
 * like a task that left its draft.
 */
import { useState } from "react";

import { useUpdateTaskGuideline } from "@/api/generated/label-suite";

import { updateSettingsEdit } from "../settings-edit-store";
import { useSettingsContext } from "../settings-context";
import { useSectionSave } from "../use-section-save";
import { useSettingsWriter } from "../use-task-settings";
import {
  GUIDELINE_TEXT_IDS,
  firstTooLong,
  guidelinePayload,
  type GuidelineValues,
} from "./guideline-form";

/** The edit a save starts from. */
export interface GuidelineSaveSource {
  /** The `revision` read when the edit started. */
  revision: string;
  /** The values as edited. */
  draft: GuidelineValues;
}

/** The save's state and action. */
export interface GuidelineSave {
  /** True while the save is out. */
  saving: boolean;
  /** 「儲存」. */
  save: (source: GuidelineSaveSource) => void;
}

/** The guideline section's save. */
export function useGuidelineSave(): GuidelineSave {
  const { task, options, editKey } = useSettingsContext();
  const write = useSettingsWriter(task.id);
  const apply = useSectionSave("guideline");
  // Not kept once it is answered: the request holds the attachments.
  const { mutateAsync, reset } = useUpdateTaskGuideline({ mutation: { gcTime: 0 } });
  const [saving, setSaving] = useState(false);

  const send = async ({ revision, draft }: GuidelineSaveSource) => {
    setSaving(true);
    const result = await write((taskId) =>
      mutateAsync({
        taskId,
        data: {
          payload: JSON.stringify(guidelinePayload(draft, revision)),
          annotatorAttachments: draft.annotator.added.map((entry) => entry.file),
          reviewerAttachments: draft.reviewer.added.map((entry) => entry.file),
        },
      }).finally(reset),
    );
    setSaving(false);
    const left = apply(result);
    // A 400 here means a rule the screen already checks; keep the edit with the general line.
    if (left.kind === "invalid") {
      updateSettingsEdit(editKey, (edit) => ({ ...edit, outcome: "failed" }));
    }
  };

  const save = (source: GuidelineSaveSource) => {
    const over = firstTooLong(source.draft, options.limits.guidelineTextMaxLength);
    if (over !== null) {
      document.getElementById(GUIDELINE_TEXT_IDS[over])?.focus();
      return;
    }
    updateSettingsEdit(editKey, (edit) => ({ ...edit, outcome: null }));
    void send(source);
  };

  return { saving, save };
}
