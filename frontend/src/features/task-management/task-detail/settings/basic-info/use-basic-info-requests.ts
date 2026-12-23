/**
 * The basics' requests that carry files, and reading the stored state again
 * when a save's result was lost (dataset-classify api-contract §updateTaskDataset;
 * ui-design §儲存與建立 第 7 條). Reading again goes around the query cache: a
 * failure must leave the editor on the screen, and the files' names must not
 * stay behind. Nothing here sends anything twice by itself. An answer that
 * arrives after the session it was asked in is over counts as not read.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { classifyRejection, isApiError } from "@/api/api-error";
import {
  getGetTaskSettingsDetailQueryKey,
  getTask,
  getTaskDataset,
  getTaskSettingsDetail,
  useCreateTaskDatasetImpact,
  useUpdateTaskDataset,
} from "@/api/generated/label-suite";
import type {
  TaskBasicInfoDraft,
  TaskBasicInfoImpactData,
  TaskDatasetImpactDraft,
  TaskDatasetUpdateFields,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { sessionSignal } from "@/lib/session-signal";

import {
  DATASET_READ_TIMEOUT_MS,
  settleSettings,
  useSettingsWriter,
  type SaveResult,
} from "../use-task-settings";
import { sameBasics, sourcesMatch, type Reread, type SentSources } from "./save-outcome";

/**
 * The timeout of a save with files, 15 minutes as for creating a task
 * (dataset-classify api-contract §前端要配合的 第 2 件).
 */
export const UPDATE_DATASET_TIMEOUT_MS = 900_000;

/** What a save sent, kept to tell later whether it took effect. */
export interface SentSave {
  /** The revision sent. */
  revision: string;
  /** The settings sent. */
  fields: Omit<TaskBasicInfoDraft, "revision">;
  /** The files sent; null for a save that left them alone. */
  sources: SentSources | null;
}

/** What reading again found, with the settings when they could be read. */
export interface RereadAnswer {
  /** What it means for the save. */
  reread: Reread;
  /** The settings stored now. */
  detail: TaskSettingsDetailData | null;
}

/** Whether the dataset can still be viewed and changed, once a request said 403. */
export type DatasetAccess = "accessLoss" | "unreadable" | { canView: boolean };

/** The requests. */
export interface BasicInfoRequests {
  /** Checks what a save with files would reset, and everything else the platform can tell now. */
  checkDatasetImpact: (
    body: TaskDatasetImpactDraft,
  ) => Promise<SaveResult<TaskBasicInfoImpactData["resets"]>>;
  /** Sends the files and the basics together. */
  saveDataset: (
    revision: string,
    fields: TaskDatasetUpdateFields,
    files: { datasetFiles: File[]; reviewEvidence: File[] },
  ) => Promise<SaveResult<TaskSettingsDetailData>>;
  /** Reads the stored state again and compares it with what was sent. */
  reread: (sent: SentSave) => Promise<RereadAnswer>;
  /** After a 403, what the caller may still do. */
  readAccess: () => Promise<DatasetAccess>;
}

const NOT_READ: RereadAnswer = { reread: { kind: "unreadable" }, detail: null };

/** Whether the session of now has ended by the time it is asked. */
function sessionOver(client: QueryClient): () => boolean {
  const session = sessionSignal(client);
  return () => session.aborted;
}

function isTaskGone(error: unknown): boolean {
  return classifyRejection(error) !== "other";
}

/** The requests for `taskId`. */
export function useBasicInfoRequests(taskId: string): BasicInfoRequests {
  const queryClient = useQueryClient();
  const pathId = encodeURIComponent(taskId);
  const write = useSettingsWriter(taskId);
  // Neither is kept once it is answered: they hold the files, or what is known of them.
  const impact = useCreateTaskDatasetImpact({ mutation: { gcTime: 0 } });
  const update = useUpdateTaskDataset({
    mutation: { gcTime: 0 },
    request: { timeoutMs: UPDATE_DATASET_TIMEOUT_MS },
  });

  const readAccess = async (): Promise<DatasetAccess> => {
    const over = sessionOver(queryClient);
    try {
      const { viewer } = (await getTask(pathId)).data;
      if (over()) return "unreadable";
      if (!viewer.canEditSettings) return "accessLoss";
      return { canView: viewer.canViewDataset };
    } catch (error) {
      return !over() && isTaskGone(error) ? "accessLoss" : "unreadable";
    }
  };

  /** Whether the bound files are the ones sent, or why that cannot be told. */
  const compareSources = async (
    sources: SentSources,
    revisionChanged: boolean,
  ): Promise<Reread> => {
    try {
      const { dataset } = (await getTaskDataset(pathId, { timeoutMs: DATASET_READ_TIMEOUT_MS }))
        .data;
      return { kind: "read", revisionChanged, matches: sourcesMatch(sources, dataset) };
    } catch (error) {
      if (isApiError(error) && error.code === "TASK_NOT_DRAFT") return { kind: "notDraft" };
      if (classifyRejection(error) === "notFound") return { kind: "accessLoss" };
      if (classifyRejection(error) !== "denied") return { kind: "unreadable" };
      const access = await readAccess();
      return typeof access === "string"
        ? { kind: access }
        : { kind: "datasetDenied", canView: access.canView };
    }
  };

  return {
    checkDatasetImpact: (body) =>
      settleSettings(
        queryClient,
        () => impact.mutateAsync({ taskId: pathId, data: body }).finally(impact.reset),
        (answer) => answer.data.resets,
      ),
    saveDataset: (revision, fields, files) =>
      write((id) =>
        update
          .mutateAsync({
            taskId: id,
            data: { payload: JSON.stringify(fields), ...files },
            headers: { "X-Expected-Revision": revision },
          })
          .finally(update.reset),
      ),
    reread: async ({ revision, fields, sources }) => {
      const over = sessionOver(queryClient);
      let detail: TaskSettingsDetailData;
      try {
        const answer = await getTaskSettingsDetail(pathId);
        if (over()) return NOT_READ;
        queryClient.setQueryData(getGetTaskSettingsDetailQueryKey(pathId), answer);
        detail = answer.data;
      } catch (error) {
        const kind = !over() && isTaskGone(error) ? "accessLoss" : "unreadable";
        return { reread: { kind }, detail: null };
      }
      const revisionChanged = detail.revision !== revision;
      const reread: Reread =
        sources === null
          ? { kind: "read", revisionChanged, matches: sameBasics(fields, detail) }
          : await compareSources(sources, revisionChanged);
      return over() ? NOT_READ : { reread, detail };
    },
    readAccess,
  };
}
