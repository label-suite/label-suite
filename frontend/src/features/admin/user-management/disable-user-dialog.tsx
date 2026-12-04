import { useId } from "react";
import { Ban, TriangleAlert } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { closeEvents, useLockedSubmit } from "./dialog-lock";
import type { ActionOutcome } from "./use-user-actions";

/** Props of {@link DisableUserDialog}. */
export interface DisableUserDialogProps {
  /** The account to disable. */
  user: ManagedUserData;
  /** The account is the signed-in admin's own: the warning is DS-02. */
  self: boolean;
  /** Disables the account; resolves with whether the dialog closes. */
  onConfirm: () => Promise<ActionOutcome>;
  /** Closes the dialog without disabling. */
  onClose: () => void;
  /** Where focus goes when it closes: the row's 停用 button. */
  returnFocus: HTMLElement | null;
}

/**
 * The disable confirmation (user-management ui-design §元件樹 DisableUserDialog,
 * §互動與表單; spec 06-01 §停用與啟用): an `alertdialog` described by its
 * warning (DS-01, or DS-02 for the admin's own account, UI-15). A click on the
 * mask does not close it (UXC-10); Esc and 「取消」 do (S36, S43). Focus starts
 * on 「停用」, so Enter confirms through the native button. While sending,
 * both buttons and every way out are locked.
 */
export function DisableUserDialog({
  user,
  self,
  onConfirm,
  onClose,
  returnFocus,
}: DisableUserDialogProps) {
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
          <DialogTitle className="text-error">{t("disable.title")}</DialogTitle>
        </DialogHeader>
        <Alert variant="warning" id={warningId}>
          <TriangleAlert aria-hidden="true" />
          <AlertDescription>{t(self ? "disable.warningSelf" : "disable.warning")}</AlertDescription>
        </Alert>
        <p className="text-(length:--text-caption) text-foreground">
          <Trans
            t={t}
            i18nKey="disable.confirm"
            values={{ name: user.name }}
            components={{ strong: <strong className="font-semibold" /> }}
          />
        </p>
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
            <Ban aria-hidden="true" />
            {t("disable.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
