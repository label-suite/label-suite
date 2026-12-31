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

import { SETTINGS_CANCEL_ID, flushSettingsFocus, requestSettingsFocus } from "./settings-focus";

/** Props of {@link SettingsLeaveDialog}. */
export interface SettingsLeaveDialogProps {
  /** True while the question is asked. */
  open: boolean;
  /** What is lost, when it is more than the section's changes. */
  description?: string;
  /** 「取消」 or Esc: stay, focus back on the card's 「取消」. */
  onKeepEditing: () => void;
  /** 「放棄變更」: drop the changes and go on. */
  onDiscard: () => void;
}

/**
 * 「放棄未儲存的變更？」 (ui-design §元件樹 SettingsLeaveDialog, §響應式與 a11y;
 * spec 03-03 §設定分頁 第 14–16 條): one in-page alert dialog for switching
 * sections or tabs, 「取消」, the breadcrumb and closing the workspace tab.
 * Focus starts on 「取消」; keeping returns it to the card's 「取消」, or to where
 * it was when no section is in edit (an unfinished publication), and
 * discarding leaves it to the action that goes on.
 */
export function SettingsLeaveDialog({
  open,
  description,
  onKeepEditing,
  onDiscard,
}: SettingsLeaveDialogProps) {
  const { t } = useTranslation("taskDetail");
  const keepRef = useRef<HTMLButtonElement>(null);
  const discarded = useRef(false);
  const before = useRef<Element | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onKeepEditing();
      }}
    >
      <DialogContent
        role="alertdialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          discarded.current = false;
          before.current = document.activeElement;
          keepRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!discarded.current) {
            if (document.getElementById(SETTINGS_CANCEL_ID) !== null) {
              requestSettingsFocus(SETTINGS_CANCEL_ID);
            } else if (before.current instanceof HTMLElement) before.current.focus();
          }
          flushSettingsFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("settings.leave.title")}</DialogTitle>
          <DialogDescription>{description ?? t("settings.leave.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={keepRef} type="button" variant="outline" onClick={onKeepEditing}>
            {t("settings.leave.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              discarded.current = true;
              onDiscard();
            }}
          >
            {t("settings.leave.discard")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
