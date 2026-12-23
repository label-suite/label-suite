/**
 * Leaving the basics' edit because the task changed underneath it (ui-design
 * §儲存與建立 第 7 條): the edit goes with its new files, the section shows what
 * is stored now, and a notice says why.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { getGetTaskQueryKey, getGetTaskSettingsDetailQueryKey } from "@/api/generated/label-suite";

import { useSettingsContext } from "../settings-context";
import { discardSettingsEdit } from "../settings-edit-store";
import { editButtonId, requestSettingsFocus } from "../settings-focus";

/** The ways out of the edit. */
export interface LeaveBasics {
  /** The task left its draft (N28). */
  notDraft: () => void;
  /** Only the dataset is out of reach (N14, N15); whether the save took effect is not said. */
  datasetDenied: (canView: boolean) => void;
  /** The task cannot be read or edited any more; the page takes over. */
  accessLoss: () => void;
}

/** The ways out of the basics' edit. */
export function useLeaveBasics(): LeaveBasics {
  const { t } = useTranslation("taskDetail");
  const { task, editKey, notify, onAccessLoss } = useSettingsContext();
  const queryClient = useQueryClient();
  const pathId = encodeURIComponent(task.id);

  const leaveWith = (message: string) => {
    discardSettingsEdit(editKey);
    requestSettingsFocus(editButtonId("basic"));
    for (const queryKey of [getGetTaskQueryKey(pathId), getGetTaskSettingsDetailQueryKey(pathId)]) {
      void queryClient.invalidateQueries({ queryKey, exact: true });
    }
    notify({
      variant: "warning",
      message,
      placement: "bottom-end",
    });
  };
  return {
    notDraft: () => {
      leaveWith(t("settings.saveResult.leftDraft"));
    },
    datasetDenied: (canView) => {
      leaveWith(t(`settings.basic.dataset.${canView ? "cannotImport" : "cannotView"}`));
    },
    accessLoss: () => {
      discardSettingsEdit(editKey);
      onAccessLoss();
    },
  };
}
