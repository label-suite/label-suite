import { useState } from "react";
import { useTranslation } from "react-i18next";

import type {
  TaskCreationLimits,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import {
  admitAttachments,
  type RejectedAttachment,
} from "../../../task-new/guidelines/attachment-rules";
import { GuidelineRoleSection } from "../../../task-new/guidelines/guideline-role-section";
import type {
  GuidelineFile,
  GuidelineGroupKey,
} from "../../../task-new/guidelines/task-new-guidelines-store";
import { ToggleRow } from "../../../task-new/toggle-row";
import {
  GUIDELINE_GROUPS,
  GUIDELINE_TEXT_IDS,
  FORCE_GUIDELINE_ID,
  attachmentHref,
  attachmentKind,
  keptAttachments,
  type GuidelineGroupValues,
  type GuidelineValues,
} from "./guideline-form";

const BYTES_PER_MB = 1024 * 1024;
let nextFileId = 0;

/** Props of {@link GroupEditor}. */
interface GroupEditorProps {
  /** Which group. */
  group: GuidelineGroupKey;
  /** The group as edited. */
  value: GuidelineGroupValues;
  /** The stored settings, for the kept attachments' names. */
  detail: TaskSettingsDetailData;
  /** The task the stored attachments belong to. */
  taskId: string;
  /** The longest text allowed. */
  maxLength: number;
  /** While the save is out. */
  saving: boolean;
  /** The lines naming the files just kept out. */
  rejected: readonly string[];
  /** Called with the group's next values. */
  onChange: (value: GuidelineGroupValues) => void;
  /** Called with the files chosen or dropped. */
  onFiles: (files: File[]) => void;
}

/** One group: task creation's section with the stored attachments listed first. */
function GroupEditor({
  group,
  value,
  detail,
  taskId,
  maxLength,
  saving,
  rejected,
  onChange,
  onFiles,
}: GroupEditorProps) {
  const { t } = useTranslation("taskDetail");
  const versionNo = detail.guideline.versionNo;
  return (
    <GuidelineRoleSection
      group={group}
      value={{ text: value.text, files: value.added }}
      maxLength={maxLength}
      locked={saving}
      fieldId={GUIDELINE_TEXT_IDS[group]}
      formatTooLong={(count, max) => t("settings.guideline.tooLong", { max, count })}
      uploadNotes={rejected}
      savedAttachments={keptAttachments(detail, group, value).map((attachment) => ({
        index: attachment.index,
        fileName: attachment.fileName,
        kind: attachmentKind(attachment.fileName),
        href: attachmentHref(taskId, versionNo, group, attachment.index),
        hrefNote: t("settings.guideline.newTab"),
      }))}
      onRemoveSaved={(index) => {
        onChange({ ...value, kept: value.kept.filter((kept) => kept !== index) });
      }}
      onTextChange={(text) => {
        onChange({ ...value, text });
      }}
      onFiles={onFiles}
      onRemove={(id) => {
        onChange({ ...value, added: value.added.filter((entry) => entry.id !== id) });
      }}
    />
  );
}

/** Props of {@link GuidelineEditor}. */
export interface GuidelineEditorProps {
  /** The stored settings, for the kept attachments' names. */
  detail: TaskSettingsDetailData;
  /** The task the stored attachments belong to. */
  taskId: string;
  /** The values as edited. */
  draft: GuidelineValues;
  /** The guideline limits, the same as task creation's. */
  limits: TaskCreationLimits;
  /** While IAA waits: the switch is off with its reason (S157). */
  forceLocked: boolean;
  /** While the save is out: the fields are read-only. */
  saving: boolean;
  /** Called with the next draft. */
  onChange: (draft: GuidelineValues) => void;
}

/** New attachment rows for `files` of `group`. */
function addedRows(group: GuidelineGroupKey, files: readonly File[]): GuidelineFile[] {
  return files.map((file) => {
    nextFileId += 1;
    return { id: `${group}-added-${String(nextFileId)}`, file, kind: attachmentKind(file.name) };
  });
}

/**
 * The guideline section's editor (ui-design §元件樹 GuidelineEditor; spec
 * task-settings 「標記說明的編輯」): task creation's two groups, each listing
 * the stored attachments still kept (with an open link and a remove button)
 * and the files added now, then the force-display switch. Files that fail
 * the format, size or count check are not added; a line under the upload
 * area names each one (E2). While IAA waits the switch is off and says why.
 */
export function GuidelineEditor({
  detail,
  taskId,
  draft,
  limits,
  forceLocked,
  saving,
  onChange,
}: GuidelineEditorProps) {
  const { t } = useTranslation("taskDetail");
  const [rejected, setRejected] = useState<Record<GuidelineGroupKey, string[]>>({
    annotator: [],
    reviewer: [],
  });
  const max = {
    size: Math.round(limits.guidelineAttachmentMaxBytes / BYTES_PER_MB),
    count: limits.guidelineAttachmentsMaxCount,
    format: 0,
  };
  const lineOf = ({ name, reason }: RejectedAttachment) =>
    t(`guidelines.rejected.${reason}`, { ns: "taskNew", name, max: max[reason] });

  const addFiles = (group: GuidelineGroupKey, files: File[]) => {
    const current = draft[group];
    const { accepted, rejected: refused } = admitAttachments(
      current.added.map((entry) => entry.file),
      files,
      {
        maxBytes: limits.guidelineAttachmentMaxBytes,
        maxCount: limits.guidelineAttachmentsMaxCount - current.kept.length,
      },
    );
    setRejected((lines) => ({ ...lines, [group]: refused.map(lineOf) }));
    if (accepted.length === 0) return;
    const added = [...current.added, ...addedRows(group, accepted)];
    onChange({ ...draft, [group]: { ...current, added } });
  };

  return (
    <div className="flex flex-col gap-(--space-md)">
      {GUIDELINE_GROUPS.map((group) => (
        <GroupEditor
          key={group}
          group={group}
          value={draft[group]}
          detail={detail}
          taskId={taskId}
          maxLength={limits.guidelineTextMaxLength}
          saving={saving}
          rejected={rejected[group]}
          onChange={(value) => {
            onChange({ ...draft, [group]: value });
          }}
          onFiles={(files) => {
            addFiles(group, files);
          }}
        />
      ))}
      <ToggleRow
        id={FORCE_GUIDELINE_ID}
        title={t("guidelines.forceDisplay", { ns: "taskNew" })}
        description={t("guidelines.forceDisplayDescription", { ns: "taskNew" })}
        checked={draft.forceGuideline}
        disabled={forceLocked || saving}
        note={
          forceLocked ? (
            <span data-testid="force-guideline-locked-note">
              {t("settings.guideline.forceLocked")}
            </span>
          ) : null
        }
        onCheckedChange={(forceGuideline) => {
          onChange({ ...draft, forceGuideline });
        }}
      />
    </div>
  );
}
