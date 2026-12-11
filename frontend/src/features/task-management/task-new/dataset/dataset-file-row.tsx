import { Eye, File as FileIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

/**
 * True once a file has been reading for longer than the delay. The timer shows
 * the bar when no update comes; each progress update also checks the time,
 * because a page busy with the Worker's messages may run the timer late.
 */
function useProgressShown(reading: boolean, progress: number): boolean {
  const [shown, setShown] = useState(false);
  const since = useRef<number | null>(null);
  useEffect(() => {
    if (!reading) {
      since.current = null;
      return;
    }
    since.current = performance.now();
    const timer = window.setTimeout(() => {
      setShown(true);
    }, PROGRESS_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [reading]);
  useEffect(() => {
    const start = since.current;
    if (reading && start !== null && performance.now() - start >= PROGRESS_DELAY_MS) {
      setShown(true);
    }
  }, [reading, progress]);
  return reading && shown;
}

/**
 * One accepted file (ui-design §上傳資料集, §Web Worker 的讀取狀態): the file
 * icon, name and size, then the preview and remove buttons. While it is read
 * the row is neutral and, after 300 ms, shows a bar with 「讀取中 {p}%」, then
 * 「分析中…」; preview waits for the first record, remove is the cancel. A read
 * row turns the success colours. The file's name is itself a button that
 * opens the preview (spec S14 「點檔案列本身也開預覽」), so the keyboard
 * reaches the same action as the mouse (frontend-agent-rules F9).
 */
export function DatasetFileRow({ file, onPreview, onRemove }: DatasetFileRowProps) {
  const { t } = useTranslation("taskNew");
  const ready = file.status === "ready";
  const showProgress = useProgressShown(!ready, file.progress);

  return (
    <div
      data-testid="dataset-file-row"
      data-status={file.status}
      className={cn(
        "flex items-center gap-(--space-sm) rounded-md border px-(--space-md) py-(--space-sm)",
        ready
          ? "border-success-border bg-success-bg hover:border-ring hover:bg-accent"
          : "border-border bg-surface-subtle",
      )}
    >
      <button
        type="button"
        disabled={!ready}
        onClick={(event) => {
          onPreview(event.currentTarget);
        }}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-(--space-sm) rounded-(--radius-sm) text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:cursor-default"
      >
        <FileIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col gap-(--space-xs)">
          <span className="flex min-w-0 items-baseline gap-(--space-sm)">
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
          </span>
          {showProgress ? (
            <span className="flex items-center gap-(--space-sm)">
              <Progress value={file.progress} aria-label={file.name} className="max-w-60" />
              <span className="text-(length:--text-label) text-muted-foreground">
                {file.status === "analyzing"
                  ? t("dataset.analyzing")
                  : t("dataset.reading", { p: file.progress })}
              </span>
            </span>
          ) : null}
        </span>
      </button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t("dataset.preview")}
        title={t("dataset.preview")}
        disabled={!ready}
        onClick={(event) => {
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
        onClick={() => {
          onRemove();
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
