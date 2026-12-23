import { useTranslation } from "react-i18next";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import type { MemberActionResult } from "./use-member-actions";

/**
 * Reports an action's result for `row`: a notice, or the page's
 * lost-permission handling. `done` is the sentence of a success, left out for
 * the general one.
 */
export type MemberReport = (result: MemberActionResult, row: TaskMemberData, done?: string) => void;

/** Props of {@link useMemberReport}. */
export interface MemberReportOptions {
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** An action found the permission gone. */
  onAccessLoss: () => void;
}

/** The notice for an action's result, worded by code alone. */
export function useMemberReport({ notify, onAccessLoss }: MemberReportOptions): MemberReport {
  const { t } = useTranslation("taskDetail");
  return (result, row, done = "members.notices.updated") => {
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
}
