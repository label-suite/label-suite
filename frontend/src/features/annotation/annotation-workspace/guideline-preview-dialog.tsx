import { Download } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useBlobImage } from "@/lib/use-blob-image";
import { cn } from "@/lib/utils";

import { MarkdownDocument } from "../markdown/markdown-document";
import { GUIDELINE_BOX } from "./dimensions";
import type { GuidelineFileKind } from "./guideline-files-context";
import {
  useOpenedGuidelineFile,
  type GuidelineFileState,
  type OpenedGuidelineFile,
} from "./use-guideline-file";
import type { OpenGuidelines } from "./workspace-model";

/** Props of {@link GuidelinePreviewDialog}. */
export interface GuidelinePreviewDialogProps {
  /** What the workspace is open with. */
  guidelines: OpenGuidelines;
  /** The file, and the version it was opened from. */
  opened: OpenedGuidelineFile;
  /** How it is shown. */
  kind: Exclude<GuidelineFileKind, "other">;
  /** The row that was pressed; it gets the focus back, or the list when it is gone. */
  row: HTMLElement;
  /** The list the row is in. */
  list: HTMLElement | null;
  /** Another version holds by now, and this file is on the screen. */
  onOutdated: () => void;
  /** He closed it. */
  onClose: () => void;
  /** It cannot be opened; with the trace ID of the read, if an answer came. */
  onFailed: (traceId: string | null) => void;
}

/**
 * Whether the browser shows a PDF in a frame. One that does not would download
 * the file by itself as soon as the frame has an address, so only a clear yes
 * counts (annotation-workspace-instructions design D4).
 */
function canShowPdf({ pdfViewerEnabled }: Partial<Pick<Navigator, "pdfViewerEnabled">>): boolean {
  return pdfViewerEnabled ?? false;
}

/**
 * Gives the focus back to the row, else to its list. Without any file both are
 * gone, and it goes to the title of the guide they stood below, which stays.
 */
function giveBack(row: HTMLElement, list: HTMLElement | null, place: HTMLElement | null): void {
  const there = [row, list].find((element) => element?.isConnected === true);
  if (there != null) {
    there.focus();
    return;
  }
  const title = place?.querySelector<HTMLElement>("h3") ?? null;
  if (title === null) return;
  title.tabIndex = -1;
  title.focus();
}

function Picture({ blob, name }: { blob: Blob; name: string }) {
  const show = useBlobImage(blob);
  return (
    <img
      ref={show}
      alt={name}
      className="mx-auto block max-h-130 max-w-full rounded-(--radius-sm) object-contain"
    />
  );
}

function Pdf({ url, name }: { url: string; name: string }) {
  const { t } = useTranslation("annotationWorkspace");
  if (canShowPdf(navigator)) {
    return <iframe src={url} title={name} className="h-[70vh] w-full border-0" />;
  }
  return (
    <div className="flex flex-col items-start gap-(--space-md) text-(length:--text-caption)">
      <p>{t("guide.noViewer")}</p>
      <Button asChild variant="outline">
        <a href={url} download>
          <Download aria-hidden="true" />
          {t("guide.download")}
        </a>
      </Button>
    </div>
  );
}

function Content({ state, name }: { state: GuidelineFileState; name: string }): ReactNode {
  switch (state.kind) {
    case "loading":
    case "failed":
      return <Skeleton className="h-40 w-full" />;
    case "image":
      return <Picture blob={state.blob} name={name} />;
    case "pdf":
      return <Pdf url={state.url} name={name} />;
    case "markdown":
      return (
        <div
          role="region"
          aria-label={name}
          tabIndex={0}
          data-testid="guideline-markdown"
          className={cn(GUIDELINE_BOX, "max-h-[70vh]")}
        >
          <MarkdownDocument text={state.text} size={state.size} topLevel={3} />
        </div>
      );
  }
}

/**
 * One file of the instructions over the workspace (spec 04-02 §說明檔案的三種預覽).
 * It opens at the press, before anything is read; closing it gives the reading
 * up. With the focus inside a PDF the keys belong to the browser's viewer, so
 * Esc closes it only from outside.
 */
export function GuidelinePreviewDialog(props: GuidelinePreviewDialogProps) {
  const { guidelines, opened, kind, row, list, onOutdated, onClose, onFailed } = props;
  const { t } = useTranslation("annotationWorkspace");
  const state = useOpenedGuidelineFile(guidelines, opened);
  const name = opened.file.fileName;
  // Kept from the opening: a list that has gone no longer knows where it was.
  const [place] = useState(() => list?.parentElement ?? null);

  const traceId = state.kind === "failed" ? state.traceId : null;
  const isFailed = state.kind === "failed";
  const latest = useRef({ onFailed, onOutdated });
  latest.current = { onFailed, onOutdated };
  // He must not work by what no longer holds. While the file is still read, or
  // was refused, the reading tells what becomes of it.
  const isOutdated =
    state.kind !== "loading" && !isFailed && guidelines.guidelineId !== opened.guidelineId;
  useLayoutEffect(() => {
    if (isOutdated) latest.current.onOutdated();
  }, [isOutdated]);
  useEffect(() => {
    if (isFailed) latest.current.onFailed(traceId);
  }, [isFailed, traceId]);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        size="lg"
        closeLabel={t(`guide.close.${kind}`)}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          giveBack(row, list, place);
        }}
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {kind === "image" ? t("guide.task") : name}
          </DialogTitle>
        </DialogHeader>
        <Content state={state} name={name} />
      </DialogContent>
    </Dialog>
  );
}
