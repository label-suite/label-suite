/**
 * Moving a draft task to the archive and what each answer means on screen
 * (task-list ui-design §`deleteTask` 的回應分類; D19, D20, D29). The answer is
 * read by its `code`, never by the HTTP status alone, and every notice takes
 * its words from `taskList`, never from the backend's `message`
 * (frontend-i18n 「任務列表的刪除通知不顯示後端訊息」).
 *
 * | answer                                   | notice                 | list read again |
 * | :--------------------------------------- | :--------------------- | :-------------- |
 * | `204`                                    | 任務已移至封存 (3 s)   | yes, page 1     |
 * | `TASK_DELETE_FORBIDDEN`, `404 NOT_FOUND` | 無權限刪除任務         | yes             |
 * | `TASK_NOT_DRAFT`                         | 此任務狀態不允許刪除   | yes             |
 * | `PERMISSION_DENIED`, `401`               | none: the page rechecks | —              |
 * | anything else                            | 刪除未完成…請重試      | no              |
 *
 * The dialog closes in every case.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { isAccessLoss, isApiError } from "@/api/api-error";
import {
  getListTasksQueryKey,
  useDeleteTask as useDeleteTaskMutation,
} from "@/api/generated/label-suite";
import type { ToastNotice } from "@/components/ui/toast";
import type { LockedSubmitOutcome } from "@/lib/use-locked-submit";

/** Where the task list's notices sit (spec 03-01 §頁面的內容 第 5 條). */
export const NOTICE_PLACEMENT = "bottom-end";

/** Shows one notice in the shell's toast. */
export type Notify = (notice: ToastNotice) => void;

/** Options of {@link useDeleteTask}. */
export interface DeleteTaskOptions {
  /** Shows a notice. */
  notify: Notify;
  /** After a success: goes back to the first page. */
  onDeleted: () => void;
  /** The viewing cell was found closed: the page rechecks and draws the blocked screen. */
  onAccessLost: () => void;
}

/** The notice key for a refused delete, or null when the failure is not a refusal. */
function refusalNotice(error: unknown): "notices.deleteDenied" | "notices.notDraft" | null {
  if (!isApiError(error)) return null;
  if (error.code === "TASK_DELETE_FORBIDDEN" || error.code === "NOT_FOUND") {
    return "notices.deleteDenied";
  }
  if (error.code === "TASK_NOT_DRAFT") return "notices.notDraft";
  return null;
}

/** Archives a task and tells the person what happened. */
export function useDeleteTask({ notify, onDeleted, onAccessLost }: DeleteTaskOptions) {
  const { t } = useTranslation("taskList");
  const queryClient = useQueryClient();
  const mutation = useDeleteTaskMutation();
  const { mutateAsync } = mutation;

  const readListAgain = useCallback(
    () => queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() }),
    [queryClient],
  );

  return useCallback(
    async (taskId: string): Promise<LockedSubmitOutcome> => {
      try {
        await mutateAsync({ taskId });
      } catch (error) {
        if (isAccessLoss(error)) {
          onAccessLost();
          return "close";
        }
        const refusal = refusalNotice(error);
        notify({
          variant: "error",
          message: t(refusal ?? "notices.deleteFailed"),
          placement: NOTICE_PLACEMENT,
        });
        // A failure leaves the task where it was; reading again could only turn the list into an error.
        if (refusal !== null) void readListAgain();
        return "close";
      }
      onDeleted();
      void readListAgain();
      notify({ variant: "success", message: t("notices.deleted"), placement: NOTICE_PLACEMENT });
      return "close";
    },
    [mutateAsync, notify, onAccessLost, onDeleted, readListAgain, t],
  );
}
