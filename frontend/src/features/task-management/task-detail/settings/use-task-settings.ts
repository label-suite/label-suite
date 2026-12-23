/**
 * Reading and saving the settings tab (task-settings-edit design D11; ui-design
 * §資料來源, §儲存的狀態; api-contract §介面文字的來源). It wraps the generated
 * hooks only; the app-wide defaults for retries, focus and reconnect stay.
 *
 * - The settings are read when the settings tab is entered and again when the
 *   page comes back to it; a section switch remounts the page too, but does not
 *   read again (`markSectionSwitch`). The options carry the interface language
 *   in their key, keeping the last names while a new language is read.
 * - A read refused with `403 PERMISSION_DENIED` or `404 NOT_FOUND` is a lost
 *   permission for the page to handle; any other failure is this tab's own.
 * - A save writes the answer into the settings cache and invalidates the task
 *   read, so the header and the Edit entries follow. Nothing is optimistic.
 * - A save's failure is classified by its code alone (spec frontend-i18n): the
 *   result never carries the backend's message, only a 400's paths and codes.
 *   After a `401` the session is asked for again: once it is over, the guard
 *   goes to sign-in and the section says nothing. The same for any answer that
 *   arrives after the session it was sent in is over; it is not cached either.
 */
import { keepPreviousData, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { classifyRejection, isApiError, isAuthError, type ApiError } from "@/api/api-error";
import {
  getGetTaskDatasetQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getGetTaskSettingsOptionsQueryKey,
  getListTasksQueryKey,
  type updateTaskBasicInfo,
  useCreateTaskBasicInfoImpact,
  useGetTaskDataset,
  useGetTaskSettingsDetail,
  useGetTaskSettingsOptions,
  useUpdateTaskBasicInfo,
  useUpdateTaskLabelConfig,
} from "@/api/generated/label-suite";
import type {
  TaskBasicInfoDraft,
  TaskBasicInfoImpactData,
  TaskBasicInfoUpdate,
  TaskCreationOptionsData,
  TaskDatasetContentData,
  TaskLabelConfigUpdate,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import { sessionSignal } from "@/lib/session-signal";

import { recheckSession } from "../overview/read-together";
import type { SaveOutcome } from "./settings-edit-store";

/** A settings save's answer as the client hands it over. */
type SavedAnswer = Awaited<ReturnType<typeof updateTaskBasicInfo>>;

/** What the settings tab draws from its reads. */
export type SettingsReadStatus = "loading" | "failed" | "accessLoss" | "ready";

/** The two reads, folded. */
export interface TaskSettingsRead {
  /** What to draw. */
  status: SettingsReadStatus;
  /** The stored settings; null before the first answer. */
  detail: TaskSettingsDetailData | null;
  /** The settings options in the interface language; null before the first answer. */
  options: TaskCreationOptionsData | null;
}

/** How a save failed. */
export type SaveFailureKind =
  | "invalid"
  | "conflict"
  | "resetUnconfirmed"
  | "isolationUnconfirmed"
  | "tooLarge"
  | "notDraft"
  | "accessLoss"
  | "signedOut"
  | "failed";

/** One item of a `400`: its path and rule code, never its message. */
export interface SaveFieldError {
  /** The path, as `name` or `config.outputs`. */
  field: string;
  /** The rule code. */
  code: string;
}

/**
 * How a result was lost: the platform answered with an error of its own, so
 * the request is over, or nothing of the platform's came back and it may
 * still be working.
 */
export type LostAnswer = "platform" | "none";

/** A save's failure. */
export interface SaveFailure {
  /** How it failed. */
  kind: SaveFailureKind;
  /** A `400`'s items; empty otherwise. */
  errors: readonly SaveFieldError[];
  /** Set when nobody can tell yet whether the save took effect. */
  lost?: LostAnswer;
}

/** A save's result. */
export type SaveResult<T> = { ok: true; data: T } | { ok: false; failure: SaveFailure };

const CODES: Readonly<Record<string, SaveFailureKind>> = {
  TASK_SETTINGS_INVALID: "invalid",
  TASK_SETTINGS_CONFLICT: "conflict",
  TASK_SETTINGS_RESET_UNCONFIRMED: "resetUnconfirmed",
  TASK_SETTINGS_REQUEST_TOO_LARGE: "tooLarge",
  TASK_NOT_DRAFT: "notDraft",
  // The guideline left draft and IAA confirmation: the same effect as leaving the draft.
  TASK_GUIDELINE_LOCKED: "notDraft",
  TASK_ISOLATION_OFF_UNCONFIRMED: "isolationUnconfirmed",
};

/** How the answer was lost; null when the platform clearly refused. */
function lostAnswer(error: ApiError): LostAnswer | null {
  if (error.kind !== "http") return "none";
  return (error.status ?? 0) >= 500 ? "platform" : null;
}

/**
 * The failure a rejected save or read stands for, by its code alone; a `413`
 * may also come from the public entry, which sends no code.
 */
export function classifySaveError(error: unknown): SaveFailure {
  if (!isApiError(error)) return { kind: "failed", errors: [], lost: "none" };
  if (error.status === 413) return { kind: "tooLarge", errors: [] };
  const lost = lostAnswer(error);
  if (lost !== null) return { kind: "failed", errors: [], lost };
  const rejection = classifyRejection(error);
  if (rejection === "denied" || rejection === "notFound") return { kind: "accessLoss", errors: [] };
  const kind = (error.code === null ? undefined : CODES[error.code]) ?? "failed";
  const errors =
    kind === "invalid"
      ? (error.fieldErrors ?? []).map((item) => ({ field: item.field, code: item.code }))
      : [];
  return { kind, errors };
}

/** What a save's failure does to the section (ui-design §儲存的狀態). */
export type SaveFailureEffect =
  | { kind: "line"; outcome: SaveOutcome }
  | { kind: "notDraft" }
  | { kind: "accessLoss" }
  | { kind: "signedOut" }
  | { kind: "resetUnconfirmed" }
  | { kind: "isolationUnconfirmed" }
  | { kind: "invalid"; errors: SaveFailure["errors"] };

/**
 * The effect of a failed save, by its kind alone: a line at the card's foot
 * (failed, stale, too large), back to the view with an error notice (no longer
 * a draft), the page's lost-permission handling, nothing (signed out, the
 * guard's), the impact question again, or the fields' own messages.
 */
export function saveFailureEffect(failure: SaveFailure): SaveFailureEffect {
  switch (failure.kind) {
    case "conflict":
      return { kind: "line", outcome: "conflict" };
    case "tooLarge":
      return { kind: "line", outcome: "tooLarge" };
    case "failed":
      return { kind: "line", outcome: "failed" };
    case "invalid":
      return { kind: "invalid", errors: failure.errors };
    default:
      return { kind: failure.kind };
  }
}

/** The tasks whose next mount follows a section switch and must not read again. */
const switchingSection = new Set<string>();

/** Tells the next mount for `taskId` that it follows a section switch (no read again). */
export function markSectionSwitch(taskId: string): void {
  switchingSection.add(taskId);
}

/** The task's address segment, one path segment whatever the URL held. */
function pathIdOf(taskId: string): string {
  return encodeURIComponent(taskId);
}

function readStatus(errors: readonly unknown[], ready: boolean): SettingsReadStatus {
  if (errors.some((error) => classifySaveError(error).kind === "accessLoss")) return "accessLoss";
  // A failed read again shows the tab's error, never the last settings kept in the cache.
  if (errors.some((error) => error !== null)) return "failed";
  return ready ? "ready" : "loading";
}

/** Reads the settings and the settings options of `taskId`. */
export function useTaskSettings(taskId: string): TaskSettingsRead {
  const { i18n } = useTranslation("taskDetail");
  const pathId = pathIdOf(taskId);
  const language = i18n.language;
  const optionsKey = useMemo(
    () => [...getGetTaskSettingsOptionsQueryKey(pathId), { language }],
    [pathId, language],
  );
  const detail = useGetTaskSettingsDetail(pathId, {
    query: { staleTime: Infinity, refetchOnMount: false },
  });
  const options = useGetTaskSettingsOptions(pathId, {
    query: { queryKey: optionsKey, staleTime: Infinity, placeholderData: keepPreviousData },
  });

  const { refetch } = detail;
  const hasData = detail.data !== undefined;
  const decided = useRef(false);
  // Only the mount decides whether to read again; later renders never do.
  useEffect(() => {
    if (decided.current) return;
    decided.current = true;
    const afterSectionSwitch = switchingSection.delete(taskId);
    if (!afterSectionSwitch && hasData) void refetch();
  }, [taskId, hasData, refetch]);

  const detailData = detail.data?.data ?? null;
  const optionsData = options.data?.data ?? null;
  return {
    status: readStatus([detail.error, options.error], detailData !== null && optionsData !== null),
    detail: detailData,
    options: optionsData,
  };
}

/**
 * Where the read of the imported dataset is: not asked for, on its way,
 * failed, refused (`denied` for the dataset alone, `accessLoss` for the task),
 * found out of draft, or answered.
 */
export type TaskDatasetStatus =
  "idle" | "loading" | "failed" | "denied" | "notDraft" | "accessLoss" | "ready";

/** The imported dataset's public part, for the basics in edit. */
export interface TaskDatasetRead {
  /** Where the read is. */
  status: TaskDatasetStatus;
  /** The dataset once ready; null for a draft that has none. */
  dataset: TaskDatasetContentData | null;
  /** Reads again after a failure. */
  retry: () => void;
}

function datasetStatus(reading: boolean, fetching: boolean, error: unknown): TaskDatasetStatus {
  if (!reading) return "idle";
  if (fetching) return "loading";
  if (error === null) return "ready";
  if (classifyRejection(error) === "denied") return "denied";
  const { kind } = classifySaveError(error);
  return kind === "notDraft" || kind === "accessLoss" ? kind : "failed";
}

/**
 * Reads the imported files and the public part of their records while
 * `reading`, which is only while the basics are in edit (spec
 * dataset-editing-preview): the answer is the one place with the files' names,
 * so it leaves the cache as soon as reading stops, on unmount too.
 */
export function useTaskDataset(taskId: string, reading: boolean): TaskDatasetRead {
  const queryClient = useQueryClient();
  const pathId = pathIdOf(taskId);
  const read = useGetTaskDataset(pathId, {
    query: { enabled: reading, gcTime: 0 },
    request: { timeoutMs: DATASET_READ_TIMEOUT_MS },
  });

  useEffect(() => {
    if (!reading) return;
    return () => {
      queryClient.removeQueries({ queryKey: getGetTaskDatasetQueryKey(pathId), exact: true });
    };
  }, [reading, pathId, queryClient]);

  const { refetch } = read;
  const retry = useCallback(() => void refetch(), [refetch]);
  const fetching = read.isFetching || read.isPending;
  return {
    status: datasetStatus(reading, fetching, read.error),
    dataset: reading ? (read.data?.data.dataset ?? null) : null,
    retry,
  };
}

/**
 * The timeout of what reads every record of the dataset, 60 seconds instead of
 * the usual 15 (dataset-classify api-contract §前端要配合的 第 8 件): near the
 * limits the platform scans it all, for two callers at a time.
 */
export const DATASET_READ_TIMEOUT_MS = 60_000;

/** The three writes of the settings tab. */
export interface TaskSettingsSaves {
  /** Saves the basics. */
  saveBasicInfo: (body: TaskBasicInfoUpdate) => Promise<SaveResult<TaskSettingsDetailData>>;
  /** Saves the label settings. */
  saveLabelConfig: (body: TaskLabelConfigUpdate) => Promise<SaveResult<TaskSettingsDetailData>>;
  /** Checks what a basics save would reset; nothing is written. */
  checkImpact: (body: TaskBasicInfoDraft) => Promise<SaveResult<TaskBasicInfoImpactData["resets"]>>;
}

const SIGNED_OUT = { ok: false, failure: { kind: "signedOut", errors: [] } } as const;

/** Runs a request and gives its answer or its failure, both only for the session it was sent in. */
export async function settleSettings<T, R>(
  client: QueryClient,
  run: () => Promise<R>,
  pick: (answer: R) => T,
): Promise<SaveResult<T>> {
  const session = sessionSignal(client);
  try {
    const answer = await run();
    return session.aborted ? SIGNED_OUT : { ok: true, data: pick(answer) };
  } catch (error) {
    if (isAuthError(error) && !(await recheckSession(client))) return SIGNED_OUT;
    if (session.aborted) return SIGNED_OUT;
    return { ok: false, failure: classifySaveError(error) };
  }
}

/** Sends one section save for the task's path id and settles it as {@link SaveResult}. */
export type SettingsWriter = (
  send: (pathId: string) => Promise<SavedAnswer>,
) => Promise<SaveResult<TaskSettingsDetailData>>;

/**
 * The shared tail of every section save for `taskId`: the answer replaces the
 * settings cache, and the task and its overview (whose publishing conditions
 * count the sample, the annotators and the roster) are read again, and the
 * task list, which shows the name; a task that left its draft
 * mid-edit is read again, so the Edit entries follow. Nothing is optimistic.
 */
export function useSettingsWriter(taskId: string): SettingsWriter {
  const queryClient = useQueryClient();
  const pathId = pathIdOf(taskId);
  const refreshTask = () => {
    void queryClient.invalidateQueries({ queryKey: getGetTaskQueryKey(pathId), exact: true });
  };
  const saved = (answer: SavedAnswer): TaskSettingsDetailData => {
    queryClient.setQueryData(getGetTaskSettingsDetailQueryKey(pathId), answer);
    refreshTask();
    void queryClient.invalidateQueries({
      queryKey: getGetTaskOverviewQueryKey(pathId),
      exact: true,
    });
    void queryClient.invalidateQueries({ queryKey: getListTasksQueryKey() });
    return answer.data;
  };
  return async (send) => {
    const result = await settleSettings(queryClient, () => send(pathId), saved);
    if (!result.ok && result.failure.kind === "notDraft") refreshTask();
    if (!result.ok && result.failure.kind === "conflict") {
      // The next edit has to start from what the other save stored.
      const queryKey = getGetTaskSettingsDetailQueryKey(pathId);
      void queryClient.invalidateQueries({ queryKey, exact: true });
    }
    return result;
  };
}

/** The settings tab's writes for `taskId`. */
export function useSaveTaskSettings(taskId: string): TaskSettingsSaves {
  const queryClient = useQueryClient();
  const pathId = pathIdOf(taskId);
  const write = useSettingsWriter(taskId);
  const basic = useUpdateTaskBasicInfo({ request: { timeoutMs: DATASET_READ_TIMEOUT_MS } });
  const label = useUpdateTaskLabelConfig();
  const impact = useCreateTaskBasicInfoImpact();

  return {
    saveBasicInfo: (body) => write((id) => basic.mutateAsync({ taskId: id, data: body })),
    saveLabelConfig: (body) => write((id) => label.mutateAsync({ taskId: id, data: body })),
    checkImpact: (body) =>
      settleSettings(
        queryClient,
        () => impact.mutateAsync({ taskId: pathId, data: body }),
        (answer) => answer.data.resets,
      ),
  };
}
