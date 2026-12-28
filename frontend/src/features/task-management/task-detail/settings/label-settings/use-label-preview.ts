/**
 * The first record for the label preview (dataset-classify api-contract
 * §getTaskLabelPreview; spec task-settings 「標記預覽用第一筆真實資料且不取輸出
 * 欄位」): its Input and Evidence columns only, since that is all the platform
 * sends. It is read while the label settings are in edit and leaves the cache
 * with the edit; without it the preview shows sample text and says why.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { classifyRejection } from "@/api/api-error";
import {
  getGetTaskLabelPreviewQueryKey,
  useGetTaskLabelPreview,
} from "@/api/generated/label-suite";
import type {
  TaskLabelPreviewRecordData,
  TaskThreadFields,
} from "@/api/generated/label-suite.schemas";

import { isPlainObject } from "../../../task-new/dataset/record-source";
import { firstRecordView } from "../../../task-new/dataset/record-views";
import type { FieldRole } from "../../../task-new/field-role";
import type { PreviewRecord } from "../../../task-new/label-config/preview-text";

/** What the preview shows: the record, a skeleton, or sample text for a reason. */
export type LabelPreviewSource =
  | { kind: "loading" }
  | { kind: "record"; record: PreviewRecord }
  | {
      kind: "sample";
      /** No dataset, no right to view it, or it could not be read. */
      reason: "none" | "denied" | "failed";
      /** Reads again. */
      retry: () => void;
    };

/** The record as New Task's preview reads one. */
export function previewRecord(
  { content, inputColumns, evidenceColumns }: TaskLabelPreviewRecordData,
  thread: TaskThreadFields | null,
): PreviewRecord {
  const parsed: unknown = JSON.parse(content);
  const columns = [...inputColumns, ...evidenceColumns];
  const roles = new Map<string, FieldRole>([
    ...inputColumns.map((column) => [column, "input"] as const),
    ...evidenceColumns.map((column) => [column, "evidence"] as const),
  ]);
  const {
    column = null,
    text = null,
    speaker = null,
    turnId = null,
    replyTo = null,
  } = thread ?? {};
  return {
    firstRecord: { columns, view: firstRecordView(isPlainObject(parsed) ? parsed : {}, columns) },
    columns,
    roles,
    dialogue: { column, declined: thread === null, mapping: { text, speaker, turnId, replyTo } },
  };
}

/** Reads the first record of `taskId` while `reading`; a caller without the right never asks. */
export function useLabelPreview(
  taskId: string,
  reading: boolean,
  canView: boolean,
  thread: TaskThreadFields | null,
): LabelPreviewSource {
  const queryClient = useQueryClient();
  const pathId = encodeURIComponent(taskId);
  const asks = reading && canView;
  const { data, error, isFetching, isPending, refetch } = useGetTaskLabelPreview(pathId, {
    query: { enabled: asks, gcTime: 0 },
  });

  useEffect(() => {
    if (!asks) return;
    return () => {
      queryClient.removeQueries({ queryKey: getGetTaskLabelPreviewQueryKey(pathId), exact: true });
    };
  }, [asks, pathId, queryClient]);

  const retry = () => void refetch();
  if (!canView) return { kind: "sample", reason: "denied", retry };
  if (isFetching || isPending) return { kind: "loading" };
  if (error !== null) {
    const denied = classifyRejection(error) === "denied";
    return { kind: "sample", reason: denied ? "denied" : "failed", retry };
  }
  const { record } = data.data;
  return record === null
    ? { kind: "sample", reason: "none", retry }
    : { kind: "record", record: previewRecord(record, thread) };
}
