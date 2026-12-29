import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { getGetTaskSettingsDetailQueryOptions } from "@/api/generated/label-suite";
import type { TaskMemberData, TaskMemberPageData } from "@/api/generated/label-suite.schemas";
import { ListPagination } from "@/components/list-pagination";
import { Card } from "@/components/ui/card";
import type { ToastNotice } from "@/components/ui/toast";
import { sortValue } from "@/lib/list-sort";

import { MemberActionDialog } from "./member-action-dialog";
import {
  invitationRemovalCopy,
  memberActionCopy,
  type MemberActionCopy,
  type MemberDialogAction,
} from "./member-action-copy";
import { MEMBER_CHANGED_KEY } from "./member-errors";
import { MemberListSorting } from "./member-list-sorting";
import { MemberListTable } from "./member-list-table";
import { memberDisplayName, memberRowIds } from "./member-row-access";
import { useInvitationResend } from "./use-invitation-resend";
import type { MemberActionResult, MemberActions } from "./use-member-actions";
import type { MemberListParams } from "./use-member-list-params";
import { useMemberReport, type StartMemberReport } from "./use-member-report";

/** Props of {@link MemberListPanel}. */
export interface MemberListPanelProps {
  /** The task. */
  taskId: string;
  /** The page of the list. */
  members: TaskMemberPageData;
  /** True while another page or order is on its way. */
  paging: boolean;
  /** The URL's page, page size and order. */
  pages: MemberListParams;
  /** `viewer.canManageMembers`. */
  canManageMembers: boolean;
  /** Whether the platform can send mail (the overview read). */
  invitationAvailable: boolean;
  /** The member actions. */
  actions: MemberActions;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** An action found the permission gone. */
  onAccessLoss: () => void;
}

/** The confirmation that is open. */
interface OpenDialog {
  /** The row it is about. */
  row: TaskMemberData;
  /** Disable or remove. */
  action: MemberDialogAction;
  /** What it says. */
  copy: MemberActionCopy;
  /** The button that opened it, where focus returns on 「取消」. */
  trigger: string;
}

/** The row and button waiting for an answer. */
type Pending = { rowId: string; button: "remove" | "toggle" } | null;

/** What the flow hooks take of the panel's props. */
type FlowProps = Pick<MemberListPanelProps, "taskId" | "actions">;

const IMPACT_FAILED: MemberActionResult = {
  ok: false,
  outcome: {
    place: "toast",
    key: "members.notices.impactFailed",
    variant: "error",
    refresh: false,
  },
};

/**
 * Builds the confirmation for disabling or removing `row`: an invitation
 * holds no work and has a sentence of its own; a membership's impact
 * is checked first, with the stored minimum annotators when it warns about
 * them. A failed check is reported and asks nothing.
 */
function useImpactQuestion({ taskId, actions }: FlowProps, startReport: StartMemberReport) {
  const { t } = useTranslation("taskDetail");
  const queryClient = useQueryClient();

  const minAnnotators = async (): Promise<number | null> => {
    try {
      const options = getGetTaskSettingsDetailQueryOptions(encodeURIComponent(taskId));
      return (await queryClient.query(options)).data.sampling.minAnnotators;
    } catch {
      return null;
    }
  };

  return async (
    row: TaskMemberData,
    action: MemberDialogAction,
    trigger: string,
  ): Promise<OpenDialog | null> => {
    const names = {
      action,
      role: row.taskRole,
      name: memberDisplayName(row, (code) => t("members.list.deletedUser", { code })),
      roleName: t(`taskRole.${row.taskRole}`, { ns: "common" }),
    };
    if (row.kind === "invitation") {
      const copy = invitationRemovalCopy({
        email: names.name,
        roleName: names.roleName,
        roleInSentence: t(`members.dialog.invitationRole.${row.taskRole}`),
      });
      return { row, action, copy, trigger };
    }
    const report = startReport();
    const checked = await actions.checkImpact(row.id);
    const min = checked.ok && checked.impact.annotatorShortfall ? await minAnnotators() : 0;
    if (!checked.ok || min === null) {
      report(checked.ok ? IMPACT_FAILED : checked, row);
      return null;
    }
    const copy = memberActionCopy({ ...names, impact: checked.impact, minAnnotators: min });
    return { row, action, copy, trigger };
  };
}

/**
 * The row actions' flow (ui-design §成員操作的狀態): 「啟用」 goes straight out;
 * 「停用」 and 「移除」 first check the impact (the button loading, no dialog
 * until it answers), then ask. After a confirmed action focus goes to the
 * row's other button, or to the list's title when the row went away or was
 * found changed on removal; after
 * 「取消」 it goes back to the button that asked. A check still out when the
 * list changes its page or its order is dropped: nobody would see whose dialog opens. A
 * refusal it answers with is told all the same, and an open dialog stays.
 */
function useMemberRowFlow(
  props: FlowProps,
  startReport: StartMemberReport,
  shown: string,
  headingId: string,
) {
  const question = useImpactQuestion(props, startReport);
  const [pending, setPending] = useState<Pending>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [confirming, setConfirming] = useState(false);
  const focusAfter = useRef<string | null>(null);
  const checking = useRef<Pending>(null);

  /** Ends `mine` alone: another row may have begun to wait since. */
  const endPending = (mine: Pending) => {
    setPending((current) => (current === mine ? null : current));
  };

  useEffect(() => {
    const dropped = checking.current;
    if (dropped === null) return;
    checking.current = null;
    setPending((current) => (current === dropped ? null : current));
  }, [shown]);

  const ask = async (
    row: TaskMemberData,
    action: MemberDialogAction,
    button: "remove" | "toggle",
  ) => {
    const ids = memberRowIds(row.id);
    const mine = { rowId: row.id, button };
    checking.current = mine;
    setPending(mine);
    const next = await question(row, action, button === "remove" ? ids.remove : ids.toggle);
    if (checking.current !== mine) return;
    checking.current = null;
    endPending(mine);
    setDialog(next);
  };

  const enable = async (row: TaskMemberData) => {
    const mine = { rowId: row.id, button: "toggle" } as const;
    const report = startReport();
    setPending(mine);
    const result = await props.actions.setStatus(row.id, "active");
    endPending(mine);
    report(result, row);
  };

  const confirm = async (open: OpenDialog) => {
    const report = startReport();
    setConfirming(true);
    const result =
      open.action === "disable"
        ? await props.actions.setStatus(open.row.id, "disabled")
        : await props.actions.remove(open.row);
    setConfirming(false);
    const after = open.action === "remove" ? headingId : memberRowIds(open.row.id).remove;
    // Somebody else changed the row meanwhile, so its button may be gone by the next read.
    const changed = !result.ok && result.outcome.key === MEMBER_CHANGED_KEY;
    const done = result.ok || (changed && open.action === "remove");
    focusAfter.current = done ? after : open.trigger;
    setDialog(null);
    report(result, open.row);
  };

  return {
    pending,
    dialog,
    confirming,
    onRemove: (row: TaskMemberData) => void ask(row, "remove", "remove"),
    onToggle: (row: TaskMemberData) =>
      void (row.status === "disabled" ? enable(row) : ask(row, "disable", "toggle")),
    onCancel: () => {
      focusAfter.current = dialog?.trigger ?? null;
      setDialog(null);
    },
    onConfirm: () => {
      if (dialog !== null) void confirm(dialog);
    },
    onClosed: () => {
      const id = focusAfter.current;
      focusAfter.current = null;
      if (id !== null) document.getElementById(id)?.focus();
    },
  };
}

/**
 * 「目前成員清單」 (ui-design §元件樹 MemberListPanel; spec task-members 「成員
 * 管理分頁由上而下是加入成員、成員清單與審核指派」「停用與移除前先試算影響並
 * 二次確認」; spec task-invitations 「重寄邀請的畫面」): the title and subtitle, the
 * eight-column table, sorted from its heads or on a phone from the button
 * above it, the pagination writing `mm_page` and `mm_limit`, the
 * confirmation of 「停用」 and 「移除」, and 「重寄邀請」, which asks nothing.
 */
export function MemberListPanel(props: MemberListPanelProps) {
  const { members, paging, pages, canManageMembers, invitationAvailable } = props;
  const { t } = useTranslation("taskDetail");
  const titleId = useId();
  const startReport = useMemberReport(props);
  // Which rows are shown: another page or order drops a check that is still out.
  const shown = [pages.params.page, pages.params.limit, sortValue(pages.sort)].join(" ");
  const flow = useMemberRowFlow(props, startReport, shown, titleId);
  const { resending, onResend } = useInvitationResend({
    resend: props.actions.resend,
    startReport,
    headingId: titleId,
  });

  return (
    <Card
      role="region"
      aria-labelledby={titleId}
      className="min-w-0 gap-(--space-md) px-(--space-lg)"
    >
      <div className="flex flex-col gap-(--space-xs)">
        <h2 id={titleId} tabIndex={-1} className="heading-card text-foreground outline-none">
          {t("members.list.title")}
        </h2>
        <p className="text-(length:--text-meta) text-muted-foreground">
          {t("members.list.subtitle")}
        </p>
      </div>
      <MemberListSorting sort={pages.sort} onSort={pages.setSort}>
        <div className="min-w-0 overflow-hidden rounded-md border border-border">
          <MemberListTable
            rows={members.items}
            busy={paging}
            canManageMembers={canManageMembers}
            invitationAvailable={invitationAvailable}
            pending={flow.pending}
            resending={resending}
            onRemove={flow.onRemove}
            onToggle={flow.onToggle}
            onResend={onResend}
          />
          <ListPagination
            total={members.total}
            page={pages.params.page}
            pageCount={Math.max(1, Math.ceil(members.total / pages.params.limit))}
            limit={pages.params.limit}
            onPageChange={pages.setPage}
            onLimitChange={pages.setLimit}
            labels={{
              navigation: t("members.pagination.label"),
              previous: t("members.pagination.previous"),
              next: t("members.pagination.next"),
              pageSize: t("members.pagination.pageSize"),
            }}
            showPageSizeLabel
            formatInfo={({ total, page, pageCount }) =>
              t("members.pagination.info", { total, page, pages: pageCount })
            }
            formatPageSizeOption={(size) => t("members.pagination.pageSizeOption", { size })}
          />
        </div>
      </MemberListSorting>
      <MemberActionDialog
        copy={flow.dialog?.copy ?? null}
        confirming={flow.confirming}
        onCancel={flow.onCancel}
        onConfirm={flow.onConfirm}
        onClosed={flow.onClosed}
      />
    </Card>
  );
}
