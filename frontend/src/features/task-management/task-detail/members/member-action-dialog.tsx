import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import type { CopyLine, MemberActionCopy } from "./member-action-copy";

/** Props of {@link MemberActionDialog}. */
export interface MemberActionDialogProps {
  /** What the dialog says; null keeps it closed. */
  copy: MemberActionCopy | null;
  /** While the action is out: both buttons take no press and Esc does nothing. */
  confirming: boolean;
  /** 「取消」 or Esc. */
  onCancel: () => void;
  /** The confirm button. */
  onConfirm: () => void;
  /** Called as it closes, to put focus where the caller wants it. */
  onClosed: () => void;
}

/**
 * The disable and remove confirmation (approved screen 7; ui-design §元件樹
 * MemberActionDialog, W3, W5; spec task-members 「停用與移除前先試算影響並二次
 * 確認」): an alert dialog that opens with focus on 「取消」, ignores a click on
 * the overlay and treats Esc as 「取消」; the title, one paragraph of
 * consequences, the warnings that do not block, and a red confirm button.
 */
export function MemberActionDialog({
  copy,
  confirming,
  onCancel,
  onConfirm,
  onClosed,
}: MemberActionDialogProps) {
  const { t } = useTranslation("taskDetail");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const say = (line: CopyLine) => t(line.key, line.values ?? {});

  return (
    <Dialog
      open={copy !== null}
      onOpenChange={(next) => {
        if (!next && !confirming) onCancel();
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
          onClosed();
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault();
        }}
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
      >
        {copy === null ? null : (
          <>
            <DialogHeader>
              {/* An Email has no spaces: broken anywhere, a long one stays inside a phone's dialog. */}
              <DialogTitle className="[overflow-wrap:anywhere]">{say(copy.title)}</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">
                {copy.body.map(say).join("")}
              </DialogDescription>
            </DialogHeader>
            {copy.warnings.map((warning) => (
              <Alert key={warning.key} variant="warning" role="note">
                <AlertDescription>{say(warning)}</AlertDescription>
              </Alert>
            ))}
            <DialogFooter>
              <Button
                ref={cancelRef}
                type="button"
                variant="outline"
                aria-disabled={confirming ? true : undefined}
                onClick={onCancel}
              >
                {t("members.dialog.cancel")}
              </Button>
              <Button type="button" variant="destructive" loading={confirming} onClick={onConfirm}>
                {say(copy.confirm)}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
