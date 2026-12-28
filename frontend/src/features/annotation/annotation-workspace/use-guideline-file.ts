/**
 * Reads one file of the instructions (annotation-workspace-instructions
 * api-contract §畫面怎麼處理每一種回應; design D2, D4). A version never changes,
 * so a picture or Markdown is read once; a PDF is only asked about, for the
 * browser loads it itself.
 *
 * A file that is not found says nothing of why, and neither does the page: the
 * frame is read again, which shows whether the task is still his and which
 * files there are now, and the file is one that cannot be opened.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { traceIdOf } from "@/api/api-error";
import { readApiConfig } from "@/api/config";
import {
  getAnnotationGuidelineFile,
  getGetAnnotationGuidelineFileQueryKey,
} from "@/api/generated/label-suite";
import { buildRequestUrl } from "@/api/mutator";

import { guardedRead } from "../guarded-read";
import { failureOf } from "../read-failure";
import { guidelineFileKey } from "./annotation-workspace-cache";
import { kindOf, type GuidelineFile } from "./guideline-files-context";
import type { GuidelineSource, OpenGuidelines } from "./workspace-model";

/** Where an annotator reads his files. */
const ANNOTATOR_SOURCE: GuidelineSource = {
  placeOf: ({ index }) => index,
  pathOf: (taskId, { index }) =>
    getGetAnnotationGuidelineFileQueryKey(taskId, "annotator", String(index))[0],
  read: ({ taskId, runType }, { index }, guidelineId, options, signal) =>
    getAnnotationGuidelineFile(
      taskId,
      "annotator",
      String(index),
      { runType, guidelineId },
      options,
      signal,
    ),
};

/** A file has up to 20 MB; the usual 15 seconds are too short for that. */
const TIMEOUT_MS = 120_000;
/** What a file that is read into the page may be. */
const READ_TYPES = ["image/png", "image/jpeg", "image/webp", "text/markdown"];

/** A file and the version it was opened from, which stays when the page gets another one. */
export interface OpenedGuidelineFile {
  file: GuidelineFile;
  guidelineId: string;
}

/** What was read of a file. */
export type GuidelineContent =
  | { kind: "image"; blob: Blob }
  | {
      kind: "markdown";
      text: string;
      /** The size of the file in bytes. */
      size: number;
    }
  | {
      kind: "pdf";
      /** Where the browser may load it from. */
      url: string;
    };

/** One file: being read, read, or not to be opened. */
export type GuidelineFileState =
  | { kind: "loading" }
  | GuidelineContent
  | {
      kind: "failed";
      /** It is not there; anything else may come back by itself. */
      isGone: boolean;
      /** Reads it again. */
      retry: () => void;
      /** The trace ID of the read that failed; null when no answer came. */
      traceId: string | null;
    };

/**
 * Follows one file. A caller shows another one by mounting anew.
 *
 * @param guidelines What the workspace is open with.
 * @param opened The file; one of a kind that cannot be shown is not asked for here.
 */
export function useGuidelineFile(
  guidelines: Pick<OpenGuidelines, "scope" | "recheck" | "deny" | "source">,
  { file, guidelineId }: OpenedGuidelineFile,
): GuidelineFileState {
  const client = useQueryClient();
  const { scope, source = ANNOTATOR_SOURCE } = guidelines;
  const kind = kindOf(file);
  const isPdf = kind === "pdf";
  const params = { runType: scope.runType, guidelineId };

  const { data, error, isFetching, refetch } = useQuery<GuidelineContent>({
    queryKey: guidelineFileKey(scope, guidelineId, source.placeOf(file)),
    queryFn: async ({ signal }) => {
      const blob = await guardedRead(client, signal, (guarded) =>
        source.read(
          scope,
          file,
          guidelineId,
          isPdf ? { headersOnly: true } : { fileTypes: READ_TYPES, timeoutMs: TIMEOUT_MS },
          guarded,
        ),
      );
      if (isPdf) {
        const path = source.pathOf(scope.taskId, file);
        return { kind: "pdf", url: buildRequestUrl(readApiConfig().baseUrl, path, params) };
      }
      return kind === "image"
        ? { kind, blob }
        : { kind: "markdown", text: await blob.text(), size: blob.size };
    },
    staleTime: isPdf ? 0 : Number.POSITIVE_INFINITY,
    gcTime: isPdf ? 0 : Number.POSITIVE_INFINITY,
  });

  const latest = useRef(guidelines);
  latest.current = guidelines;
  /** The refusal after which the frame was read again, and the task is still his. */
  const [checked, setChecked] = useState<unknown>(null);
  const failure = error === null || isFetching ? null : failureOf(error);
  useEffect(() => {
    if (failure === "denied") latest.current.deny();
    if (failure !== "notFound") return;
    let isCurrent = true;
    void latest.current.recheck().then(({ isSeen }) => {
      if (isCurrent && isSeen) setChecked(error);
    });
    return () => {
      isCurrent = false;
    };
  }, [failure, error]);

  if (failure === "failed" || (failure === "notFound" && checked === error)) {
    return {
      kind: "failed",
      isGone: failure === "notFound",
      retry: () => void refetch(),
      traceId: traceIdOf(error),
    };
  }
  return isFetching || data === undefined ? { kind: "loading" } : data;
}

/**
 * Follows a file that he opens. What he read before is kept, but whether it
 * still holds only the frame knows: it is read again first, and nothing old is
 * shown meanwhile. The file itself is not loaded again for that. One that was
 * not read before asks for itself, and its answer says the same.
 *
 * @param guidelines What the workspace is open with.
 * @param opened The file, and the version it was opened from.
 */
export function useOpenedGuidelineFile(
  guidelines: OpenGuidelines,
  opened: OpenedGuidelineFile,
): GuidelineFileState {
  const client = useQueryClient();
  const { guidelineId, file } = opened;
  const [standing, setStanding] = useState<"asked" | "holds" | "replaced">(() => {
    const { scope, source = ANNOTATOR_SOURCE } = guidelines;
    const kept = client.getQueryData(guidelineFileKey(scope, guidelineId, source.placeOf(file)));
    return kept === undefined ? "holds" : "asked";
  });
  const isAsked = standing === "asked";
  const latest = useRef(guidelines);
  latest.current = guidelines;
  useEffect(() => {
    if (!isAsked) return;
    let isCurrent = true;
    void latest.current.recheck().then((now) => {
      // Without the task the page goes, and this with it.
      if (!isCurrent || !now.isSeen) return;
      setStanding(now.isRead && now.guidelineId === guidelineId ? "holds" : "replaced");
    });
    return () => {
      isCurrent = false;
    };
  }, [isAsked, guidelineId]);

  const state = useGuidelineFile(guidelines, opened);
  if (isAsked) return { kind: "loading" };
  if (standing === "holds") return state;
  return { kind: "failed", isGone: true, retry: () => undefined, traceId: null };
}
