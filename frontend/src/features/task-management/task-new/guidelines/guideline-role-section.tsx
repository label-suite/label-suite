import { useCallback, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { CircleAlert } from "lucide-react";

import { FieldError } from "@/components/field-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { GuidelineDropZone } from "./guideline-drop-zone";
import { GuidelineFileList } from "./guideline-file-list";
import { GuidelineFileRow } from "./guideline-file-row";
import type {
  GuidelineFileKind,
  GuidelineGroup,
  GuidelineGroupKey,
} from "./task-new-guidelines-store";

/** A stored attachment listed before the files added now. */
export interface SavedAttachmentRow {
  /** Its index in the stored group. */
  index: number;
  /** Its file name. */
  fileName: string;
  /** Its kind tag. */
  kind: GuidelineFileKind;
  /** Where it opens, in a new tab. */
  href: string;
  /** Read after its name by screen readers, saying it opens in a new tab; none by default. */
  hrefNote?: string;
}
import { useGuidelineTextMessage } from "./use-guideline-text-message";

/** Props of {@link GuidelineRoleSection}. */
export interface GuidelineRoleSectionProps {
  /** Which group: its title, field name and placeholder follow. */
  group: GuidelineGroupKey;
  /** The group's text and attachments. */
  value: GuidelineGroup;
  /** `limits.guidelineTextMaxLength`. */
  maxLength: number;
  /** While a creation is being sent: the text is read-only, the upload area off. */
  locked: boolean;
  /** A reload could not bring this group's attachments back (C3). */
  attachmentsLost?: boolean;
  /** Called with the text as typed; nothing is cut. */
  onTextChange: (text: string) => void;
  /** Called with the files chosen or dropped, before they are checked. */
  onFiles: (files: File[]) => void;
  /** Called with the row to remove. */
  onRemove: (id: string) => void;
  /** Stored attachments shown before the added files; none for a new task. */
  savedAttachments?: readonly SavedAttachmentRow[];
  /** Called with a stored attachment's index to drop it. */
  onRemoveSaved?: (index: number) => void;
  /** The over-the-limit sentence; task creation's 「再建立任務」 sentence by default. */
  formatTooLong?: (count: number, max: number) => string;
  /** The text field's id; a generated one by default. */
  fieldId?: string;
  /** Lines under the upload area, one per file kept out; none by default. */
  uploadNotes?: readonly string[];
}

/** Props of {@link SavedAttachmentList}. */
interface SavedAttachmentListProps {
  /** The stored attachments still kept. */
  rows: readonly SavedAttachmentRow[];
  /** While a save is out: the rows cannot be removed. */
  locked: boolean;
  /** Called with a row's index to drop it. */
  onRemove: (index: number) => void;
}

/** The stored attachments, each a link that opens in a new tab and can be removed. */
function SavedAttachmentList({ rows, locked, onRemove }: SavedAttachmentListProps) {
  if (rows.length === 0) return null;
  return (
    <ul className="flex flex-col gap-(--space-xs)">
      {rows.map((saved) => (
        <GuidelineFileRow
          key={saved.index}
          entry={{
            id: `saved-${String(saved.index)}`,
            file: { name: saved.fileName },
            kind: saved.kind,
          }}
          href={saved.href}
          hrefNote={saved.hrefNote}
          disabled={locked}
          onRemove={() => {
            onRemove(saved.index);
          }}
        />
      ))}
    </ul>
  );
}

/** Props of {@link UploadNotes}. */
interface UploadNotesProps {
  /** One line per file kept out. */
  notes: readonly string[];
}

/** The lines under the upload area naming each file kept out. */
function UploadNotes({ notes }: UploadNotesProps) {
  return (
    <>
      {notes.map((note) => (
        <p key={note} className="text-(length:--text-label) text-error">
          {note}
        </p>
      ))}
    </>
  );
}

/** Props of {@link GuidelineTextField}. */
interface GuidelineTextFieldProps {
  /** Which group: its field name and placeholder follow. */
  group: GuidelineGroupKey;
  /** The field's id; a generated one when absent. */
  fieldId: string | undefined;
  /** The text as typed. */
  text: string;
  /** The over-the-limit sentence, or null. */
  message: string | null;
  /** While a send is out: read-only. */
  locked: boolean;
  /** Called with the text as typed. */
  onTextChange: (text: string) => void;
}

/** The six-row guideline field with its over-the-limit sentence right below (Q12, M4). */
function GuidelineTextField({
  group,
  fieldId: givenFieldId,
  text,
  message,
  locked,
  onTextChange,
}: GuidelineTextFieldProps) {
  const { t } = useTranslation("taskNew");
  const generatedFieldId = useId();
  const fieldId = givenFieldId ?? generatedFieldId;
  const errorId = useId();
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <Label htmlFor={fieldId} className="text-(length:--text-label) text-foreground">
        {t(`guidelines.${group}.text`)}
      </Label>
      <Textarea
        id={fieldId}
        rows={6}
        value={text}
        readOnly={locked}
        placeholder={t(`guidelines.${group}.placeholder`)}
        aria-invalid={message === null ? undefined : true}
        aria-describedby={message === null ? undefined : errorId}
        onChange={(event) => {
          onTextChange(event.target.value);
        }}
      />
      <FieldError id={errorId} testId="guideline-text-error" show={message !== null}>
        {message ?? ""}
      </FieldError>
    </div>
  );
}

/**
 * One guideline group (ui-design §第四步「標記說明」 第 3 條; the prototype's
 * `.guideline-role-section`): the group title, the six-row guideline field
 * with its over-the-limit sentence right below (Q12, M4), 「上傳檔案」, the
 * upload area and the attachment list. A region named by its title. After
 * a reload that could not bring its attachments back, a note says to upload
 * them again until one is added (ui-design AttachmentRestoreNotice, C3).
 */
export function GuidelineRoleSection({
  group,
  value,
  maxLength,
  locked,
  attachmentsLost = false,
  onTextChange,
  onFiles,
  onRemove,
  savedAttachments = [],
  onRemoveSaved,
  formatTooLong,
  fieldId: givenFieldId,
  uploadNotes = [],
}: GuidelineRoleSectionProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();
  const uploadLabelId = useId();
  const zone = useRef<HTMLButtonElement>(null);
  const message = useGuidelineTextMessage(formatTooLong)(value.text, maxLength);
  const focusUpload = useCallback(() => {
    zone.current?.focus();
  }, []);
  const title = t(`guidelines.${group}.title`);

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-(--space-md) rounded-lg border border-border bg-surface-subtle p-(--space-md)"
    >
      <h3 id={titleId} className="text-(length:--text-body) font-bold text-foreground">
        {title}
      </h3>
      <GuidelineTextField
        group={group}
        fieldId={givenFieldId}
        text={value.text}
        message={message}
        locked={locked}
        onTextChange={onTextChange}
      />
      <div className="flex flex-col gap-(--space-xs)">
        <span id={uploadLabelId} className="text-(length:--text-label) font-medium text-foreground">
          {t("guidelines.upload")}
        </span>
        <GuidelineDropZone
          groupTitle={title}
          onFiles={onFiles}
          disabled={locked}
          buttonRef={zone}
        />
        <UploadNotes notes={uploadNotes} />
        {attachmentsLost && value.files.length === 0 ? (
          <Alert variant="info" role="note" data-testid="attachment-restore-notice">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{t("restore.attachments")}</AlertDescription>
          </Alert>
        ) : null}
        <SavedAttachmentList
          rows={savedAttachments}
          locked={locked}
          onRemove={(index) => {
            onRemoveSaved?.(index);
            focusUpload();
          }}
        />
        <GuidelineFileList
          files={value.files}
          onRemove={onRemove}
          focusUpload={focusUpload}
          disabled={locked}
        />
      </div>
    </section>
  );
}
