/**
 * Whether New Task shows (task-list ui-design §資料來源 「新增任務」顯不顯示,
 * §「新增任務」): the caller's own create cell, read apart from the list so a
 * failed list or a change of conditions never makes the button blink. Until
 * the answer arrives, and when it cannot be read, the button is not drawn.
 * The read is keyed by the signed-in account.
 */
import { getGetTaskListAccessQueryKey, useGetTaskListAccess } from "@/api/generated/label-suite";

/** New Task's permission and its read. */
export interface TaskListAccess {
  /** The create cell is open; false until known and when the read failed. */
  canCreateTask: boolean;
  /** The last failure, if any. */
  error: unknown;
  /** Reads the permission again. */
  refetch: () => Promise<unknown>;
}

/**
 * Reads whether the caller may create tasks.
 *
 * @param owner The signed-in account's id.
 * @param enabled False while access is being rechecked or is lost.
 */
export function useTaskListAccess(owner: string | undefined, enabled: boolean): TaskListAccess {
  const query = useGetTaskListAccess({
    query: {
      queryKey: [...getGetTaskListAccessQueryKey(), { owner }],
      enabled: enabled && owner !== undefined,
      // Kept until the tab closes, like the list (ui-design §讀取設定與快取).
      gcTime: Number.POSITIVE_INFINITY,
    },
  });
  return {
    canCreateTask: query.data?.data.canCreateTask === true,
    error: query.error,
    refetch: query.refetch,
  };
}
