import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  addDatasetFiles,
  closeDatasetPreview,
  loadMoreDatasetPreview,
  openDatasetPreview,
  removeDatasetFile,
  useTaskNewDraft,
} from "../task-new-draft-store";
import { DatasetDropZone } from "./dataset-drop-zone";
import { DatasetFileRow } from "./dataset-file-row";
import { DatasetPreviewDialog } from "./dataset-preview-dialog";
import { DatasetRejections } from "./dataset-rejections";

/**
 * The dataset field (ui-design §元件樹 DatasetField, §上傳資料集): the label,
 * the upload area, a row per accepted file and the lines of the files kept
 * out. Files are read one by one in Web Workers through the draft store.
 */
export function DatasetField() {
  const { t } = useTranslation("taskNew");
  const draft = useTaskNewDraft();
  const labelId = useId();
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);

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
                openDatasetPreview(file.id);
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
        open={draft.preview !== null}
        pages={draft.preview?.pages ?? []}
        loading={(draft.preview?.jobId ?? null) !== null}
        more={
          draft.preview !== null &&
          draft.preview.count !== null &&
          draft.preview.pages.length < draft.preview.count
        }
        onLoadMore={loadMoreDatasetPreview}
        returnFocus={returnFocus}
        onClose={closeDatasetPreview}
      />
    </div>
  );
}
