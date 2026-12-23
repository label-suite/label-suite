/**
 * The basics section's 「儲存」 (task-settings-edit design D11; ui-design §影響確認,
 * §儲存的狀態; clarification Q4, P1): check the fields, ask the impact
 * question first when the three choices changed, then send the stored
 * revision. An unconfirmed impact asks again with the new numbers; a `400`
 * lands under the fields it names.
 */
import { useState } from "react";

import type { RevealedFile } from "../../../dataset-classification/dataset-classification";
import type { BasicInfoValues } from "../settings-edit-store";
import { updateSettingsEdit } from "../settings-edit-store";
import { impactDialog, needsImpactCheck, type ImpactDialog } from "../impact-plan";
import { useSettingsContext } from "../settings-context";
import { useSectionSave } from "../use-section-save";
import { useSaveTaskSettings, type SaveFailure } from "../use-task-settings";
import {
  basicDraftBody,
  checkBasicInfo,
  firstError,
  focusBasicField,
  placeServerErrors,
  type BasicErrors,
  type BasicField,
} from "./basic-info-form";

/** The edit a save starts from. */
export interface BasicSaveSource {
  /** The `revision` read when the edit started. */
  revision: string;
  /** The values stored when the edit started. */
  base: BasicInfoValues;
  /** The values as edited. */
  draft: BasicInfoValues;
}

/** The save's state and actions. */
export interface BasicInfoSave {
  /** True while a check or a save is out. */
  saving: boolean;
  /** Each marked field's message. */
  errors: BasicErrors;
  /** Clears the messages of the fields being edited. */
  clearErrors: (...fields: BasicField[]) => void;
  /** The new file 「儲存」 stopped at; null before it did. */
  reveal: RevealedFile | null;
  /** The impact question open now, or null. */
  impact: ImpactDialog | null;
  /** 「儲存」. */
  save: (source: BasicSaveSource) => void;
  /** 「取消」 in the impact question. */
  cancelImpact: () => void;
  /** 「儲存並重設」 or 「儲存」 in the impact question. */
  confirmImpact: (source: BasicSaveSource) => void;
}

/** The basics section's save. */
export function useBasicInfoSave(): BasicInfoSave {
  const { task, options, editKey } = useSettingsContext();
  const saves = useSaveTaskSettings(task.id);
  const apply = useSectionSave("basic");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<BasicErrors>({});
  const [reveal, setReveal] = useState<RevealedFile | null>(null);
  const [impact, setImpact] = useState<ImpactDialog | null>(null);

  const showInvalid = (failure: SaveFailure, draft: BasicInfoValues) => {
    const placed = placeServerErrors(failure.errors, draft, options);
    setErrors(placed.errors);
    if (placed.unplaced) updateSettingsEdit(editKey, (edit) => ({ ...edit, outcome: "failed" }));
    const first = firstError(placed.errors);
    if (first !== null) focusBasicField(first);
  };

  const check = async (source: BasicSaveSource) => {
    setSaving(true);
    const result = await saves.checkImpact(basicDraftBody(source.draft, source.revision));
    setSaving(false);
    if (result.ok) {
      setImpact(impactDialog(result.data));
      return;
    }
    const left = apply({ ok: false, failure: result.failure });
    if (left.kind === "invalid") showInvalid(result.failure, source.draft);
  };

  const send = async (source: BasicSaveSource, acknowledgeResets: boolean) => {
    setSaving(true);
    const body = basicDraftBody(source.draft, source.revision);
    const result = await saves.saveBasicInfo({ ...body, acknowledgeResets });
    setSaving(false);
    const left = apply(result);
    if (left.kind === "resetUnconfirmed") await check(source);
    if (left.kind === "invalid" && !result.ok) showInvalid(result.failure, source.draft);
  };

  const save = (source: BasicSaveSource) => {
    const found = checkBasicInfo(source.draft, options);
    const first = firstError(found);
    setErrors(found);
    if (first !== null) {
      const stopped = found[first];
      if (stopped !== undefined && "fileId" in stopped) {
        // The focus follows once that file is shown.
        setReveal((last) => ({ fileId: stopped.fileId, n: (last?.n ?? 0) + 1 }));
      } else focusBasicField(first);
      return;
    }
    updateSettingsEdit(editKey, (edit) => ({ ...edit, outcome: null }));
    void (needsImpactCheck(source.base, source.draft) ? check(source) : send(source, false));
  };

  return {
    saving,
    reveal,
    errors,
    clearErrors: (...fields) => {
      setErrors((current) => {
        if (fields.every((field) => current[field] === undefined)) return current;
        const left: BasicErrors = { ...current };
        for (const field of fields) left[field] = undefined;
        return left;
      });
    },
    impact,
    save,
    cancelImpact: () => {
      setImpact(null);
    },
    confirmImpact: (source) => {
      setImpact(null);
      void send(source, true);
    },
  };
}
