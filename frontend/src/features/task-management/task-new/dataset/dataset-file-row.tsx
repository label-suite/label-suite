import { Eye, File as FileIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

import type { DraftFile } from "../draft-transitions";
import { FILE_LINE, FULL_NAME_WHEN_STACKED, formatBytes } from "./file-line";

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
  /**
   * Where the file comes from, for a list that also has imported files
   * (dataset-classify ui-design N10): it sits with the size before the
   * buttons, and the whole name shows in a narrow list. None in New Task.
   */
  origin?: string;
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

/** Progress is announced once per this many percent. */
const ANNOUNCE_STEP = 25;
/** The step past every percent one, for 「分析中…」. */
const ANALYZING_STEP = 100 / ANNOUNCE_STEP + 1;

/**
 * The text a live region announces: set when shown and whenever `step`
 * changes, so the frequent progress updates in between stay silent.
 */
function useAnnouncement(shown: boolean, step: number, text: string): string {
  const [said, setSaid] = useState<{ step: number; text: string } | null>(null);
  if (!shown) {
    if (said !== null) setSaid(null);
    return "";
  }
  if (said?.step !== step) {
    setSaid({ step, text });
    return text;
  }
  return said.text;
}

/** Props of {@link ReadingProgress}. */
interface ReadingProgressProps {
  /** The file's row. */
  file: DraftFile;
  /** The 300 ms have passed while it is read. */
  shown: boolean;
}

/** The bar with 「讀取中 {p}%」 or 「分析中…」, and the live region that announces it. */
function ReadingProgress({ file, shown }: ReadingProgressProps) {
  const { t } = useTranslation("taskNew");
  const status =
    file.status === "analyzing"
      ? t("dataset.analyzing")
      : t("dataset.reading", { p: file.progress });
  const announcement = useAnnouncement(
    shown,
    file.status === "analyzing" ? ANALYZING_STEP : Math.floor(file.progress / ANNOUNCE_STEP),
    `${file.name} ${status}`,
  );
  return (
    <>
      {shown ? (
        <div className="flex items-center gap-(--space-sm)">
          <Progress value={file.progress} aria-label={file.name} className="max-w-60" />
          <span className="text-(length:--text-label) text-muted-foreground">{status}</span>
        </div>
      ) : null}
      <span data-testid="dataset-progress-announcement" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </>
  );
}

/**
 * One accepted file (ui-design §上傳資料集, §Web Worker 的讀取狀態): the file
 * icon, name and size, then the preview and remove buttons. While it is read
 * the row is neutral and, after 300 ms, shows a bar with 「讀取中 {p}%」, then
 * 「分析中…」; preview waits for the first record, remove is the cancel. A read
 * row turns the success colours. Only the file's name is a button, opening
 * the preview (spec S14 「點檔案列本身也開預覽」) from the keyboard as from the
 * mouse; size, bar and status sit beside it (frontend-agent-rules F9). A
 * polite live region names the file and its status when the bar appears,
 * then again only when the progress enters another quarter or analysis
 * starts, so a screen reader is not flooded.
 */
export function DatasetFileRow({ file, onPreview, onRemove, origin }: DatasetFileRowProps) {
  const { t } = useTranslation("taskNew");
  const ready = file.status === "ready";
  const showProgress = useProgressShown(!ready, file.progress);
  const removeLabel =
    origin === undefined ? t("dataset.remove") : t("guidelines.remove", { name: file.name });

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
      <FileIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-(--space-xs)">
        <div
          className={cn(
            "flex min-w-0 items-baseline gap-(--space-sm)",
            origin !== undefined && FILE_LINE,
          )}
        >
          <button
            type="button"
            disabled={!ready}
            title={file.name}
            onClick={(event) => {
              onPreview(event.currentTarget);
            }}
            className={cn(
              "min-w-0 cursor-pointer rounded-(--radius-sm) text-left text-(length:--text-caption) font-medium outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:cursor-default",
              ready ? "text-success" : "text-foreground",
              origin === undefined ? "truncate" : FULL_NAME_WHEN_STACKED,
            )}
          >
            {file.name}
          </button>
          <span className="shrink-0 text-(length:--text-label) text-muted-foreground">
            {formatBytes(file.size)}
            {origin === undefined ? null : <span className="ml-(--space-sm)">{origin}</span>}
          </span>
        </div>
        <ReadingProgress file={file} shown={showProgress} />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-muted-foreground"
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
        variant="ghost-error"
        size="sm"
        data-remove-file
        aria-label={removeLabel}
        title={removeLabel}
        onClick={() => {
          onRemove();
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
