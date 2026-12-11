import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { addDatasetFiles, removeDatasetFile, useTaskNewDraft } from "../task-new-draft-store";
import { DatasetDropZone } from "./dataset-drop-zone";
import { DatasetFileRow } from "./dataset-file-row";
import { DatasetPreviewDialog } from "./dataset-preview-dialog";
import { DatasetRejections } from "./dataset-rejections";
import { previewRecord } from "./record-source";

/**
 * The dataset field (ui-design §元件樹 DatasetField, §上傳資料集): the label,
 * the upload area, a row per accepted file and the lines of the files kept
 * out. Files are read one by one in Web Workers through the draft store.
 */
export function DatasetField() {
  const { t } = useTranslation("taskNew");
  const draft = useTaskNewDraft();
  const labelId = useId();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const shown = draft.files.find((file) => file.id === previewId)?.dataset ?? null;

  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-(--space-sm)">
      <span id={labelId} className="text-(length:--text-meta) font-semibold text-foreground">
        {t("dataset.label")}
        <span aria-hidden="true" className="ml-0.5 text-error">
          *
        </span>
      </span>
      <DatasetDropZone onFiles={addDatasetFiles} blocked={draft.blockedNotes.length > 0} />
      {draft.files.length > 0 ? (
        <div className="flex flex-col gap-(--space-xs)">
          {draft.files.map((file) => (
            <DatasetFileRow
              key={file.id}
              file={file}
              onPreview={(trigger) => {
                setReturnFocus(trigger);
                setPreviewId(file.id);
              }}
              onRemove={() => {
                removeDatasetFile(file.id);
              }}
            />
          ))}
        </div>
      ) : null}
      <DatasetRejections notes={draft.blockedNotes} />
      <DatasetPreviewDialog
        open={shown !== null}
        record={shown === null ? null : previewRecord(shown, draft.sourcePath)}
        returnFocus={returnFocus}
        onClose={() => {
          setPreviewId(null);
        }}
      />
    </div>
  );
}
