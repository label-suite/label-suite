import { Eye, File as FileIcon, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

import type { DraftFile } from "../draft-transitions";

/** A file read within this time shows no progress at all (ui-design §Web Worker 的讀取狀態). */
const PROGRESS_DELAY_MS = 300;

/** Props of {@link DatasetFileRow}. */
export interface DatasetFileRowProps {
  /** The file's row in the draft. */
  file: DraftFile;
  /** Opens the single-file preview; `trigger` gets focus back when it closes. */
  onPreview: (trigger: HTMLElement) => void;
  /** Removes the file, cancelling it while it is read. */
  onRemove: () => void;
}

/** `1.5 KB`, `12.0 MB`, as the prototype formats sizes. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** True once a file has been reading for longer than the delay. */
function useProgressShown(reading: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!reading) return;
    const timer = window.setTimeout(() => {
      setShown(true);
    }, PROGRESS_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [reading]);
  return reading && shown;
}

/**
 * One accepted file (ui-design §上傳資料集, §Web Worker 的讀取狀態): the file
 * icon, name and size, then the preview and remove buttons. While it is read
 * the row is neutral and, after 300 ms, shows a bar with 「讀取中 {p}%」, then
 * 「分析中…」; preview waits for the first record, remove is the cancel. A read
 * row turns the success colours, and a click on it opens the preview too.
 */
export function DatasetFileRow({ file, onPreview, onRemove }: DatasetFileRowProps) {
  const { t } = useTranslation("taskNew");
  const ready = file.status === "ready";
  const showProgress = useProgressShown(!ready);

  return (
    <div
      data-testid="dataset-file-row"
      data-status={file.status}
      onClick={(event) => {
        if (ready) onPreview(event.currentTarget);
      }}
      className={cn(
        "flex items-center gap-(--space-sm) rounded-md border px-(--space-md) py-(--space-sm)",
        ready
          ? "cursor-pointer border-success-border bg-success-bg hover:border-ring hover:bg-accent"
          : "border-border bg-surface-subtle",
      )}
    >
      <FileIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-(--space-xs)">
        <div className="flex min-w-0 items-baseline gap-(--space-sm)">
          <span
            title={file.name}
            className={cn(
              "truncate text-(length:--text-caption) font-medium",
              ready ? "text-success" : "text-foreground",
            )}
          >
            {file.name}
          </span>
          <span className="shrink-0 text-(length:--text-label) text-muted-foreground">
            {formatBytes(file.size)}
          </span>
        </div>
        {showProgress ? (
          <div className="flex items-center gap-(--space-sm)">
            <Progress value={file.progress} aria-label={file.name} className="max-w-60" />
            <span className="text-(length:--text-label) text-muted-foreground">
              {file.status === "analyzing"
                ? t("dataset.analyzing")
                : t("dataset.reading", { p: file.progress })}
            </span>
          </div>
        ) : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t("dataset.preview")}
        title={t("dataset.preview")}
        disabled={!ready}
        onClick={(event) => {
          event.stopPropagation();
          onPreview(event.currentTarget);
        }}
      >
        <Eye aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t("dataset.remove")}
        title={t("dataset.remove")}
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
