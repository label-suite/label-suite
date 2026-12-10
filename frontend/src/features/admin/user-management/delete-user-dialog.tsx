import { useId } from "react";
import { Trash2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { closeEvents, useLockedSubmit } from "@/lib/use-locked-submit";

import type { ActionOutcome, LiveUser } from "./use-user-actions";

/** Props of {@link DeleteUserDialog}. */
export interface DeleteUserDialogProps {
  /** The deactivated account to delete. */
  user: LiveUser;
  /** Deletes the account; resolves with whether the dialog closes. */
  onConfirm: () => Promise<ActionOutcome>;
  /** Closes the dialog without deleting. */
  onClose: () => void;
  /** Where focus goes when it closes: the row's 刪除 button. */
  returnFocus: HTMLElement | null;
}

/**
 * The delete confirmation (account-deletion ui-design §元件樹 DeleteUserDialog,
 * §互動與表單; spec 06-01 §刪除帳號), built like the disable confirmation: an
 * `alertdialog` titled DL-03 in the error colour and described by the DL-04
 * warning. A click on the mask does not close it (UXC-10); Esc, the close
 * button and 「取消」 do, leaving the account disabled (S67). Focus starts on
 * 「刪除」, so Enter confirms through the native button. While sending, both
 * buttons and every way out are locked and the request goes once.
 */
export function DeleteUserDialog({ user, onConfirm, onClose, returnFocus }: DeleteUserDialogProps) {
  const { t } = useTranslation("admin");
  const warningId = useId();
  const { submitting, submitRef, run } = useLockedSubmit(onClose);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent
        role="alertdialog"
        aria-describedby={warningId}
        closeLabel={t("disable.close")}
        className="sm:max-w-100"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          submitRef.current?.focus();
        }}
        {...closeEvents({ submitting, onClose, returnFocus, maskCloses: false })}
      >
        <DialogHeader>
          <DialogTitle className="text-error">{t("delete.title", { name: user.name })}</DialogTitle>
        </DialogHeader>
        <Alert variant="warning" id={warningId}>
          <TriangleAlert aria-hidden="true" />
          <AlertDescription>{t("delete.warning")}</AlertDescription>
        </Alert>
        <DialogFooter className="border-t border-border pt-(--space-lg)">
          <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>
            {t("disable.cancel")}
          </Button>
          <Button
            ref={submitRef}
            type="button"
            variant="destructive"
            loading={submitting}
            onClick={() => void run(onConfirm)}
          >
            <Trash2 aria-hidden="true" />
            {t("delete.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
