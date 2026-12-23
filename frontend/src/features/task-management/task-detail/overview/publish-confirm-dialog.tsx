import { useRef } from "react";
import { useTranslation } from "react-i18next";

import type { TaskPublicationOptionData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { closeEvents } from "@/lib/use-locked-submit";

/** Which publication the dialog asks about. */
export interface ConfirmedPublication {
  /** A trial round or the official run. */
  kind: TaskPublicationOptionData["kind"];
  /** The round it would publish; null for the official run. */
  roundNo: number | null;
}

/** Props of {@link PublishConfirmDialog}. */
export interface PublishConfirmDialogProps {
  /** What to ask about; null keeps the dialog closed. */
  publication: ConfirmedPublication | null;
  /** While it is being sent: both buttons take no press and Esc does nothing. */
  submitting: boolean;
  /** 「取消」 or Esc. */
  onCancel: () => void;
  /** 「發布」 or 「開始正式標記」. */
  onConfirm: () => void;
  /** Called as it closes, to put focus where it belongs. */
  onClosed: () => void;
}

/**
 * The question before publishing a task without an active arbiter (ui-design
 * §元件樹 PublishConfirmDialog, §發布的步驟; spec 03-03 §試標回合 第 27 條): an
 * alert dialog that opens with focus on 「取消」 and ignores a click on the
 * mask. It says who will rule on disputes; it never stops the publication.
 */
export function PublishConfirmDialog({
  publication,
  submitting,
  onCancel,
  onConfirm,
  onClosed,
}: PublishConfirmDialogProps) {
  const { t } = useTranslation("taskDetail");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const official = publication?.kind === "official_run";

  return (
    <Dialog
      open={publication !== null}
      onOpenChange={(next) => {
        if (!next && !submitting) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        {...closeEvents({ submitting, onClose: onCancel, returnFocus: null, maskCloses: false })}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {official
              ? t("overview.publish.confirm.officialTitle")
              : t("overview.publish.confirm.roundTitle", { n: publication?.roundNo })}
          </DialogTitle>
          <DialogDescription>{t("overview.publish.confirm.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            ref={cancelRef}
            type="button"
            variant="outline"
            aria-disabled={submitting ? true : undefined}
            onClick={onCancel}
          >
            {t("overview.publish.cancel")}
          </Button>
          <Button type="button" variant="cta" loading={submitting} onClick={onConfirm}>
            {official ? t("overview.actions.startOfficial") : t("overview.publish.confirm.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
