/**
 * The three reads of a project leader's workspace (final-exceptions ui-design
 * §資料來源): the frame, the left column page by page, and one exception. They
 * follow the session, stay cached and are read again as an annotator's are
 * (`workspace-reads.ts`), under the same root key, so what lets go of one lets
 * go of the other. An exception is read for each opening; what is drawn of it is
 * the snapshot in `unsaved-exceptions.ts`.
 */
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { isApiError } from "@/api/api-error";
import type { ApiResponse } from "@/api/mutator";
import {
  getExceptionItem,
  getExceptionWorkspace,
  listExceptionItems,
} from "@/api/generated/label-suite";
import type {
  ExceptionItemContentData,
  ExceptionItemDataPage,
  ExceptionWorkspaceData,
} from "@/api/generated/label-suite.schemas";

import { guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import {
  frameKey,
  otherLanguageKey,
  queueKey,
  queuePageKey,
  unitKey,
  type WorkspaceScope,
} from "../annotation-workspace-cache";
import type { ReadAt } from "../submission/use-lead-time";
import { READ_ON_MOUNT, keepingStandIn, type ReadOptions } from "../workspace-reads";
import { PAGE_SIZE } from "../workspace-rules";
import type { Read } from "../workspace-screen";

/** The only role these reads take; the hook asks for nothing in another one. */
const ROLE = "project_leader";

/** A frame's answer, in the form every role's has. */
export interface ExceptionFrameAnswer {
  frame: ExceptionWorkspaceData;
}

/** The frame's read. */
export type ExceptionFrameRead = Read<ExceptionFrameAnswer>;
/** One page's read. */
export type ExceptionPageRead = Read<{ data: ExceptionItemDataPage }>;
/** One exception as it was read, and when. */
export interface ExceptionReading {
  content: ExceptionItemContentData;
  readAt: ReadAt;
}
/** An exception's read. */
export type ExceptionRead = Read<ExceptionReading>;

/** The three reads. */
export interface ExceptionReads {
  frame: ExceptionFrameRead;
  item: ExceptionRead;
  pages: readonly ExceptionPageRead[];
}

/** The key of one exception's content, read while it is the one in the address. */
export const exceptionKey = (scope: WorkspaceScope, exceptionId: string) =>
  unitKey(scope, exceptionId);

/** Why an exception that was asked for cannot be opened; null for any other failure. */
export type ExceptionRefusal =
  /** He has to annotate the item himself first. */
  | "owed"
  /** Somebody has settled it. */
  | "handled"
  /** The stage has no such exception, or the address names none at all. */
  | "unknown";

const REFUSALS: Readonly<Record<string, ExceptionRefusal>> = {
  REVIEW_OWN_ITEM_PENDING: "owed",
  EXCEPTION_ALREADY_RESOLVED: "handled",
  VALIDATION_FAILED: "unknown",
};

/** What the read of an exception was refused for. */
export function refusalOf({ isError, error }: Read<unknown>): ExceptionRefusal | null {
  if (!isError) return null;
  if (failureOf(error) === "notFound") return "unknown";
  return isApiError(error) ? (REFUSALS[error.code ?? ""] ?? null) : null;
}

/** The frame; moving on does not read it again. */
export function useExceptionFrameRead({
  scope,
  language,
  enabled,
}: ReadOptions): ExceptionFrameRead {
  const client = useQueryClient();
  const queryKey = frameKey(scope, language);
  const standIn = () =>
    client.getQueryData<ExceptionFrameAnswer>(otherLanguageKey(client, queryKey));
  const read = useQuery<ExceptionFrameAnswer>({
    queryKey,
    queryFn: async ({ signal }) => {
      const { data } = await guardedRead(client, signal, (guarded) =>
        getExceptionWorkspace(scope.taskId, ROLE, { runType: scope.runType }, undefined, guarded),
      );
      return { frame: data };
    },
    enabled,
    ...READ_ON_MOUNT,
    placeholderData: standIn,
  });
  return keepingStandIn(read, standIn);
}

/** The pages of the left column that are on the screen, one read each. */
export function useExceptionPageReads(
  { scope, language, enabled }: ReadOptions,
  pages: readonly number[],
): ExceptionPageRead[] {
  const client = useQueryClient();
  return useQueries({
    queries: pages.map((page) => {
      const offset = page * PAGE_SIZE;
      const queryKey = queuePageKey(scope, language, offset);
      return {
        queryKey,
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          guardedRead(client, signal, (guarded) =>
            listExceptionItems(
              scope.taskId,
              ROLE,
              { runType: scope.runType, limit: PAGE_SIZE, offset },
              undefined,
              guarded,
            ),
          ),
        enabled,
        ...READ_ON_MOUNT,
        placeholderData: () =>
          client.getQueryData<ApiResponse<{ data: ExceptionItemDataPage }>>(
            otherLanguageKey(client, queryKey),
          ),
      };
    }),
  });
}

/** Reads one exception. */
export async function readException(
  client: QueryClient,
  scope: WorkspaceScope,
  exceptionId: string,
  signal: AbortSignal,
): Promise<ExceptionReading> {
  const { data, meta } = await guardedRead(client, signal, (guarded) =>
    getExceptionItem(
      scope.taskId,
      ROLE,
      exceptionId,
      { runType: scope.runType },
      undefined,
      guarded,
    ),
  );
  return { content: data, readAt: { timestamp: meta.timestamp, receivedAt: performance.now() } };
}

/** The exception of the address; nothing is read while it names none. */
export function useExceptionRead(
  { scope, enabled }: ReadOptions,
  exceptionId: string | null,
): ExceptionRead {
  const client = useQueryClient();
  return useQuery<ExceptionReading>({
    queryKey: exceptionKey(scope, exceptionId ?? ""),
    queryFn: ({ signal }) => readException(client, scope, exceptionId ?? "", signal),
    enabled: enabled && exceptionId !== null,
    ...READ_ON_MOUNT,
  });
}

/** A key without its language and what comes after it. */
const everyLanguage = (key: readonly unknown[]) => key.slice(0, 5);

/** Reads the frame and the left column again, where a page shows them. */
export function rereadExceptions(client: QueryClient, scope: WorkspaceScope): void {
  for (const queryKey of [everyLanguage(frameKey(scope, "")), everyLanguage(queueKey(scope, ""))])
    void client.refetchQueries({ queryKey, type: "active" });
}
