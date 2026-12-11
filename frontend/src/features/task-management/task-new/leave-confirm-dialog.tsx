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

/** Props of {@link LeaveConfirmDialog}. */
export interface LeaveConfirmDialogProps {
  /** True while the question is asked. */
  open: boolean;
  /** 「繼續編輯」, Esc or a click outside: stay where you are. */
  onKeepEditing: () => void;
  /** 「離開」: discard the content. */
  onLeave: () => void;
}

/**
 * 「離開此頁面？」 (ui-design §離開確認視窗; clarification Q12): shared by
 * 「取消」 and closing the New Task tab. Focus starts on 「繼續編輯」; Esc and a
 * click outside are 「繼續編輯」; when it closes focus goes back to whatever
 * had it when it opened (the Cancel button or the tab's close button).
 */
export function LeaveConfirmDialog({ open, onKeepEditing, onLeave }: LeaveConfirmDialogProps) {
  const { t } = useTranslation("taskNew");
  const keepRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onKeepEditing();
      }}
    >
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          openerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          keepRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          openerRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("leave.title")}</DialogTitle>
          <DialogDescription>{t("leave.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={keepRef} type="button" variant="secondary" onClick={onKeepEditing}>
            {t("leave.keep")}
          </Button>
          <Button type="button" variant="destructive" onClick={onLeave}>
            {t("leave.leave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
