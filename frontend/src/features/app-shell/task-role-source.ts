/**
 * The task-role source (sidebar-nav design D3, dashboard-shell design D2,
 * task-members-settings design D11): the single seam the sidebar and the
 * dashboard ask about task roles. The sidebar's third item, role label and
 * entry conditions, and the dashboard's layout, are computed only from its
 * answer.
 *
 * Its state is a discriminated union, so a caller cannot read roles while the
 * source is loading or has failed. Without a provider the hook reads the
 * generated task-role summary once per session (never on window focus): role
 * names only, never task IDs. The current task's role is what the task detail
 * page reports through {@link reportCurrentTaskRoles}, a small store in this
 * module. Tests inject other states with TaskRoleSourceProvider.
 */
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { traceIdOf } from "@/api/api-error";
import { useGetTaskRoleSummary } from "@/api/generated/label-suite";
import { TASK_ROLES, type TaskRole } from "@/lib/task-roles";

/** What the source answers about the signed-in person. */
export interface TaskRoleAnswer {
  /** Every task role held in any task, as names only; empty when none. */
  heldRoles: ReadonlySet<TaskRole>;
  /** The role in the current task; null with no current task or no role in it. */
  currentTaskRole: TaskRole | null;
}

/** What the source knows: still reading, failed with a way to retry, or answered. */
export type TaskRoleSourceState =
  | { status: "loading" }
  | {
      status: "error";
      /**
       * Asks again; the source moves to its next state on its own. It may give
       * back the new read's promise, which settles when that read has ended.
       */
      retry: () => unknown;
      /** The failed read's trace id; null or absent when there is none (a dropped connection). */
      traceId?: string | null;
    }
  | {
      status: "ready";
      /** The signed-in person's task roles. */
      answer: TaskRoleAnswer;
    };

/** No task role anywhere and no current task; also what the sidebar uses until the source is ready. */
export const NO_TASK_ROLE: TaskRoleAnswer = Object.freeze({
  heldRoles: new Set<TaskRole>(),
  currentTaskRole: null,
});

/** Null means no provider: the hook reads the summary itself. */
const TaskRoleSourceContext = createContext<TaskRoleSourceState | null>(null);

/** The roles the task detail page last reported for its task; null with none shown. */
let currentTaskRoles: readonly TaskRole[] | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readCurrentTaskRole(): TaskRole | null {
  if (currentTaskRoles === null) return null;
  const held = currentTaskRoles;
  return TASK_ROLES.find((role) => held.includes(role)) ?? null;
}

/**
 * Tells the source which roles the signed-in person holds in the task shown in
 * the foreground (the task detail page, from `viewer.roles`); `null` when no
 * task is shown. With several roles the first in {@link TASK_ROLES} order is
 * the current task's role.
 *
 * @param roles The roles held in the shown task, or null for none.
 */
export function reportCurrentTaskRoles(roles: readonly TaskRole[] | null): void {
  currentTaskRoles = roles;
  for (const listener of listeners) listener();
}

/** Reads the summary unless a provider answers instead (`enabled` false). */
function useSummaryState(enabled: boolean): TaskRoleSourceState {
  const query = useGetTaskRoleSummary({
    query: { enabled, staleTime: Infinity, refetchOnWindowFocus: false },
  });
  const currentTaskRole = useSyncExternalStore(subscribe, readCurrentTaskRole);
  const { refetch } = query;
  const retry = useCallback(() => refetch(), [refetch]);
  const roles = query.data?.data.heldRoles;
  // A retry after a failure keeps the error while it reads; it counts as loading.
  const status = query.status === "error" && query.isFetching ? "pending" : query.status;
  const traceId = traceIdOf(query.error);

  return useMemo((): TaskRoleSourceState => {
    if (status === "pending") return { status: "loading" };
    if (status === "error" || roles === undefined) return { status: "error", retry, traceId };
    const heldRoles = new Set(TASK_ROLES.filter((role) => roles.some((held) => held === role)));
    return { status: "ready", answer: { heldRoles, currentTaskRole } };
  }, [status, roles, retry, traceId, currentTaskRole]);
}

/** Props of {@link TaskRoleSourceProvider}. */
export interface TaskRoleSourceProviderProps {
  /** The state every `useTaskRoleSource()` below answers with, passed through as it is. */
  value: TaskRoleSourceState;
  /** The tree that reads it. */
  children: ReactNode;
}

/**
 * Fixes the task-role source's state for the tree below, instead of the read.
 * The app needs none; tests use it to drive loading, error (with their own
 * retry) and ready.
 */
export function TaskRoleSourceProvider({ value, children }: TaskRoleSourceProviderProps) {
  return createElement(TaskRoleSourceContext.Provider, { value }, children);
}

/** The task-role source's state for the signed-in person. */
export function useTaskRoleSource(): TaskRoleSourceState {
  const injected = useContext(TaskRoleSourceContext);
  const read = useSummaryState(injected === null);
  return injected ?? read;
}
