import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";
import { sessionSignal } from "@/lib/session-signal";

import type { MemberActionResult } from "./use-member-actions";

/**
 * Reports an action's result for `row`, or for the role somebody was added or
 * invited as: a notice, or the page's
 * lost-permission handling. `done` is the sentence of a success, left out for
 * the general one. False when the person who acted has gone, so nothing is told.
 */
export type MemberReport = (
  result: MemberActionResult,
  row: Pick<TaskMemberData, "taskRole">,
  done?: string,
) => boolean;

/** Call it as an action starts; it returns how to tell that action's result. */
export type StartMemberReport = () => MemberReport;

/** Props of {@link useMemberReport}. */
export interface MemberReportOptions {
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** An action found the permission gone. */
  onAccessLoss: () => void;
}

/**
 * The notice for an action's result, worded by code alone. An answer that comes
 * after a sign-out or a change of account is told to nobody: the shell's notice
 * outlives the page, and the next person in this browser tab would read it.
 */
export function useMemberReport({ notify, onAccessLoss }: MemberReportOptions): StartMemberReport {
  const { t } = useTranslation("taskDetail");
  const queryClient = useQueryClient();

  const tell: (...told: Parameters<MemberReport>) => void = (
    result,
    row,
    done = "members.notices.updated",
  ) => {
    if (!result.ok && result.outcome.place === "page") {
      onAccessLoss();
      return;
    }
    notify(
      result.ok
        ? { variant: "success", message: t(done), placement: "bottom-end" }
        : {
            variant: result.outcome.variant,
            message: t(result.outcome.key, {
              role: t(`taskRole.${row.taskRole}`, { ns: "common" }),
            }),
            placement: "bottom-end",
          },
    );
  };

  return () => {
    const session = sessionSignal(queryClient);
    return (...told) => {
      if (session.aborted) return false;
      tell(...told);
      return true;
    };
  };
}
