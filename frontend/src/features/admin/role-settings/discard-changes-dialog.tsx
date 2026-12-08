import { useRef } from "react";
import { TriangleAlert } from "lucide-react";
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

/** Props of {@link DiscardChangesDialog}. */
export interface DiscardChangesDialogProps {
  /** Keeps editing: closes the dialog and keeps the draft. */
  onKeep: () => void;
  /** Discards the draft and goes back to view mode. */
  onDiscard: () => void;
  /** Where focus goes when the dialog closes: 取消, while it is still on screen. */
  returnFocus: HTMLElement | null;
}

/**
 * The cancel confirmation (role-settings ui-design §元件樹 DiscardChangesDialog,
 * §互動與表單; spec 06-02 §取消要先確認; prototype `#dirtyModal`): an
 * `alertdialog` with the warning icon over 「有未儲存的變更」, its description, and
 * 繼續編輯 then 放棄變更. A click on the mask does not close it; Esc keeps
 * editing; focus starts on 放棄變更, so Enter discards through the native
 * button (clarification Q17). Focus goes back to 取消 when it closes.
 */
export function DiscardChangesDialog({
  onKeep,
  onDiscard,
  returnFocus,
}: DiscardChangesDialogProps) {
  const { t } = useTranslation("admin");
  const discardRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onKeep();
      }}
    >
      <DialogContent
        role="alertdialog"
        className="text-center sm:max-w-100"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          discardRef.current?.focus();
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
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-warning-bg text-warning">
          <TriangleAlert aria-hidden="true" className="size-6" />
        </span>
        <DialogHeader className="pr-0">
          <DialogTitle>{t("roleSettings.discard.title")}</DialogTitle>
          <DialogDescription>{t("roleSettings.discard.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:justify-center">
          <Button type="button" variant="ghost" onClick={onKeep}>
            {t("roleSettings.discard.keep")}
          </Button>
          <Button ref={discardRef} type="button" variant="destructive" onClick={onDiscard}>
            {t("roleSettings.discard.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
