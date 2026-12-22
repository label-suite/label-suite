import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { TaskRevisionNotes } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ToastNotice } from "@/components/ui/toast";
import { closeEvents } from "@/lib/use-locked-submit";

import { noteErrorText, type NoteError, type NoteField } from "./publication-errors";
import {
  checkRevision,
  noteLength,
  revisionPayload,
  shownFields,
  type RevisionDraft,
} from "./revision-notes";

/** Each field's id in the page; its message's id and test id derive from the slug. */
const SLUGS: Record<NoteField, string> = {
  priorRoundFindings: "prior-round-findings",
  guidelineChangeSummary: "guideline-change-summary",
  noChangeReason: "no-change-reason",
};

function fieldId(field: NoteField): string {
  return `revision-${SLUGS[field]}`;
}

/** Puts focus on the first field with an error, once it is on screen. */
function focusFirst(errors: readonly NoteError[]): void {
  const [first] = errors;
  if (first !== undefined) document.getElementById(fieldId(first.field))?.focus();
}

/** Props of {@link NoteTextField}. */
interface NoteTextFieldProps {
  /** Which field. */
  field: NoteField;
  /** Its text. */
  value: string;
  /** Its error, or undefined. */
  error: NoteError | undefined;
  /** While the notes are being sent. */
  readOnly: boolean;
  /** Its text changed. */
  onChange: (value: string) => void;
}

/** One required multi-line field: its name, its text and its own message. */
function NoteTextField({ field, value, error, readOnly, onChange }: NoteTextFieldProps) {
  const { t } = useTranslation("taskDetail");
  const id = fieldId(field);
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <Label
        htmlFor={id}
        className="gap-0.5 text-(length:--text-label) leading-normal font-semibold tracking-wide text-muted-foreground uppercase"
      >
        {t(`overview.publish.notes.fields.${field}`)}
        <span aria-hidden="true" className="text-error">
          *
        </span>
      </Label>
      <Textarea
        id={id}
        value={value}
        readOnly={readOnly}
        aria-required="true"
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error === undefined ? undefined : errorId}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldError id={errorId} testId={`${SLUGS[field]}-error`} show={error !== undefined}>
        {error === undefined
          ? ""
          : noteErrorText(error, noteLength(value), (key, options) => t(key, options ?? {}))}
      </FieldError>
    </div>
  );
}

/** Props of {@link UnchangedBox}. */
interface UnchangedBoxProps {
  /** Whether it is ticked. */
  checked: boolean;
  /** While the notes are being sent. */
  disabled: boolean;
  /** It was ticked or unticked. */
  onChange: (checked: boolean) => void;
}

/** 「本輪未變更指引」, which swaps the second field. */
function UnchangedBox({ checked, disabled, onChange }: UnchangedBoxProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <label className="inline-flex min-h-9 items-center gap-(--space-sm) self-start text-(length:--text-caption) text-foreground">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      {t("overview.publish.notes.unchanged")}
    </label>
  );
}

/** Props of {@link NotesForm}. */
interface NotesFormProps {
  /** The round the notes are for. */
  roundNo: number;
  /** The notes as typed. */
  draft: RevisionDraft;
  /** The notes were changed. */
  onChange: (change: (draft: RevisionDraft) => RevisionDraft) => void;
  /** While the notes are being sent. */
  submitting: boolean;
  /** 「取消」. */
  onCancel: () => void;
  /** Sends the notes; resolves with the errors to show at the fields. */
  onSubmit: (notes: TaskRevisionNotes) => Promise<readonly NoteError[]>;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
}

/**
 * The fields and the buttons. What is typed belongs to the caller, which
 * clears it when the dialog closes and keeps it in memory only, since notes
 * may quote answers (Hard Rule 6).
 */
function NotesForm({
  roundNo,
  draft,
  onChange,
  submitting,
  onCancel,
  onSubmit,
  notify,
}: NotesFormProps) {
  const { t } = useTranslation("taskDetail");
  const [errors, setErrors] = useState<readonly NoteError[]>([]);
  const [findings, second] = shownFields(draft.unchanged);

  const show = (found: readonly NoteError[]) => {
    setErrors(found);
    focusFirst(found);
  };

  const submit = async () => {
    if (submitting) return;
    const found = checkRevision(draft);
    show(found);
    const missing = found.filter((each) => each.problem === "required");
    if (missing.length > 0) {
      const fields = missing
        .map((each) => t(`overview.publish.notes.fields.${each.field}`))
        .join(t("overview.publish.memberGapJoiner"));
      notify({
        variant: "error",
        message: t("overview.publish.notes.incomplete", { n: roundNo, fields }),
        placement: "bottom-end",
      });
    }
    if (found.length === 0) show(await onSubmit(revisionPayload(draft)));
  };

  const textField = (field: NoteField) => (
    <NoteTextField
      key={field}
      field={field}
      value={draft.texts[field]}
      error={errors.find((each) => each.field === field)}
      readOnly={submitting}
      onChange={(value) => {
        onChange((current) => ({ ...current, texts: { ...current.texts, [field]: value } }));
        setErrors((current) => current.filter((each) => each.field !== field));
      }}
    />
  );

  return (
    <form
      noValidate
      className="flex flex-col gap-(--space-md)"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {textField(findings)}
      <UnchangedBox
        checked={draft.unchanged}
        disabled={submitting}
        onChange={(unchanged) => {
          onChange((current) => ({ ...current, unchanged }));
        }}
      />
      {textField(second)}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          aria-disabled={submitting ? true : undefined}
          onClick={onCancel}
        >
          {t("overview.publish.cancel")}
        </Button>
        <Button type="submit" variant="cta" loading={submitting}>
          {t("overview.publish.notes.submit", { n: roundNo })}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Props of {@link RevisionNotesDialog}. */
export interface RevisionNotesDialogProps extends Omit<NotesFormProps, "roundNo"> {
  /** The round to create; null keeps the dialog closed. */
  roundNo: number | null;
  /** Called as it closes, to put focus where it belongs. */
  onClosed: () => void;
}

/**
 * The revision notes a second or later trial round needs (ui-design §元件樹
 * RevisionNotesDialog, §發布的步驟; spec 03-03 §試標回合 第 10–14 條): what the
 * previous round found, and either what changed in the guideline or why
 * nothing did. Checked on 「建立 R{n}」 only, with every error under its own
 * field. It opens on the first field and ignores a click on the mask, so a
 * slip does not lose long texts.
 */
export function RevisionNotesDialog({
  roundNo,
  submitting,
  onCancel,
  onClosed,
  ...form
}: RevisionNotesDialogProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <Dialog
      open={roundNo !== null}
      onOpenChange={(next) => {
        if (!next && !submitting) onCancel();
      }}
    >
      <DialogContent
        {...closeEvents({ submitting, onClose: onCancel, returnFocus: null, maskCloses: false })}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(fieldId("priorRoundFindings"))?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("overview.publish.notes.title", { n: roundNo })}</DialogTitle>
          <DialogDescription>{t("overview.publish.notes.description")}</DialogDescription>
        </DialogHeader>
        {roundNo === null ? null : (
          <NotesForm roundNo={roundNo} submitting={submitting} onCancel={onCancel} {...form} />
        )}
      </DialogContent>
    </Dialog>
  );
}
