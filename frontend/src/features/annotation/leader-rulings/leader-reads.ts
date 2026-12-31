/**
 * The reads of a project leader's two blocks (leader-rulings ui-design
 * §資料來源): the units that wait for his ruling page by page, one unit, and the
 * pool page by page. Each follows the session it started under and is read again
 * whenever its block is drawn anew. A unit holds both answers and may be large,
 * so it is let go of with the block that shows it.
 */
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import {
  getExceptionWorkspace,
  getLeaderRuling,
  listFinalExceptions,
  listLeaderRulings,
} from "@/api/generated/label-suite";
import type {
  AnnotationWorkspaceOutputTypeData,
  FinalExceptionDataPage,
  LeaderRulingPageData,
  LeaderRulingUnitData,
} from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";
import type { ApiRange } from "@/lib/use-page-params";

import type { ReadAt } from "../annotation-workspace/submission/use-lead-time";
import { guardedRead } from "../guarded-read";

/** The only role these reads take. */
const ROLE = "project_leader";
const ROOT = "leaderRulings";

/** What the two blocks are of: a task, and the stage it is in. */
export interface LeaderScope {
  taskId: string;
  runType: AnnotationRunType;
}

/** The start of the key of every read of a scope, or of one kind of them. */
export const leaderKey = ({ taskId, runType }: LeaderScope, ...kind: readonly string[]) =>
  [ROOT, taskId, runType, ...kind] as const;

/** Every read is made anew when its block is drawn, over what was there. */
const READ_WHEN_DRAWN = { staleTime: 0, refetchOnMount: "always" } as const;

/** A page of the pool with what its output types are called. */
export interface PoolPage extends FinalExceptionDataPage {
  /** The names in the language it was read in, by the key of the output type. */
  names: ReadonlyMap<string, string>;
}

/** The output types frozen for the stage; read once a language, and again when one is missing. */
async function outputTypesOf(
  client: QueryClient,
  { taskId, runType }: LeaderScope,
  language: string,
  isKnown: (types: readonly AnnotationWorkspaceOutputTypeData[]) => boolean,
): Promise<readonly AnnotationWorkspaceOutputTypeData[]> {
  const read = (staleTime: number) =>
    client.query({
      queryKey: leaderKey({ taskId, runType }, "types", language),
      queryFn: async ({ signal }) => {
        const { data } = await guardedRead(client, signal, (guarded) =>
          getExceptionWorkspace(taskId, ROLE, { runType }, undefined, guarded),
        );
        return data.outputTypes;
      },
      staleTime,
    });
  const kept = await read(Number.POSITIVE_INFINITY);
  return isKnown(kept) ? kept : read(0);
}

/** A page of the pool. */
export function usePoolRead(scope: LeaderScope, language: string, { limit, offset }: ApiRange) {
  const client = useQueryClient();
  const { taskId, runType } = scope;
  return useQuery<PoolPage>({
    queryKey: [...leaderKey(scope, "pool", language), limit, offset],
    queryFn: async ({ signal }) => {
      const { data } = await guardedRead(client, signal, (guarded) =>
        listFinalExceptions(taskId, ROLE, { runType, limit, offset }, undefined, guarded),
      );
      // The rows name an output type by its key only.
      const types =
        data.items.length === 0
          ? []
          : await outputTypesOf(client, scope, language, (known) =>
              data.items.every(({ outputType }) => known.some(({ key }) => key === outputType)),
            );
      return { ...data, names: new Map(types.map(({ key, name }) => [key, name])) };
    },
    ...READ_WHEN_DRAWN,
    placeholderData: keepPreviousData,
  });
}

/** A page of the units that wait for his ruling. */
export function useRulingsRead(scope: LeaderScope, language: string, { limit, offset }: ApiRange) {
  const client = useQueryClient();
  const { taskId, runType } = scope;
  return useQuery<LeaderRulingPageData>({
    queryKey: [...leaderKey(scope, "rulings", language), limit, offset],
    queryFn: async ({ signal }) => {
      const { data } = await guardedRead(client, signal, (guarded) =>
        listLeaderRulings(taskId, ROLE, { runType, limit, offset }, undefined, guarded),
      );
      return data;
    },
    ...READ_WHEN_DRAWN,
    placeholderData: keepPreviousData,
  });
}

/** One unit as it was read, and when. */
export interface UnitReading {
  unit: LeaderRulingUnitData;
  readAt: ReadAt;
}

/** The key of one unit. */
export const unitReadKey = (scope: LeaderScope, unitId: string) =>
  [...leaderKey(scope, "unit"), unitId] as const;

/** Reads one unit; it is refused as not found once it is not his to rule on. */
export async function readRulingUnit(
  client: QueryClient,
  { taskId, runType }: LeaderScope,
  unitId: string,
  signal: AbortSignal,
): Promise<UnitReading> {
  const { data, meta } = await guardedRead(client, signal, (guarded) =>
    getLeaderRuling(taskId, ROLE, unitId, { runType }, undefined, guarded),
  );
  return { unit: data, readAt: { timestamp: meta.timestamp, receivedAt: performance.now() } };
}

/** The unit that is open; closing it lets go of what was read. */
export function useUnitRead(scope: LeaderScope, unitId: string) {
  const client = useQueryClient();
  return useQuery<UnitReading>({
    queryKey: unitReadKey(scope, unitId),
    queryFn: ({ signal }) => readRulingUnit(client, scope, unitId, signal),
    ...READ_WHEN_DRAWN,
    gcTime: 0,
  });
}
