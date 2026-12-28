/**
 * The member actions and what each one reads again (task-members-settings
 * design D7, D11, D13; ui-design §資料來源, §成員操作的狀態): add, invite,
 * send an invitation again, disable or enable, remove, and the impact check that writes nothing. Every
 * action that succeeds invalidates the member overview, the task-role summary
 * and the task read (the front end cannot tell whether the row was the
 * caller's own); adding, disabling, enabling and removing a membership also
 * invalidate the review roster, the settings (whose `revision` moved) and the
 * task overview (its publishing conditions count active members), and
 * adding invalidates the search. A refusal is sorted by code alone
 * ({@link memberErrorOutcome}); one that says the list changed reads it again.
 */
import { useQueryClient, type QueryKey } from "@tanstack/react-query";

import {
  getGetTaskMemberOverviewQueryKey,
  getGetTaskMemberSearchQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getGetTaskReviewRosterQueryKey,
  getGetTaskRoleSummaryQueryKey,
  getGetTaskSettingsDetailQueryKey,
  getTaskMembershipImpact,
  useCreateTaskMemberInvitation,
  useCreateTaskMemberInvitationMail,
  useCreateTaskMembership,
  useDeleteTaskMemberInvitation,
  useDeleteTaskMembership,
  useUpdateTaskMembershipStatus,
} from "@/api/generated/label-suite";
import type {
  TaskMemberData,
  TaskMemberInvitationCreateTaskRole,
  TaskMembershipImpactData,
  TaskMembershipStatusUpdateStatus,
} from "@/api/generated/label-suite.schemas";

import { memberErrorOutcome, type MemberAction, type MemberErrorOutcome } from "./member-errors";

/** An action's result. */
export type MemberActionResult = { ok: true } | { ok: false; outcome: MemberErrorOutcome };

/** The impact check's result. */
export type MemberImpactResult =
  { ok: true; impact: TaskMembershipImpactData } | { ok: false; outcome: MemberErrorOutcome };

/** The member actions of one task. */
export interface MemberActions {
  /** Adds an account found by the search as `role`. */
  add: (userId: string, role: TaskMemberInvitationCreateTaskRole) => Promise<MemberActionResult>;
  /** Invites `email` as `role`; the mail goes out first. */
  invite: (email: string, role: TaskMemberInvitationCreateTaskRole) => Promise<MemberActionResult>;
  /** Sends one invitation again; the links of its earlier mails stop working. */
  resend: (invitationId: string) => Promise<MemberActionResult>;
  /** Disables or enables one membership. */
  setStatus: (
    membershipId: string,
    status: TaskMembershipStatusUpdateStatus,
  ) => Promise<MemberActionResult>;
  /** Removes a membership or withdraws an invitation, by the row's kind. */
  remove: (row: Pick<TaskMemberData, "kind" | "id">) => Promise<MemberActionResult>;
  /** Checks what disabling or removing one membership would leave behind. */
  checkImpact: (membershipId: string) => Promise<MemberImpactResult>;
}

/** Which reads an action invalidates once it succeeded. */
type Touched = "overview" | "search" | "roster" | "settings" | "conditions";

/** The member actions of `taskId`. */
export function useMemberActions(taskId: string): MemberActions {
  const queryClient = useQueryClient();
  const pathId = encodeURIComponent(taskId);
  const create = useCreateTaskMembership();
  const inviteMutation = useCreateTaskMemberInvitation();
  const resendMutation = useCreateTaskMemberInvitationMail();
  const status = useUpdateTaskMembershipStatus();
  const removeMembership = useDeleteTaskMembership();
  const removeInvitation = useDeleteTaskMemberInvitation();

  const keys: Readonly<Record<Touched, { queryKey: QueryKey; exact: boolean }>> = {
    overview: { queryKey: getGetTaskMemberOverviewQueryKey(pathId), exact: false },
    search: { queryKey: getGetTaskMemberSearchQueryKey(pathId), exact: false },
    roster: { queryKey: getGetTaskReviewRosterQueryKey(pathId), exact: true },
    settings: { queryKey: getGetTaskSettingsDetailQueryKey(pathId), exact: true },
    conditions: { queryKey: getGetTaskOverviewQueryKey(pathId), exact: true },
  };
  const invalidate = (touched: readonly Touched[]) => {
    for (const each of touched) void queryClient.invalidateQueries(keys[each]);
  };
  const succeeded = (touched: readonly Touched[]) => {
    invalidate(touched);
    void queryClient.invalidateQueries({ queryKey: getGetTaskRoleSummaryQueryKey(), exact: true });
    void queryClient.invalidateQueries({ queryKey: getGetTaskQueryKey(pathId), exact: true });
  };

  const run = async (
    action: MemberAction,
    touched: readonly Touched[],
    send: () => Promise<unknown>,
  ): Promise<MemberActionResult> => {
    try {
      await send();
      succeeded(touched);
      return { ok: true };
    } catch (error) {
      const outcome = memberErrorOutcome(action, error);
      if (outcome.refresh) invalidate(["overview", "search"]);
      return { ok: false, outcome };
    }
  };

  const membership: readonly Touched[] = ["overview", "roster", "settings", "conditions"];
  return {
    add: (userId, taskRole) =>
      run("add", ["overview", "search", "roster", "settings", "conditions"], () =>
        create.mutateAsync({ taskId: pathId, data: { userId, taskRole } }),
      ),
    invite: (email, taskRole) =>
      run("invite", ["overview"], () =>
        inviteMutation.mutateAsync({ taskId: pathId, data: { email, taskRole } }),
      ),
    resend: (invitationId) =>
      run("resend", ["overview"], () =>
        resendMutation.mutateAsync({ taskId: pathId, invitationId }),
      ),
    setStatus: (membershipId, next) =>
      run("status", membership, () =>
        status.mutateAsync({ taskId: pathId, membershipId, data: { status: next } }),
      ),
    remove: (row) =>
      row.kind === "invitation"
        ? run("remove", ["overview"], () =>
            removeInvitation.mutateAsync({ taskId: pathId, invitationId: row.id }),
          )
        : run("remove", membership, () =>
            removeMembership.mutateAsync({ taskId: pathId, membershipId: row.id }),
          ),
    checkImpact: async (membershipId) => {
      try {
        const answer = await getTaskMembershipImpact(pathId, membershipId);
        return { ok: true, impact: answer.data };
      } catch (error) {
        const outcome = memberErrorOutcome("impact", error);
        if (outcome.refresh) invalidate(["overview"]);
        return { ok: false, outcome };
      }
    },
  };
}
