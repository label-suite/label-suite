import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { getGetTaskSettingsDetailQueryOptions } from "@/api/generated/label-suite";
import type { TaskMemberData, TaskMemberPageData } from "@/api/generated/label-suite.schemas";
import { ListPagination } from "@/components/list-pagination";
import { Card } from "@/components/ui/card";
import type { ToastNotice } from "@/components/ui/toast";
import type { PageParams } from "@/lib/use-page-params";

import { MemberActionDialog } from "./member-action-dialog";
import {
  memberActionCopy,
  type MemberActionCopy,
  type MemberDialogAction,
} from "./member-action-copy";
import { MemberListTable } from "./member-list-table";
import { memberDisplayName, memberRowIds } from "./member-row-access";
import type { MemberActionResult, MemberActions } from "./use-member-actions";
import type { MemberListParams } from "./use-member-list-params";

/** Props of {@link MemberListPanel}. */
export interface MemberListPanelProps {
  /** The task. */
  taskId: string;
  /** The page of the list. */
  members: TaskMemberPageData;
  /** True while another page is on its way. */
  paging: boolean;
  /** The URL's page and page size. */
  pages: MemberListParams;
  /** `viewer.canManageMembers`. */
  canManageMembers: boolean;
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

/** Props of the flow hooks: the panel's own. */
type FlowProps = Pick<MemberListPanelProps, "taskId" | "actions" | "notify" | "onAccessLoss">;

/** Reports an action's result for `row`: a notice, or the page's lost-permission handling. */
type Report = (result: MemberActionResult, row: TaskMemberData) => void;

/** The notice for an action's result, worded by code alone. */
function useMemberReport({
  notify,
  onAccessLoss,
}: Pick<FlowProps, "notify" | "onAccessLoss">): Report {
  const { t } = useTranslation("taskDetail");
  return (result, row) => {
    if (!result.ok && result.outcome.place === "page") {
      onAccessLoss();
      return;
    }
    notify(
      result.ok
        ? { variant: "success", message: t("members.notices.updated"), placement: "bottom-end" }
        : {
            variant: result.outcome.variant,
            message: t(result.outcome.key, {
              role: t(`taskRole.${row.taskRole}`, { ns: "common" }),
            }),
            placement: "bottom-end",
          },
    );
  };
}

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
 * holds no work and is asked about by its title alone; a membership's impact
 * is checked first, with the stored minimum annotators when it warns about
 * them. A failed check is reported and asks nothing.
 */
function useImpactQuestion({ taskId, actions }: FlowProps, report: Report) {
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
      const copy = memberActionCopy({ ...names, impact: NO_IMPACT, minAnnotators: 0 });
      return { row, action, copy: { ...copy, body: [] }, trigger };
    }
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
 * row's other button, or to the list's title when the row went away; after
 * 「取消」 it goes back to the button that asked. A check still out when the
 * list changes its page is dropped: nobody would see whose dialog opens. A
 * refusal it answers with is told all the same, and an open dialog stays.
 */
function useMemberRowFlow(props: FlowProps, { page, limit }: PageParams, headingId: string) {
  const report = useMemberReport(props);
  const question = useImpactQuestion(props, report);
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
  }, [page, limit]);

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
    setPending(mine);
    const result = await props.actions.setStatus(row.id, "active");
    endPending(mine);
    report(result, row);
  };

  const confirm = async (open: OpenDialog) => {
    setConfirming(true);
    const result =
      open.action === "disable"
        ? await props.actions.setStatus(open.row.id, "disabled")
        : await props.actions.remove(open.row);
    setConfirming(false);
    const after = open.action === "remove" ? headingId : memberRowIds(open.row.id).remove;
    focusAfter.current = result.ok ? after : open.trigger;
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

/** An impact with nothing affected, for an invitation, which holds no work. */
const NO_IMPACT = {
  openAnnotations: 0,
  pendingReviews: 0,
  annotatorShortfall: false,
  reviewerShortfall: false,
};

/**
 * 「目前成員清單」 (ui-design §元件樹 MemberListPanel; spec task-members 「成員
 * 管理分頁由上而下是加入成員、目前成員清單與審核指派」「停用與移除前先試算影響並
 * 二次確認」): the title and subtitle, the eight-column table, the pagination
 * writing `mm_page` and `mm_limit`, and the confirmation of 「停用」 and
 * 「移除」.
 */
export function MemberListPanel(props: MemberListPanelProps) {
  const { members, paging, pages, canManageMembers } = props;
  const { t } = useTranslation("taskDetail");
  const titleId = useId();
  const flow = useMemberRowFlow(props, pages.params, titleId);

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
      <div className="min-w-0 overflow-hidden rounded-md border border-border">
        <MemberListTable
          rows={members.items}
          busy={paging}
          canManageMembers={canManageMembers}
          pending={flow.pending}
          onRemove={flow.onRemove}
          onToggle={flow.onToggle}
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
