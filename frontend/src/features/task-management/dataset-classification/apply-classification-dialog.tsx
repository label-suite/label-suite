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

/** Props of {@link ApplyClassificationDialog}. */
export interface ApplyClassificationDialogProps {
  /** True while the question is asked. */
  open: boolean;
  /** The file whose classification is copied. */
  fileName: string;
  /** How many files it replaces the classification of. */
  otherCount: number;
  /** 「取消」, Esc or a click outside. */
  onCancel: () => void;
  /** 「套用」. */
  onConfirm: () => void;
  /** Where focus goes back to when it closes. */
  returnFocus: () => HTMLElement | null;
}

/**
 * The question before one file's classification replaces the others' (ui-design
 * N4; spec 03-02 §多個檔案、重新上傳與回上一步 第 1 條). Focus starts on 「取消」.
 */
export function ApplyClassificationDialog({
  open,
  fileName,
  otherCount,
  onCancel,
  onConfirm,
  returnFocus,
}: ApplyClassificationDialogProps) {
  const { t } = useTranslation("taskNew");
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
          returnFocus()?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("classification.applyDialog.title")}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            {t("classification.applyDialog.description", {
              name: fileName,
              count: otherCount,
              n: otherCount,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel}>
            {t("actions.cancel")}
          </Button>
          <Button type="button" variant="cta" onClick={onConfirm}>
            {t("classification.applyDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
