import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";

import { keepGuidelineFiles } from "./annotation-workspace-cache";
import { OpenGuidelineFile } from "./guideline-files-context";
import { useGuidelineFile, type OpenedGuidelineFile } from "./use-guideline-file";
import type { OpenGuidelines } from "./workspace-model";
import type { NotifyWorkspace } from "./workspace-notice";

/** Props of {@link GuidelineLayer}. */
export interface GuidelineLayerProps {
  /** What the workspace is open with; null while the frame is read. */
  guidelines: OpenGuidelines | null;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** The page, whose rows open the files. */
  children: ReactNode;
}

/** Props of {@link OpenedFile}. */
interface OpenedFileProps {
  guidelines: OpenGuidelines;
  opened: OpenedGuidelineFile;
  /** It cannot be opened; with the trace ID of the read, if an answer came. */
  onFailed: (traceId: string | null) => void;
}

/** Reads the file that was pressed. */
function OpenedFile({ guidelines, opened, onFailed }: OpenedFileProps): ReactNode {
  const state = useGuidelineFile(guidelines, opened);
  const failedWith = state.kind === "failed" ? state : null;
  const isFailed = failedWith !== null;
  const traceId = failedWith?.traceId ?? null;
  const latest = useRef(onFailed);
  latest.current = onFailed;
  useEffect(() => {
    if (isFailed) latest.current(traceId);
  }, [isFailed, traceId]);
  return null;
}

/**
 * Opens the files of the instructions over the workspace
 * (annotation-workspace-instructions ui-design §檔案打不開). A file that cannot be
 * opened is one sentence, whatever the reason; the question is never touched.
 */
export function GuidelineLayer({ guidelines, notify, children }: GuidelineLayerProps) {
  const { t } = useTranslation("annotationWorkspace");
  const client = useQueryClient();
  /** The file that is open; `press` tells two presses of the same row apart. */
  const [opened, setOpened] = useState<(OpenedGuidelineFile & { press: number }) | null>(null);
  const guidelineId = guidelines?.guidelineId ?? null;
  const scope = guidelines?.scope;

  // What was read of another version goes, once nothing shows it.
  useEffect(() => {
    if (scope !== undefined && guidelineId !== null) keepGuidelineFiles(client, scope, guidelineId);
  }, [client, scope, guidelineId, opened]);

  const open = useCallback(
    (file: GuidelineFileData) => {
      if (guidelineId === null) return;
      setOpened((last) => ({ file, guidelineId, press: (last?.press ?? 0) + 1 }));
    },
    [guidelineId],
  );

  return (
    <OpenGuidelineFile value={open}>
      {children}
      {guidelines === null || opened === null ? null : (
        <OpenedFile
          key={opened.press}
          guidelines={guidelines}
          opened={opened}
          onFailed={(traceId) => {
            const message = t("guide.cannotOpen", { name: opened.file.fileName });
            notify({ variant: "error", message, traceId });
          }}
        />
      )}
    </OpenGuidelineFile>
  );
}
