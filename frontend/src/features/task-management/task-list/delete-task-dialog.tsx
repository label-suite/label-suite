import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { closeEvents, useLockedSubmit, type LockedSubmitOutcome } from "@/lib/use-locked-submit";

/** Props of {@link DeleteTaskDialog}. */
export interface DeleteTaskDialogProps {
  /** The task's one name, named in the body (S44). */
  name: string;
  /** Archives the task; resolves with whether the dialog closes. */
  onConfirm: () => Promise<LockedSubmitOutcome>;
  /** Closes the dialog without deleting. */
  onClose: () => void;
  /** Where focus goes when it closes: the row's 刪除, or the table when that row is gone. */
  returnFocus: () => HTMLElement | null;
}

/**
 * The delete confirmation (task-list ui-design §元件樹 DeleteTaskDialog,
 * §刪除確認視窗; spec 03-01 §刪除任務): an `alertdialog` titled 「確認刪除任務」
 * that names the task and promises no undo. Focus starts on 「取消」, the first
 * control (design-gaps G-45); the dialog has no close button. Esc and
 * 「取消」 close it with the task unchanged; a click on the mask does not
 * (Q22). While sending, 「刪除」 shows loading and every way out is locked,
 * so the request goes once (UXC-06).
 */
export function DeleteTaskDialog({ name, onConfirm, onClose, returnFocus }: DeleteTaskDialogProps) {
  const { t } = useTranslation("taskList");
  const { submitting, run } = useLockedSubmit(onClose);
  const events = closeEvents({ submitting, onClose, returnFocus: null, maskCloses: false });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent
        role="alertdialog"
        className="sm:max-w-110"
        {...events}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus()?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("deleteDialog.title")}</DialogTitle>
          <DialogDescription>{t("deleteDialog.body", { name })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
            {t("deleteDialog.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            loading={submitting}
            onClick={() => void run(onConfirm)}
          >
            <Trash2 aria-hidden="true" />
            {t("deleteDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
