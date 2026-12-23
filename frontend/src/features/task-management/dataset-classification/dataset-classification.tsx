import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import type { PagedJsonProps } from "../task-new/dataset/paged-json";
import type { FieldRoles } from "../task-new/field-role";
import { ApplyClassificationDialog } from "./apply-classification-dialog";
import { ClassificationFileButtons } from "./classification-file-buttons";
import type { ClassificationFile } from "./classification-files";
import { ClassificationNotes, type ClassificationAnnouncement } from "./classification-notes";
import type { ClassificationCheck, FileCheck } from "./classification-problems";
import {
  applyToOthers,
  fileClassification,
  markRestOther,
  restColumns,
  revertedTitle,
  setColumnKind,
  setReviewBasis,
  setReviewEvidence,
  setReviewOutcome,
  type ClassificationState,
  type FileColumns,
} from "./classification-state";
import { ClassificationSummary } from "./classification-summary";
import { ClassificationRows } from "./classification-rows";
import { ColumnContentDialog } from "./column-content-dialog";
import { PrivacyReviewForm } from "./privacy-review-form";
import type { ClassificationPlace } from "./use-classification-text";

/** A file the page asks to show, as when a save stops at its first problem. */
export interface RevealedFile {
  /** The file. */
  fileId: string;
  /** Rises with every request, so the same file can be asked for again. */
  n: number;
}

/** Props of {@link DatasetClassification}. */
export interface DatasetClassificationProps {
  /** The files to classify, in order: every file, or only the new ones of a draft. */
  files: readonly ClassificationFile[];
  /** What has been filled in, kept by the page's own store. */
  state: ClassificationState;
  /** `checkClassification` of the same files and state, which the page reads as well. */
  check: ClassificationCheck;
  /** The columns' roles from the basics. */
  roles: FieldRoles;
  /** New Task's second step, or a draft's basics. */
  place: ClassificationPlace;
  /** The options' `limits.reviewBasisMaxLength`. */
  basisMaxLength: number;
  /** The options' `limits.guidelineAttachmentMaxBytes`. */
  evidenceMaxBytes: number;
  /** The files whose document a reload could not bring back, by id; none by default. */
  evidenceLost?: ReadonlySet<string>;
  /** The opened column's value, a page at a time. */
  content: Omit<PagedJsonProps, "onLoadMore">;
  /** The file to show now; the user can still choose another one. */
  reveal?: RevealedFile | null;
  /** Applies a change to the current state. */
  onChange: (change: (state: ClassificationState) => ClassificationState) => void;
  /** Starts reading a column's first value (a `preview` job with its `column`). */
  onOpenContent: (fileId: string, column: string) => void;
  /** Asks for its next page. */
  onLoadMoreContent: () => void;
  /** Stops reading it. */
  onCloseContent: () => void;
}

function columnsOf(file: ClassificationFile): FileColumns {
  return { id: file.id, columns: file.columns.map((column) => column.name) };
}

/** Props of {@link NoAnswerNote}. */
interface NoAnswerNoteProps {
  /** Which hint; null for none. */
  hint: FileCheck["noAnswer"];
}

/** The hint about a file without an answer column; it holds nothing back. */
function NoAnswerNote({ hint }: NoAnswerNoteProps) {
  const { t } = useTranslation("taskNew");
  if (hint === null) return null;
  return (
    <Alert variant={hint === "withTest" ? "warning" : "info"} role="note">
      <AlertDescription>
        {t(
          hint === "withTest"
            ? "classification.hints.noAnswerWithTest"
            : "classification.hints.noAnswer",
        )}
      </AlertDescription>
    </Alert>
  );
}

/** The two actions on whole files, and what they say when they are done. */
function useBatchActions({ files, state, roles, onChange }: DatasetClassificationProps) {
  const { t, i18n } = useTranslation("taskNew");
  const [announcement, setAnnouncement] = useState<ClassificationAnnouncement | null>(null);

  const announce = (key: "applied" | "marked", count: number) => {
    const n = new Intl.NumberFormat(i18n.language).format(count);
    const text = t(`classification.notes.${key}`, { count, n });
    setAnnouncement((last) => ({ id: (last?.id ?? 0) + 1, text }));
  };
  return {
    announcement,
    markRest: (file: ClassificationFile) => {
      const columns = columnsOf(file);
      announce("marked", restColumns(state, columns, roles).length);
      onChange((current) => markRestOther(current, columns, roles));
    },
    apply: (fromId: string) => {
      announce("applied", files.length - 1);
      onChange((current) => applyToOthers(current, fromId, files.map(columnsOf)));
    },
  };
}

/** Props of {@link FileSection}. */
interface FileSectionProps extends DatasetClassificationProps {
  /** The shown file. */
  file: ClassificationFile;
  /** Its result. */
  fileCheck: FileCheck;
  /** Marks the rest of its columns. */
  onMarkRest: () => void;
  /** Applies its classification to the others. */
  onApply: () => void;
}

/** The shown file: its counts, its table, its review and the two dialogs. */
function FileSection({ file, fileCheck, onMarkRest, onApply, ...props }: FileSectionProps) {
  const { files, state, roles, place, onChange } = props;
  const [column, setColumn] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const viewButton = useRef<HTMLButtonElement | null>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
  const filled = fileClassification(state, file.id);

  return (
    <>
      <ClassificationSummary
        check={fileCheck}
        restCount={restColumns(state, columnsOf(file), roles).length}
        onMarkRest={onMarkRest}
        showApply={files.length > 1}
        onApply={() => {
          setAsking(true);
        }}
        applyRef={applyButton}
      />
      <ClassificationRows
        file={file}
        check={fileCheck}
        kinds={filled.kinds}
        roles={roles}
        place={place}
        onKindChange={(name, kind) => {
          onChange((current) => setColumnKind(current, file.id, name, kind));
        }}
        onViewContent={(name, opener) => {
          viewButton.current = opener;
          setColumn(name);
          props.onOpenContent(file.id, name);
        }}
      />
      <NoAnswerNote hint={fileCheck.noAnswer} />
      <PrivacyReviewForm
        fileName={file.name}
        review={filled.review}
        problems={fileCheck.review}
        place={place}
        basisMaxLength={props.basisMaxLength}
        evidenceMaxBytes={props.evidenceMaxBytes}
        evidenceLost={props.evidenceLost?.has(file.id) ?? false}
        onOutcomeChange={(outcome) => {
          onChange((current) => setReviewOutcome(current, file.id, outcome));
        }}
        onBasisChange={(basis) => {
          onChange((current) => setReviewBasis(current, file.id, basis));
        }}
        onEvidenceChange={(evidence) => {
          onChange((current) => setReviewEvidence(current, file.id, evidence));
        }}
      />
      <ColumnContentDialog
        {...props.content}
        column={column}
        fileName={file.name}
        onLoadMore={props.onLoadMoreContent}
        onClose={() => {
          setColumn(null);
          props.onCloseContent();
        }}
        returnFocus={() => viewButton.current}
      />
      <ApplyClassificationDialog
        open={asking}
        fileName={file.name}
        otherCount={files.length - 1}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => {
          setAsking(false);
          onApply();
        }}
        returnFocus={() => applyButton.current}
      />
    </>
  );
}

/**
 * The column classification and the personal data review (dataset-classify
 * design D8; ui-design §元件樹 DatasetClassification), the same in New Task's
 * second step and in a draft's basics. It keeps only which file is shown;
 * everything filled in lives in the page's store. The files' content never
 * leaves this page: not into the address, the title, the storage or a log.
 */
export function DatasetClassification(props: DatasetClassificationProps) {
  const { files, state, check, place } = props;
  const { t } = useTranslation("taskNew");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(0);
  const { reveal = null } = props;
  if (reveal !== null && reveal.n !== revealed) {
    setRevealed(reveal.n);
    setSelectedId(reveal.fileId);
  }
  const { announcement, markRest, apply } = useBatchActions(props);
  const file = files.find((entry) => entry.id === selectedId) ?? files[0];
  const fileCheck = check.files.find((entry) => entry.id === file?.id);

  return (
    <div
      data-testid="dataset-classification"
      className="@container flex min-w-0 flex-col gap-(--space-md)"
    >
      {/* One block, so that the live region leaves no gap while it is empty. */}
      <div>
        <Alert variant="info" role="note" className="text-(length:--text-label)">
          <AlertDescription>{t("classification.intro")}</AlertDescription>
        </Alert>
        {place === "basics" ? (
          <p className="mt-(--space-sm) text-(length:--text-label) text-muted-foreground">
            {t("classification.newFilesOnly")}
          </p>
        ) : null}
        <ClassificationNotes
          sourceChanged={state.sourceChanged}
          revertedTitle={revertedTitle(state)}
          announcement={announcement}
        />
      </div>
      {file === undefined || fileCheck === undefined ? null : (
        <>
          <ClassificationFileButtons
            files={check.files}
            selectedId={file.id}
            onSelect={setSelectedId}
          />
          <FileSection
            {...props}
            key={file.id}
            file={file}
            fileCheck={fileCheck}
            onMarkRest={() => {
              markRest(file);
            }}
            onApply={() => {
              apply(file.id);
            }}
          />
        </>
      )}
    </div>
  );
}
