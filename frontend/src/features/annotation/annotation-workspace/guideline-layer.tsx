import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";

import { keepGuidelineFiles } from "./annotation-workspace-cache";
import { IsReadingFirst, OpenGuidelineFile, kindOf } from "./guideline-files-context";
import { GuidelineGateDialog } from "./guideline-gate-dialog";
import {
  GuidelinePreviewDialog,
  type GuidelinePreviewDialogProps,
} from "./guideline-preview-dialog";
import type { OpenGuidelines } from "./workspace-model";
import type { NotifyWorkspace } from "./workspace-notice";

/** Props of {@link GuidelineLayer}. */
export interface GuidelineLayerProps {
  /** What the workspace is open with; null while the frame is read. */
  guidelines: OpenGuidelines | null;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** He may start now: the window he had to read first has gone. */
  onStarted: () => void;
  /** The page, whose rows open the files. */
  children: ReactNode;
}

/** The file that is open. */
type Preview = Pick<GuidelinePreviewDialogProps, "opened" | "kind" | "row" | "list">;

/**
 * Opens the files of the instructions over the workspace
 * (annotation-workspace-instructions ui-design §預覽視窗, §檔案打不開), and has him
 * read them first where the task asks for it (§進場先讀說明). A file that
 * cannot be opened is one sentence, whatever the reason; the question is never
 * touched.
 */
export function GuidelineLayer(props: GuidelineLayerProps) {
  const { guidelines, notify, onStarted, children } = props;
  const { t } = useTranslation("annotationWorkspace");
  const client = useQueryClient();
  const [preview, setPreview] = useState<Preview | null>(null);
  const guidelineId = guidelines?.guidelineId ?? null;
  const isReadingFirst = guidelines?.isConfirmationRequired ?? false;
  // The instructions come first, and what was open before does not come back after them.
  if (isReadingFirst && preview !== null) setPreview(null);
  /** Whether he still has to read, once the window has gone: it also goes with the page. */
  const isStillAsked = useRef(isReadingFirst);
  isStillAsked.current = isReadingFirst;
  const scope = guidelines?.scope;

  // What was read of another version goes, once nothing shows it.
  useEffect(() => {
    if (scope !== undefined && guidelineId !== null) keepGuidelineFiles(client, scope, guidelineId);
  }, [client, scope, guidelineId, preview]);

  const tell = useCallback(
    (file: GuidelineFileData, traceId: string | null) => {
      const message = t("guide.cannotOpen", { name: file.fileName });
      notify({ variant: "error", message, traceId });
    },
    [t, notify],
  );
  const open = useCallback(
    (file: GuidelineFileData, row: HTMLElement) => {
      const kind = kindOf(file);
      if (kind === "other") tell(file, null);
      else if (guidelineId !== null) {
        setPreview({ opened: { file, guidelineId }, kind, row, list: row.closest("ul") });
      }
    },
    [guidelineId, tell],
  );
  const close = () => {
    setPreview(null);
  };

  return (
    <OpenGuidelineFile value={open}>
      <IsReadingFirst value={isReadingFirst}>{children}</IsReadingFirst>
      {guidelines !== null && isReadingFirst ? (
        <GuidelineGateDialog
          guidelines={guidelines}
          onGone={() => {
            if (!isStillAsked.current) onStarted();
          }}
        />
      ) : null}
      {guidelines === null || preview === null ? null : (
        <GuidelinePreviewDialog
          // Another file is another window: whether it still holds is asked anew.
          key={`${preview.opened.guidelineId}/${String(preview.opened.file.index)}`}
          {...preview}
          guidelines={guidelines}
          onClose={close}
          onOutdated={() => {
            close();
            notify({ variant: "info", message: t("gate.renewed") });
          }}
          onFailed={(traceId) => {
            close();
            tell(preview.opened.file, traceId);
          }}
        />
      )}
    </OpenGuidelineFile>
  );
}
