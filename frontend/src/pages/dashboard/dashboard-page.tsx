import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router";

import { BlockedNotice, showToast, useTaskRoleSource, useToast } from "@/features/app-shell";
import { LOGIN_PATH, useSessionState } from "@/features/auth";
import {
  ActionEntrySection,
  DashboardHeader,
  DashboardLoadError,
  DashboardSkeleton,
  PlatformUserStats,
  resolveDashboardView,
  useDashboardEntryAccess,
  type DashboardView,
} from "@/features/dashboard";
import { takeInvalidInvitation, useInvalidInvitation } from "@/lib/invalid-invitation";

/**
 * Where a Retry stands, for focus only (design D9; task-members-settings
 * design D22): `pending` until the read it started has ended, then `settled`
 * until a layout other than the skeleton is drawn, then `idle` again. The end
 * is the read's own promise, not the skeleton: a retry may skip it. Anything
 * but `idle` lets the next layout-area mount take focus; a first load never does.
 */
type RetryFocus = "idle" | "pending" | "settled";

/**
 * Says once that the invitation link the person opened had stopped working
 * (invitation-expiry ui-design §儀表板的通知), whatever the page itself shows.
 * The shell has one notice and no queue, so it waits here until none is on
 * show, and gives way to a newer one like any other. The mark is taken as the
 * notice is raised, so mounting again never repeats it.
 */
function useInvalidInvitationNotice(): void {
  const { t } = useTranslation("dashboard");
  const invalid = useInvalidInvitation();
  const free = useToast() === null;

  useEffect(() => {
    if (!invalid || !free || !takeInvalidInvitation()) return;
    showToast({ variant: "error", message: t("invitationInvalid"), placement: "bottom-end" });
  }, [invalid, free, t]);
}

/**
 * /dashboard/dashboard (spec 02-01; dashboard-shell design D3, D9;
 * ui-design.md §元件樹). A composition layer inside the signed-in shell: the
 * system role comes from features/auth, the task-role state and the blocked
 * explanation from features/app-shell, and features/dashboard decides and
 * draws the one layout. From top to bottom: the header, the blocked
 * explanation, the layout area (Q4).
 *
 * A system role outside the contract draws nothing and only replaces the
 * location with the sign-in page; it does not sign out (clarification sa-7).
 * The guards already send such a session there (design D11); this branch is
 * the page's own line of defence.
 */
export function DashboardPage() {
  const { t } = useTranslation("dashboard");
  const session = useSessionState();
  const taskRoleState = useTaskRoleSource();
  const [retryFocus, setRetryFocus] = useState<RetryFocus>("idle");
  useInvalidInvitationNotice();

  const systemRole = session.data?.kind === "signedIn" ? session.data.user.role : "";
  // Only a platform member whose task-role answer is "none anywhere" asks for card A's two cells.
  const askEntryAccess =
    systemRole === "user" &&
    taskRoleState.status === "ready" &&
    taskRoleState.answer.heldRoles.size === 0;
  const entryAccess = useDashboardEntryAccess(
    session.data?.kind === "signedIn" ? session.data.user.id : undefined,
    askEntryAccess,
  );
  const view = resolveDashboardView(systemRole, taskRoleState, entryAccess);
  const documentTitle = t("documentTitle", { ns: "common", page: t("pageName") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  // Runs after the layout area's own mount effects, so a mount that was meant
  // to take focus has already done so when the flag moves on.
  useEffect(() => {
    if (retryFocus === "settled" && view !== "loading") {
      setRetryFocus("idle");
    }
  }, [retryFocus, view]);

  // The guard draws the page only once the session is known; nothing to judge before that.
  if (session.data === undefined) {
    return null;
  }
  if (view === "invalidRole") {
    return <Navigate to={LOGIN_PATH} replace />;
  }

  const focusOnMount = retryFocus !== "idle";
  const retryRead =
    taskRoleState.status === "error"
      ? taskRoleState.retry
      : entryAccess.status === "error"
        ? entryAccess.retry
        : undefined;
  const retry =
    retryRead === undefined
      ? undefined
      : () => {
          setRetryFocus("pending");
          void Promise.resolve(retryRead()).finally(() => {
            setRetryFocus((now) => (now === "pending" ? "settled" : now));
          });
        };
  const traceId = taskRoleState.status === "error" ? (taskRoleState.traceId ?? null) : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)">
      <DashboardHeader />
      <BlockedNotice />
      <LayoutArea view={view} focusOnMount={focusOnMount} onRetry={retry} traceId={traceId} />
    </div>
  );
}

/** Props of {@link LayoutArea}. */
interface LayoutAreaProps {
  /** The layout to draw; never `invalidRole`, which the page handles itself. */
  view: Exclude<DashboardView, "invalidRole">;
  /** Whether the area's content takes focus when it mounts (design D9). */
  focusOnMount: boolean;
  /** Asks the task-role source again; present only in the error state. */
  onRetry: (() => void) | undefined;
  /** The failed task-role read's trace id, for the error state; null for none. */
  traceId: string | null;
}

/**
 * The one layout of the area (ui-design.md §元件樹). The three task-role
 * layouts have only the header in this change (maintainer 2026-11-28), so
 * they draw nothing here.
 */
function LayoutArea({ view, focusOnMount, onRetry, traceId }: LayoutAreaProps) {
  switch (view) {
    case "loading":
      return <DashboardSkeleton focusOnMount={focusOnMount} />;
    case "error":
      return (
        <DashboardLoadError
          focusOnMount={focusOnMount}
          traceId={traceId}
          onRetry={() => {
            onRetry?.();
          }}
        />
      );
    case "noTaskRole":
      return <ActionEntrySection focusOnMount={focusOnMount} />;
    case "noTaskRoleTwoCards":
      return <ActionEntrySection focusOnMount={focusOnMount} showLeaderCard={false} />;
    case "systemAdmin":
      return <PlatformUserStats />;
    case "projectLeader":
    case "reviewer":
    case "annotator":
      return null;
  }
}
