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

/** Props of {@link IsolationOffDialog}. */
export interface IsolationOffDialogProps {
  /** Whether the question is open. */
  open: boolean;
  /** The id of the switch that asked; focus goes back to it on close. */
  returnFocusId: string;
  /** 「取消」 or Esc: isolation stays on. */
  onCancel: () => void;
  /** 「關掉隔離」: the switch turns off in the draft. */
  onConfirm: () => void;
}

/**
 * 「關掉資料隔離？」 (approved screen 9; ui-design §關掉資料隔離, W5; spec
 * task-settings 「在抽樣設定關掉資料隔離先在畫面上確認」): an alert dialog that
 * opens with focus on 「取消」, ignores a click on the overlay, treats Esc as
 * 「取消」, and puts focus back on the switch when it closes.
 */
export function IsolationOffDialog({
  open,
  returnFocusId,
  onCancel,
  onConfirm,
}: IsolationOffDialogProps) {
  const { t } = useTranslation("taskDetail");
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(returnFocusId)?.focus();
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("settings.sampling.isolationDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("settings.sampling.isolationDialog.description")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel}>
            {t("settings.sampling.isolationDialog.cancel")}
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm}>
            {t("settings.sampling.isolationDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
