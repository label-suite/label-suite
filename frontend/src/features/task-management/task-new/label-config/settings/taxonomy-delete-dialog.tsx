import { useRef } from "react";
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

/** Props of {@link TaxonomyDeleteDialog}. */
export interface TaxonomyDeleteDialogProps {
  /** How many nodes the branch has under it. */
  count: number;
  /** Keeps the branch: closes the dialog. */
  onCancel: () => void;
  /** Deletes the branch. */
  onConfirm: () => void;
  /** Where focus goes back after a cancel: the branch's delete button. */
  returnFocus: HTMLElement | null;
}

/**
 * The branch delete confirmation (ui-design §刪除分支確認; spec
 * task-label-config 「刪除階層標籤的節點」; clarification Q21): an
 * `alertdialog` naming how many child labels go with it. Focus starts on
 * 「刪除」; Esc cancels; a click on the mask does not close it (UXC-10, unlike
 * the prototype); after a cancel focus goes back to the delete button.
 */
export function TaxonomyDeleteDialog({
  count,
  onCancel,
  onConfirm,
  returnFocus,
}: TaxonomyDeleteDialogProps) {
  const { t } = useTranslation("taskNew");
  const confirmRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        className="sm:max-w-100"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          confirmRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocus?.isConnected === true) returnFocus.focus();
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
      >
        <DialogHeader className="pr-0">
          <DialogTitle>{t("labelConfig.tree.deleteDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("labelConfig.tree.deleteDialog.description", { count })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("labelConfig.tree.deleteDialog.cancel")}
          </Button>
          <Button ref={confirmRef} type="button" variant="destructive" onClick={onConfirm}>
            {t("labelConfig.tree.deleteDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
