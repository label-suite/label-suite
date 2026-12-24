/**
 * What a section does once its save answered (ui-design §儲存的狀態; spec
 * task-settings 「儲存的結果在區塊內呈現並以錯誤代碼選文字」), shared by the
 * basics and the label settings:
 *
 * - saved: the edit ends, 「{區塊}已更新」 is raised and focus goes to 「編輯」;
 * - no longer a draft: the edit ends, an error notice that only its close
 *   button removes is raised, and the task read follows (the Edit entry turns
 *   disabled with its reason);
 * - lost permission: the edit ends and the page takes over;
 * - signed out: the sign-in guard takes over, and drops the edit with the account;
 * - failed, stale or too large: the edit stays with the line at the card's foot.
 *
 * A `400` and an unconfirmed impact are the section's own business.
 */
import { useTranslation } from "react-i18next";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import { useSettingsContext } from "./settings-context";
import { discardSettingsEdit, updateSettingsEdit } from "./settings-edit-store";
import { editButtonId, requestSettingsFocus } from "./settings-focus";
import type { SettingsSection } from "./use-settings-section";
import { saveFailureEffect, type SaveFailureEffect, type SaveResult } from "./use-task-settings";

/** The notices sit in the bottom-right corner (prototype `.toast-container`). */
const PLACEMENT = "bottom-end";

/** What is left for the section after a save answered. */
export type SectionSaveOutcome =
  | { kind: "done" }
  | { kind: "invalid"; errors: Extract<SaveFailureEffect, { kind: "invalid" }>["errors"] }
  | { kind: "resetUnconfirmed" }
  | { kind: "isolationUnconfirmed" };

/** The success notice of each section. */
const SAVED_KEYS: Readonly<Record<SettingsSection, string>> = {
  basic: "settings.saveResult.savedBasic",
  labeling: "settings.saveResult.savedLabeling",
  guideline: "settings.guideline.saved",
  sampling: "settings.sampling.saved",
  review: "settings.review.saved",
};

/**
 * Applies a save's result for `section`; returns what the section still has to
 * do. A `note` about a save that succeeded turns its notice into a warning.
 */
export function useSectionSave(
  section: SettingsSection,
): (result: SaveResult<TaskSettingsDetailData>, note?: string | null) => SectionSaveOutcome {
  const { t } = useTranslation("taskDetail");
  const { editKey, notify, onAccessLoss } = useSettingsContext();

  return (result, note = null) => {
    if (result.ok) {
      discardSettingsEdit(editKey);
      requestSettingsFocus(editButtonId(section));
      notify({
        variant: note === null ? "success" : "warning",
        message: t(SAVED_KEYS[section]),
        ...(note === null ? {} : { description: note }),
        placement: PLACEMENT,
      });
      return { kind: "done" };
    }
    const effect = saveFailureEffect(result.failure);
    switch (effect.kind) {
      case "line":
        updateSettingsEdit(editKey, (edit) => ({ ...edit, outcome: effect.outcome }));
        return { kind: "done" };
      case "notDraft":
        discardSettingsEdit(editKey);
        notify({
          variant: "error",
          message: t("settings.saveResult.notDraft"),
          placement: PLACEMENT,
        });
        return { kind: "done" };
      case "accessLoss":
        discardSettingsEdit(editKey);
        onAccessLoss();
        return { kind: "done" };
      case "signedOut":
        return { kind: "done" };
      default:
        return effect;
    }
  };
}
