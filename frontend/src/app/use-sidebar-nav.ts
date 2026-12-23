/**
 * The sidebar's model and its click handling (sidebar-nav design D5;
 * sidebar-task-role-disable design D3, D4). The model is drawn from the task
 * roles the sidebar shows; a plain click on 標記作業 or 資料集分析 drawn
 * clickable is decided from the roles read at that click instead.
 *
 * At such a click the default is prevented and the newest summary is read
 * (`fetchLatestHeldRoles`). Only when it answers is the way decided: the link,
 * or the landing page with the one-time explanation in router state. A read
 * that fails, or is still out after {@link CLICK_READ_TIMEOUT_MS}, follows the
 * link and blocks nothing (clarification Q7); a later answer changes nothing.
 * While it reads, the item is marked busy and another click on it is ignored.
 * The 例外處置 reading goes to the task list unchecked, and modified clicks
 * (new tab, new window) are the browser's.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";

import { listHrefFromWorkspace } from "@/lib/annotation-address";

import type { NavKey, ShellNavClickHandler } from "@/components/app-shell/types";
import {
  NO_TASK_ROLE,
  blockedNoticeState,
  buildSidebarNav,
  fetchLatestHeldRoles,
  readRouteDeclaration,
  useTaskRoleSource,
  type SidebarNavInput,
  type SidebarNavModel,
} from "@/features/app-shell";
import { ANNOTATION_LIST_PATH } from "@/lib/route-paths";
import type { TaskRole } from "@/lib/task-roles";

import { noteSidebarLink } from "./workspace-tabs/use-workspace-tabs";

/**
 * How long a click waits for the summary before following the link: a
 * roles-only read normally answers well under 200 ms, and past two seconds a
 * person no longer reads the wait as navigation (design D4).
 */
export const CLICK_READ_TIMEOUT_MS = 2000;

/** A plain left click: modified and middle clicks are the browser's (new tab, new window). */
function isPlainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** The click-time read, or null when it failed or took longer than the timeout. */
function readWithin(
  read: Promise<ReadonlySet<TaskRole> | null>,
  ms: number,
): Promise<ReadonlySet<TaskRole> | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(null);
    }, ms);
    void read.then((roles) => {
      clearTimeout(timer);
      resolve(roles);
    });
  });
}

/** The annotation workspace's path (built with #1279); its link back is made from its address. */
const ANNOTATION_WORKSPACE_PATH = "/annotation/annotation-workspace";

/**
 * Where 標記作業 goes inside the annotation module (spec 07-01 Q34): on the
 * list, its own address, as it is; on the workspace, the list made from its
 * address. Only while the page reports a readable task; otherwise `undefined`,
 * and the link carries the entry mark only.
 */
function annotationLink(
  pathname: string,
  search: string,
  source: ReturnType<typeof useTaskRoleSource>,
): string | undefined {
  if (source.status !== "ready" || source.answer.currentTaskRole === null) return undefined;
  if (pathname === ANNOTATION_LIST_PATH) return `${pathname}${search}`;
  if (pathname === ANNOTATION_WORKSPACE_PATH)
    return listHrefFromWorkspace(new URLSearchParams(search));
  return undefined;
}

/** What {@link useSidebarNav} returns. */
export interface SidebarNavWiring {
  /** The items to draw, the clicked one marked busy while its read is out. */
  model: SidebarNavModel;
  /** Told about every sidebar link click. */
  onNavClick: ShellNavClickHandler;
}

/**
 * The sidebar's model and click handler for the signed-in person.
 *
 * @param systemRole The session's system role; display only.
 * @param handles The matched routes' handles, for the route's declaration.
 */
export function useSidebarNav(
  systemRole: SidebarNavInput["systemRole"],
  handles: readonly unknown[],
): SidebarNavWiring {
  const taskRoleSource = useTaskRoleSource();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [busy, setBusy] = useState<ReadonlySet<NavKey>>(() => new Set());
  const reading = useRef(new Set<NavKey>());

  const navInput: SidebarNavInput = {
    systemRole,
    // Until the source has answered, the sidebar reads as holding no task role (dashboard-shell D2).
    taskRoles: taskRoleSource.status === "ready" ? taskRoleSource.answer : NO_TASK_ROLE,
    // ... but draws nothing disabled on that guess (clarification Q7).
    taskRolesStatus: taskRoleSource.status,
    route: readRouteDeclaration(handles),
    annotationHref: annotationLink(pathname, search, taskRoleSource),
  };
  const model = buildSidebarNav(navInput);

  // A read ends after later renders; it judges with what the sidebar shows then.
  const latest = useRef({ navInput, pathname });
  useEffect(() => {
    latest.current = { navInput, pathname };
  });

  const markBusy = useCallback((key: NavKey, on: boolean) => {
    if (on) reading.current.add(key);
    else reading.current.delete(key);
    setBusy(new Set(reading.current));
  }, []);

  const decide = useCallback(
    async (key: NavKey, href: string) => {
      markBusy(key, true);
      const roles = await readWithin(fetchLatestHeldRoles(client), CLICK_READ_TIMEOUT_MS);
      markBusy(key, false);
      // The handler only runs for items drawn clickable, so the click is judged as on one.
      const block =
        roles === null
          ? null
          : (buildSidebarNav({
              ...latest.current.navInput,
              taskRolesStatus: "loading",
              clickTimeHeldRoles: roles,
            }).items.find((entry) => entry.key === key)?.blocked ?? null);
      if (block === null) {
        noteSidebarLink(href);
        void navigate(href);
        return;
      }
      noteSidebarLink(block.landing);
      void navigate(block.landing, {
        state: blockedNoticeState(block.kind),
        replace: latest.current.pathname === block.landing,
      });
    },
    [client, markBusy, navigate],
  );

  const onNavClick = useCallback<ShellNavClickHandler>(
    (item, event) => {
      if (!isPlainClick(event)) return;
      const entry = model.items.find((candidate) => candidate.key === item.key);
      const checked =
        entry !== undefined &&
        entry.labelKey !== "nav.exceptionDisposition" &&
        (entry.key === "annotation" || entry.key === "datasetAnalysis");
      if (!checked) {
        noteSidebarLink(item.href);
        return;
      }
      event.preventDefault();
      if (reading.current.has(entry.key)) return;
      void decide(entry.key, entry.href);
    },
    [model, decide],
  );

  return {
    model: {
      ...model,
      items: model.items.map((entry) => (busy.has(entry.key) ? { ...entry, busy: true } : entry)),
    },
    onNavClick,
  };
}
