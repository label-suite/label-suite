import { useState } from "react";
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
import { closeEvents } from "@/lib/use-locked-submit";

import { DialogTextField } from "./dialog-text-field";
import { checkReason, reasonErrorText, type ReasonProblem } from "./lifecycle-errors";

/** The reason field's id. */
const REASON_ID = "back-to-draft-reason";

/** Props of {@link ReasonForm}. */
interface ReasonFormProps {
  /** The reason as typed. */
  reason: string;
  /** The reason was changed. */
  onChange: (reason: string) => void;
  /** While it is being sent. */
  submitting: boolean;
  /** 「取消」 or Esc. */
  onCancel: () => void;
  /** Sends the task back; resolves with what is wrong with the reason, or null. */
  onSubmit: () => Promise<ReasonProblem | null>;
}

/** The optional reason and the buttons; it is checked on 「退回草稿」 only, never cut. */
function ReasonForm({ reason, onChange, submitting, onCancel, onSubmit }: ReasonFormProps) {
  const { t } = useTranslation("taskDetail");
  const [problem, setProblem] = useState<ReasonProblem | null>(null);

  const show = (found: ReasonProblem | null) => {
    setProblem(found);
    if (found !== null) document.getElementById(REASON_ID)?.focus();
  };

  const submit = async () => {
    if (submitting) return;
    const found = checkReason(reason);
    show(found);
    if (found === null) show(await onSubmit());
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-(--space-md)"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogTextField
        id={REASON_ID}
        label={t("overview.lifecycle.backToDraft.reason")}
        value={reason}
        error={
          problem === null
            ? null
            : reasonErrorText(problem, reason, (key, options) => t(key, options ?? {}))
        }
        errorTestId="back-to-draft-reason-error"
        readOnly={submitting}
        onChange={(value) => {
          onChange(value);
          setProblem(null);
        }}
      />
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          aria-disabled={submitting ? true : undefined}
          onClick={onCancel}
        >
          {t("overview.publish.cancel")}
        </Button>
        <Button type="submit" variant="destructive" loading={submitting}>
          {t("overview.actions.backToDraft")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Props of {@link BackToDraftDialog}. */
export interface BackToDraftDialogProps extends ReasonFormProps {
  /** Whether it is open. */
  open: boolean;
  /** Called as it closes, to put focus where it belongs. */
  onClosed: () => void;
}

/**
 * The question before a task goes back to draft (ui-design §退回草稿; spec
 * 03-03 §任務的五個狀態與轉換 第 5、7 條): what closes, what is kept, and an
 * optional reason. It opens on the reason and ignores a click on the mask, so
 * a slip does not lose what was typed. The text belongs to the caller, which
 * keeps it in memory only, since it may quote answers (Hard Rule 6).
 */
export function BackToDraftDialog({ open, onClosed, ...form }: BackToDraftDialogProps) {
  const { t } = useTranslation("taskDetail");
  const { submitting, onCancel } = form;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !submitting) onCancel();
      }}
    >
      <DialogContent
        {...closeEvents({ submitting, onClose: onCancel, returnFocus: null, maskCloses: false })}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(REASON_ID)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("overview.lifecycle.backToDraft.title")}</DialogTitle>
          <DialogDescription>{t("overview.lifecycle.backToDraft.description")}</DialogDescription>
        </DialogHeader>
        <ReasonForm {...form} />
      </DialogContent>
    </Dialog>
  );
}
