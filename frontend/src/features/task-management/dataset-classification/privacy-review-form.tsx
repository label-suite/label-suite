import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { TaskDatasetReviewOutcome } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import {
  admitAttachments,
  ATTACHMENT_EXTENSIONS,
  attachmentKind,
  type RejectedAttachment,
} from "../task-new/guidelines/attachment-rules";
import { GuidelineFileRow } from "../task-new/guidelines/guideline-file-row";
import type { GuidelineFile } from "../task-new/guidelines/task-new-guidelines-store";
import type { FileCheck } from "./classification-problems";
import { REVIEW_OUTCOMES, type FileReview } from "./classification-state";
import { useClassificationText, type ClassificationPlace } from "./use-classification-text";

const ACCEPT = ATTACHMENT_EXTENSIONS.map((extension) => `.${extension}`).join(",");
const BYTES_PER_MB = 1_048_576;
const FIELD_LABEL = "text-(length:--text-meta) font-semibold text-foreground";
const HELP = "text-(length:--text-label) text-muted-foreground";

/** Props of {@link PrivacyReviewForm}. */
export interface PrivacyReviewFormProps {
  /** The reviewed file's name. */
  fileName: string;
  /** The review as filled in. */
  review: FileReview;
  /** What is wrong with it. */
  problems: FileCheck["review"];
  /** Where the classification is shown. */
  place: ClassificationPlace;
  /** The options' `limits.reviewBasisMaxLength`. */
  basisMaxLength: number;
  /** The options' `limits.guidelineAttachmentMaxBytes`, the document's limit too. */
  evidenceMaxBytes: number;
  /** A reload could not bring the document back. */
  evidenceLost: boolean;
  /** Chooses the result. */
  onOutcomeChange: (outcome: TaskDatasetReviewOutcome) => void;
  /** Sets the basis as typed; nothing is cut. */
  onBasisChange: (basis: string) => void;
  /** Attaches the document, or removes it with null. */
  onEvidenceChange: (evidence: GuidelineFile | null) => void;
}

/** The mark of a field that has to be filled in; hidden from screen readers. */
function RequiredMark() {
  return (
    <span aria-hidden="true" className="ml-0.5 text-error">
      *
    </span>
  );
}

/** The three results, one Tab stop; the group is described by what is wrong. */
function OutcomeField({
  review,
  message,
  onOutcomeChange,
}: Pick<PrivacyReviewFormProps, "review" | "onOutcomeChange"> & { message: string | null }) {
  const { t } = useTranslation("taskNew");
  const id = useId();
  return (
    <fieldset
      aria-describedby={message === null ? undefined : `${id}-error`}
      className="flex min-w-0 flex-col gap-(--space-xs)"
    >
      <legend className={`mb-(--space-xs) ${FIELD_LABEL}`}>
        {t("classification.review.outcome")}
        <RequiredMark />
      </legend>
      {REVIEW_OUTCOMES.map((outcome) => (
        <label
          key={outcome}
          className="flex cursor-pointer items-start gap-(--space-sm) text-(length:--text-caption) text-foreground"
        >
          <input
            type="radio"
            name={`${id}-outcome`}
            value={outcome}
            checked={review.outcome === outcome}
            onChange={() => {
              onOutcomeChange(outcome);
            }}
            className="mt-1 shrink-0 accent-primary dark:scheme-dark"
          />
          <span>{t(`classification.review.outcomes.${outcome}`)}</span>
        </label>
      ))}
      <FieldError id={`${id}-error`} testId="review-outcome-error" show={message !== null}>
        {message ?? ""}
      </FieldError>
    </fieldset>
  );
}

/** The basis, with its reminder and, on the next line, what is wrong. */
function BasisField({
  review,
  message,
  basisMaxLength,
  onBasisChange,
}: Pick<PrivacyReviewFormProps, "review" | "basisMaxLength" | "onBasisChange"> & {
  message: string | null;
}) {
  const { t, i18n } = useTranslation("taskNew");
  const id = useId();
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <Label htmlFor={id} className={FIELD_LABEL}>
        <span>
          {t("classification.review.basis")}
          <RequiredMark />
        </span>
      </Label>
      <Textarea
        id={id}
        rows={3}
        aria-required="true"
        value={review.basis}
        placeholder={t("classification.review.basisPlaceholder")}
        aria-invalid={message === null ? undefined : true}
        aria-describedby={message === null ? `${id}-help` : `${id}-help ${id}-error`}
        onChange={(event) => {
          onBasisChange(event.target.value);
        }}
      />
      <span id={`${id}-help`} className={HELP}>
        {t("classification.review.basisHelp", {
          max: new Intl.NumberFormat(i18n.language).format(basisMaxLength),
        })}
      </span>
      <FieldError id={`${id}-error`} testId="review-basis-error" show={message !== null}>
        {message ?? ""}
      </FieldError>
    </div>
  );
}

/** Adds and removes the document, and the sentence about a file kept out; null for none. */
function useEvidence({
  review: { evidence },
  evidenceMaxBytes,
  onEvidenceChange,
}: Pick<PrivacyReviewFormProps, "review" | "evidenceMaxBytes" | "onEvidenceChange">) {
  const { t } = useTranslation("taskNew");
  const [rejected, setRejected] = useState<RejectedAttachment | null>(null);

  const add = (files: readonly File[]) => {
    const result = admitAttachments(evidence === null ? [] : [evidence.file], files, {
      maxBytes: evidenceMaxBytes,
      maxCount: 1,
    });
    setRejected(result.rejected[0] ?? null);
    const [file] = result.accepted;
    if (file !== undefined)
      onEvidenceChange({ id: "evidence", file, kind: attachmentKind(file.name) });
  };
  const rejectedText = ({ name, reason }: RejectedAttachment): string =>
    reason === "count"
      ? t("classification.review.evidenceTaken", { name })
      : t(`guidelines.rejected.${reason}`, {
          name,
          max: Math.round(evidenceMaxBytes / BYTES_PER_MB),
        });

  return {
    rejected: rejected === null ? null : rejectedText(rejected),
    add,
    remove: () => {
      setRejected(null);
      onEvidenceChange(null);
    },
  };
}

/**
 * The supporting document, at most one (ui-design §第二步與任務詳情共用 第 7
 * 條): checked like a guideline attachment. A file kept out changes nothing
 * but the note; the document has to be removed before another one is taken.
 */
function EvidenceField({
  fileName,
  review,
  evidenceMaxBytes,
  evidenceLost,
  onEvidenceChange,
}: Pick<
  PrivacyReviewFormProps,
  "fileName" | "review" | "evidenceMaxBytes" | "evidenceLost" | "onEvidenceChange"
>) {
  const { t } = useTranslation("taskNew");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { rejected, add, remove } = useEvidence({ review, evidenceMaxBytes, onEvidenceChange });
  const { evidence } = review;

  return (
    <div className="flex flex-col items-start gap-(--space-xs)">
      <span id={`${id}-label`} className={FIELD_LABEL}>
        {t("classification.review.evidence")}
      </span>
      <Button
        ref={button}
        id={`${id}-choose`}
        type="button"
        variant="outline"
        aria-labelledby={`${id}-choose ${id}-label`}
        aria-describedby={`${id}-help`}
        onClick={() => input.current?.click()}
      >
        {t("classification.review.choose")}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="review-evidence-input"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) add(files);
        }}
      />
      <span id={`${id}-help`} className={HELP}>
        {t("classification.review.evidenceHelp")}
      </span>
      {evidence === null ? null : (
        <ul className="w-full">
          <GuidelineFileRow
            entry={evidence}
            disabled={false}
            onRemove={() => {
              remove();
              button.current?.focus();
            }}
          />
        </ul>
      )}
      {evidenceLost && evidence === null ? (
        <span className="text-(length:--text-label) text-info">
          {t("classification.review.evidenceLost", { name: fileName })}
        </span>
      ) : null}
      <span
        role="status"
        className="text-(length:--text-label) [overflow-wrap:anywhere] text-error"
      >
        {rejected}
      </span>
    </div>
  );
}

/**
 * One file's personal data review (spec 03-02 §個資審查): the creator's own
 * statement, with a result, a basis and an optional document. A region named
 * with the file, whose name wraps in full.
 */
export function PrivacyReviewForm(props: PrivacyReviewFormProps) {
  const { fileName, problems, place } = props;
  const { t } = useTranslation("taskNew");
  const text = useClassificationText(place);
  const titleId = useId();
  const message = (problem: FileCheck["review"]["outcome"]) =>
    problem === null ? null : text.problem(problem, fileName);
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-(--space-sm)">
      <h3
        id={titleId}
        className="text-(length:--text-caption) font-semibold [overflow-wrap:anywhere] text-foreground"
      >
        {t("classification.review.title", { name: fileName })}
      </h3>
      <div className="flex flex-col gap-(--space-md) rounded-md border border-border bg-surface-subtle p-(--space-md)">
        <OutcomeField {...props} message={message(problems.outcome)} />
        <BasisField {...props} message={message(problems.basis)} />
        <EvidenceField {...props} />
      </div>
    </section>
  );
}
