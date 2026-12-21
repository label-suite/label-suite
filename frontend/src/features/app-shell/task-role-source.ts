/**
 * The task-role source (sidebar-nav design D3, dashboard-shell design D2,
 * task-members-settings design D11): the single seam the sidebar and the
 * dashboard ask about task roles. The sidebar's third item, role label and
 * entry conditions, and the dashboard's layout, are computed only from its
 * answer.
 *
 * Its state is a discriminated union, so a caller cannot read roles while the
 * source is loading or has failed. Without a provider the hook reads the
 * generated task-role summary on mount and again on every in-app page change
 * (sidebar-task-role-disable design D4, clarification Q5): never on window
 * focus, never on a timer, so the sidebar's disabled items do not change
 * while the person stays on a page. While it reads again it keeps the last
 * answer and stays ready, so the sidebar changes only when the new answer
 * arrives. Role names only, never task IDs. The current task's role is what
 * the task detail page reports through {@link reportCurrentTaskRoles}, a
 * small store in this module. Tests inject other states with
 * TaskRoleSourceProvider.
 *
 * {@link fetchLatestHeldRoles} reads the newest summary for a sidebar click,
 * whatever the cache holds, and answers null when the read fails, so a failed
 * read never blocks the person (clarification Q7).
 */
import type { QueryClient } from "@tanstack/react-query";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";

import { traceIdOf } from "@/api/api-error";
import {
  getGetTaskRoleSummaryQueryOptions,
  useGetTaskRoleSummary,
} from "@/api/generated/label-suite";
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

/** The frontend's task roles among `roles`, in {@link TASK_ROLES} order; unknown names are dropped. */
function toHeldRoles(roles: readonly string[]): ReadonlySet<TaskRole> {
  return new Set(TASK_ROLES.filter((role) => roles.some((held) => held === role)));
}

/**
 * Reads the signed-in person's task-role summary now (`queryClient.query`
 * with `staleTime: 0`), even when the cached answer is fresh, and writes it
 * to the cache so every source shows it.
 *
 * @param client The app's query client.
 * @returns The held roles in {@link TASK_ROLES} order, or null when the read
 *   failed (an error response or a dropped connection), meaning "do not block".
 */
export async function fetchLatestHeldRoles(
  client: QueryClient,
): Promise<ReadonlySet<TaskRole> | null> {
  try {
    // A read already under way (the page change's) is joined; it is just as new.
    const body = await client.query({ ...getGetTaskRoleSummaryQueryOptions(), staleTime: 0 });
    return toHeldRoles(body.data.heldRoles);
  } catch {
    return null;
  }
}

/** Reads the summary unless a provider answers instead (`enabled` false). */
function useSummaryState(enabled: boolean): TaskRoleSourceState {
  const query = useGetTaskRoleSummary({
    query: { enabled, staleTime: 0, refetchOnWindowFocus: false },
  });
  const currentTaskRole = useSyncExternalStore(subscribe, readCurrentTaskRole);
  const { refetch } = query;
  const retry = useCallback(() => refetch(), [refetch]);

  // Read again after an in-app page change, not on the first render (the
  // mount reads already). `cancelRefetch: false` joins a read already under
  // way, so the sidebar and a page reading the source send one request.
  // `location.key` changes on every navigation, so a change of query string
  // alone (task detail's `?task_id=`) reads again too; a pathname key would not.
  const { key } = useLocation();
  const readForKey = useRef(key);
  useEffect(() => {
    if (!enabled || readForKey.current === key) return;
    readForKey.current = key;
    void refetch({ cancelRefetch: false });
  }, [enabled, key, refetch]);

  const roles = query.data?.data.heldRoles;
  // A retry after a failure keeps the error while it reads; it counts as loading.
  const status = query.status === "error" && query.isFetching ? "pending" : query.status;
  const traceId = traceIdOf(query.error);

  return useMemo((): TaskRoleSourceState => {
    if (status === "pending") return { status: "loading" };
    if (status === "error" || roles === undefined) return { status: "error", retry, traceId };
    return { status: "ready", answer: { heldRoles: toHeldRoles(roles), currentTaskRole } };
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

/**
 * The task-role source's state for the signed-in person. Call it inside the
 * router: it reads again when the path changes.
 */
export function useTaskRoleSource(): TaskRoleSourceState {
  const injected = useContext(TaskRoleSourceContext);
  const read = useSummaryState(injected === null);
  return injected ?? read;
}
