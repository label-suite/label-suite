import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { DatasetDropZone } from "../../../task-new/dataset/dataset-drop-zone";
import { DatasetFileRow } from "../../../task-new/dataset/dataset-file-row";
import { DatasetPreviewDialog } from "../../../task-new/dataset/dataset-preview-dialog";
import { DatasetRejections } from "../../../task-new/dataset/dataset-rejections";
import { previewContent } from "../../../task-new/draft-transitions";
import type { BasicDataset } from "./basic-dataset";
import { BASIC_FIELD_IDS } from "./basic-info-form";
import { ImportedFileRow } from "./imported-file-row";
import type { BasicDatasetActions, BasicDatasetRead } from "./use-basic-dataset";

/** Props of {@link DatasetEditField}. */
export interface DatasetEditFieldProps {
  /** The dataset as edited. */
  data: BasicDataset;
  /** The read of the imported files. */
  read: BasicDatasetRead;
  /** The records stored now; null without a dataset. */
  total: number | null;
  /** The caller may import files (`viewer.canReplaceDataset`). */
  canReplace: boolean;
  /** What the controls do. */
  actions: BasicDatasetActions;
  /** The messages below the upload area. */
  errors: readonly string[];
}

const NOTE = "text-(length:--text-meta) text-muted-foreground";

/** What the caller cannot do, and why the task cannot be saved without a dataset. */
function PermissionNote({ data }: Pick<DatasetEditFieldProps, "data">) {
  const { t } = useTranslation("taskDetail");
  return (
    <>
      <p className={NOTE}>{t("settings.basic.dataset.cannotImport")}</p>
      {data.read && data.content === null ? (
        <p className="text-(length:--text-meta) text-error">
          {t("settings.basic.dataset.cannotSave")}
        </p>
      ) : null}
    </>
  );
}

/** The files, or where they are while they are not read. */
function FileRows({
  data,
  read,
  canReplace,
  actions,
  onPreview,
}: Omit<DatasetEditFieldProps, "total" | "errors"> & {
  /** Opens a file's preview, from `trigger`. */
  onPreview: (fileId: string, trigger: HTMLElement) => void;
}) {
  const { t } = useTranslation("taskDetail");
  if (read.phase === "loading") {
    return (
      <div
        data-testid="dataset-loading"
        aria-busy="true"
        className="flex flex-col gap-(--space-xs)"
      >
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  if (read.phase === "failed") {
    return (
      <div className="flex flex-wrap items-center gap-(--space-sm)">
        <p role="alert" className="text-(length:--text-meta) text-error">
          {t("settings.basic.dataset.loadFailed")}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={read.retry}>
          {t("settings.basic.dataset.retry")}
        </Button>
      </div>
    );
  }
  const imported = data.content?.sources.filter(({ ordinal }) => data.kept.includes(ordinal)) ?? [];
  if (imported.length + data.files.length === 0) return null;
  return (
    <div className="@container flex flex-col gap-(--space-xs)">
      {imported.map((file) => (
        <ImportedFileRow
          key={file.ordinal}
          file={file}
          onRemove={
            canReplace
              ? () => {
                  actions.removeImported(file.ordinal);
                }
              : null
          }
        />
      ))}
      {data.files.map((file) => (
        <DatasetFileRow
          key={file.id}
          file={file}
          origin={t("settings.basic.dataset.newFile")}
          onPreview={(trigger) => {
            onPreview(file.id, trigger);
          }}
          onRemove={() => {
            actions.removeFile(file.id);
          }}
        />
      ))}
    </div>
  );
}

/**
 * Moves the focus on once a file is removed (ui-design §鍵盤、焦點與播報): to the
 * remove button now in its place, or to the upload area after the last row.
 */
function useFocusAfterRemove() {
  const ref = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const buttons = () => [
    ...(ref.current?.querySelectorAll<HTMLElement>("[data-remove-file]") ?? []),
  ];
  useEffect(() => {
    if (pending.current === null) return;
    const target = buttons()[pending.current];
    pending.current = null;
    (target ?? document.getElementById(BASIC_FIELD_IDS.dataset))?.focus();
  });
  return {
    ref,
    onClickCapture: (event: { target: EventTarget }) => {
      const pressed =
        event.target instanceof Element ? event.target.closest("[data-remove-file]") : null;
      const index = buttons().findIndex((button) => button === pressed);
      if (index >= 0) pending.current = index;
    },
  };
}

/** 「資料集」, required. */
function DatasetLabel({ id }: { id: string }) {
  const { t } = useTranslation("taskDetail");
  return (
    <span
      id={id}
      data-testid="dataset-label"
      className="text-(length:--text-meta) font-semibold text-foreground"
    >
      {t("settings.basic.rows.dataset")}
      <span aria-hidden="true" className="ml-0.5 text-error">
        *
      </span>
      <span className="sr-only">{t("settings.required")}</span>
    </span>
  );
}

/**
 * 「資料集」 in the basics editor (ui-design §元件樹 DatasetEditField): the upload
 * area above a row per file, the imported ones without a preview and the added
 * ones with it. While the files are being read the area is disabled; a caller
 * who cannot import sees the rows only, one who cannot view just the total.
 */
export function DatasetEditField(props: DatasetEditFieldProps) {
  const { data, read, total, canReplace, actions, errors } = props;
  const { t, i18n } = useTranslation("taskDetail");
  const labelId = useId();
  const errorId = useId();
  const focus = useFocusAfterRemove();
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  // 「看內容」 of the classification uses the same preview, in its own dialog.
  const shown = data.preview?.column == null ? data.preview : null;
  const count = total === null ? null : new Intl.NumberFormat(i18n.language).format(total);

  return (
    <div role="group" aria-labelledby={labelId} className="flex min-w-0 flex-col gap-(--space-sm)">
      <DatasetLabel id={labelId} />
      {read.phase === "denied" ? (
        <>
          <p className="text-(length:--text-caption) text-foreground">
            {count === null ? t("settings.empty") : t("settings.basic.datasetTotal", { n: count })}
          </p>
          <p className={NOTE}>{t("settings.basic.dataset.cannotView")}</p>
        </>
      ) : (
        <div ref={focus.ref} onClickCapture={focus.onClickCapture} className="contents">
          {data.read && data.content === null ? (
            <Alert variant="info" role="note" className="text-(length:--text-label)">
              <AlertDescription>{t("settings.basic.dataset.none")}</AlertDescription>
            </Alert>
          ) : null}
          {canReplace ? (
            <DatasetDropZone
              id={BASIC_FIELD_IDS.dataset}
              onFiles={actions.addFiles}
              blocked={errors.length > 0 || data.blockedNotes.length > 0}
              disabled={read.phase !== "ready"}
              describedBy={errors.length === 0 ? undefined : errorId}
            />
          ) : (
            <PermissionNote data={data} />
          )}
          {errors.length === 0 ? null : (
            <div id={errorId} className="flex flex-col gap-(--space-xs)">
              {errors.map((line, index) => (
                <FieldError
                  key={line}
                  id={`${errorId}-${String(index)}`}
                  testId="dataset-error"
                  show
                >
                  {line}
                </FieldError>
              ))}
            </div>
          )}
          <FileRows
            data={data}
            read={read}
            canReplace={canReplace}
            actions={actions}
            onPreview={(fileId, trigger) => {
              setReturnFocus(trigger);
              actions.openPreview(fileId);
            }}
          />
          <DatasetRejections notes={data.blockedNotes} />
        </div>
      )}
      <DatasetPreviewDialog
        open={shown !== null}
        {...previewContent(shown)}
        onLoadMore={actions.loadMorePreview}
        returnFocus={returnFocus}
        onClose={actions.closePreview}
      />
    </div>
  );
}
