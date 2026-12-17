/**
 * The two cells that decide whether card A shows (spec dashboard 「只有還沒有任務角色
 * 的平台成員才讀卡 A 的兩格」; profile-permission-narrowing design D15, ui-design §資料來源).
 * Only a platform member who holds no task role reads them, once per visit to
 * the dashboard. The answer is two booleans for the caller's own system role: a
 * closed cell is a `200`, never a refusal. The key carries the signed-in
 * account, and nothing is kept after the page is left, so the next visit starts
 * from the skeleton instead of drawing the last visit's cards first.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { isAuthError } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getGetDashboardEntryAccessQueryKey,
  getGetDashboardEntryAccessQueryOptions,
} from "@/api/generated/label-suite";

/** What the dashboard knows about the two cells. */
export type DashboardEntryAccessState =
  | {
      /** Not asked: the person is not a member without a task role. */
      status: "idle";
    }
  | {
      /** The read is under way. */
      status: "loading";
    }
  | {
      /** The read failed, for any reason; Retry reads again. */
      status: "error";
      /** Reads the two cells again; settles once that read has answered (design D22). */
      retry: () => Promise<unknown>;
    }
  | {
      /** The two cells, as the caller's own system role has them. */
      status: "ready";
      /** 「建立新任務」 is open. */
      canCreateTask: boolean;
      /** 「檢視任務列表」 is open. */
      canViewTaskList: boolean;
    };

/**
 * Reads the two cells when `enabled`.
 *
 * @param owner The signed-in account, so another account never reads this one's answer.
 * @param enabled Whether the person is a platform member who holds no task role.
 */
export function useDashboardEntryAccess(
  owner: string | undefined,
  enabled: boolean,
): DashboardEntryAccessState {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...getGetDashboardEntryAccessQueryOptions({
      query: { queryKey: [...getGetDashboardEntryAccessQueryKey(), owner ?? ""] },
    }),
    enabled: enabled && Boolean(owner),
    // Entering the dashboard reads once; focus and reconnect never read again.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  });

  // A `401` the HTTP boundary could not recover: let the guard decide, as every page does.
  const lostSession = isAuthError(query.error);
  useEffect(() => {
    if (lostSession) {
      void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    }
  }, [lostSession, queryClient]);

  if (!enabled || !owner) return { status: "idle" };
  if (query.data !== undefined) {
    const { canCreateTask, canViewTaskList } = query.data.data;
    return { status: "ready", canCreateTask, canViewTaskList };
  }
  if (query.isError && !query.isFetching) {
    return {
      status: "error",
      retry: () => query.refetch(),
    };
  }
  return { status: "loading" };
}
