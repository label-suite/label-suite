/**
 * The three reads of the reviewer's workspace (annotation-review-unit ui-design
 * §資料來源): the frame, the left column page by page, and one unit. They
 * follow the session, stay cached and are read again as an annotator's are
 * (`workspace-reads.ts`), under the same root key, so what lets go of one lets
 * go of the other. A unit is read for each opening and is never drawn from the
 * cache: what is drawn is the snapshot in `unsaved-reviews.ts`.
 */
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { ApiResponse } from "@/api/mutator";
import {
  getReviewWorkspace,
  getReviewWorkspaceUnit,
  listReviewWorkspaceUnits,
} from "@/api/generated/label-suite";
import type {
  ReviewWorkspaceData,
  ReviewWorkspaceUnitContentData,
  ReviewWorkspaceUnitDataPage,
} from "@/api/generated/label-suite.schemas";

import { guardedRead } from "../../guarded-read";
import {
  frameKey,
  otherLanguageKey,
  queuePageKey,
  unitKey,
  type WorkspaceScope,
} from "../annotation-workspace-cache";
import { READ_ON_MOUNT, keepingStandIn, type ReadOptions } from "../workspace-reads";
import { PAGE_SIZE } from "../workspace-rules";
import type { ReadAt } from "../submission/use-lead-time";
import type { Read } from "../workspace-screen";

/** The only role these reads take; the hook asks for nothing in another one. */
const ROLE = "reviewer";

/** What an address names: an item, and maybe whose work on it. */
export interface WantedUnit {
  datasetItemId: string;
  /** Null when the address names no annotator. */
  annotatorId: string | null;
}

/** A frame's answer, with what it was asked about. */
export interface ReviewFrameAnswer {
  /** Grows with every answer, so each is judged once. */
  serial: number;
  /** What the address named when the request was sent. */
  asked: WantedUnit;
  /** What the server said. */
  frame: ReviewWorkspaceData;
}

/** The frame's read. */
export type ReviewFrameRead = Read<ReviewFrameAnswer>;
/** One page's read. */
export type UnitPageRead = Read<{ data: ReviewWorkspaceUnitDataPage }>;
/** One unit as it was read, and when. */
export interface UnitReading {
  unit: ReviewWorkspaceUnitContentData;
  /** The platform's time in the answer, from which the time he looks at it is counted. */
  readAt: ReadAt;
}

/** A unit's read. */
export type UnitRead = Read<UnitReading>;

/** The three reads. */
export interface ReviewReads {
  frame: ReviewFrameRead;
  unit: UnitRead;
  pages: readonly UnitPageRead[];
}

let answers = 0;

/**
 * The frame. It is asked about the unit of the address at the moment the
 * request is sent; moving on does not read it again.
 *
 * @param options The scope, the language and whether to read.
 * @param wantedNow Gives what the address names now.
 */
export function useReviewFrameRead(
  { scope, language, enabled }: ReadOptions,
  wantedNow: () => WantedUnit,
): ReviewFrameRead {
  const client = useQueryClient();
  const queryKey = frameKey(scope, language);
  const standIn = () => client.getQueryData<ReviewFrameAnswer>(otherLanguageKey(client, queryKey));
  const read = useQuery<ReviewFrameAnswer>({
    queryKey,
    queryFn: async ({ signal }) => {
      const asked = wantedNow();
      const params = {
        runType: scope.runType,
        datasetItemId: asked.datasetItemId,
        ...(asked.annotatorId === null ? {} : { annotatorId: asked.annotatorId }),
      };
      const { data } = await guardedRead(client, signal, (guarded) =>
        getReviewWorkspace(scope.taskId, ROLE, params, undefined, guarded),
      );
      answers += 1;
      return { serial: answers, asked, frame: data };
    },
    enabled,
    ...READ_ON_MOUNT,
    placeholderData: standIn,
  });
  return keepingStandIn(read, standIn);
}

/** The pages of the left column that are on the screen, one read each. */
export function useUnitPageReads(
  { scope, language, enabled }: ReadOptions,
  pages: readonly number[],
): UnitPageRead[] {
  const client = useQueryClient();
  return useQueries({
    queries: pages.map((page) => {
      const offset = page * PAGE_SIZE;
      const queryKey = queuePageKey(scope, language, offset);
      return {
        queryKey,
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          guardedRead(client, signal, (guarded) =>
            listReviewWorkspaceUnits(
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
          client.getQueryData<ApiResponse<{ data: ReviewWorkspaceUnitDataPage }>>(
            otherLanguageKey(client, queryKey),
          ),
      };
    }),
  });
}

/** Reads one unit. */
export async function readUnit(
  client: QueryClient,
  scope: WorkspaceScope,
  unitId: string,
  signal: AbortSignal,
): Promise<UnitReading> {
  const { data, meta } = await guardedRead(client, signal, (guarded) =>
    getReviewWorkspaceUnit(
      scope.taskId,
      ROLE,
      unitId,
      { runType: scope.runType },
      undefined,
      guarded,
    ),
  );
  return { unit: data, readAt: { timestamp: meta.timestamp, receivedAt: performance.now() } };
}

/** The unit of the address; nothing is read while it has none. */
export function useUnitRead({ scope, enabled }: ReadOptions, unitId: string | null): UnitRead {
  const client = useQueryClient();
  return useQuery<UnitReading>({
    queryKey: unitKey(scope, unitId ?? ""),
    queryFn: ({ signal }) => readUnit(client, scope, unitId ?? "", signal),
    enabled: enabled && unitId !== null,
    ...READ_ON_MOUNT,
  });
}
