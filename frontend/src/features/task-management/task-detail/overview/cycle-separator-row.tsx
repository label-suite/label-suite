import { useTranslation } from "react-i18next";

import type { TaskRunCycleData } from "@/api/generated/label-suite.schemas";
import { DataTableHead, DataTableRow } from "@/components/ui/data-table";

/** Props of {@link CycleSeparatorRow}. */
export interface CycleSeparatorRowProps {
  /** The cycle its row group holds. */
  cycle: Pick<TaskRunCycleData, "cycleNo" | "closeReason" | "rejectionReason">;
  /** Whether the task is still in its trials, so an open cycle is under way. */
  running: boolean;
  /** How many columns the table has. */
  columns: number;
}

/**
 * The row over a cycle's rounds (ui-design §回合表的分隔列; spec 03-03 §概覽 第
 * 26、27 條): which cycle it is and whether it is under way or was sent back,
 * and why. The reason is a person's own text and is drawn as text alone. It
 * keeps to the left of the scroll box, no wider than what is visible, so a
 * long one wraps instead of widening the table or scrolling away.
 */
export function CycleSeparatorRow({ cycle, running, columns }: CycleSeparatorRowProps) {
  const { t } = useTranslation("taskDetail");
  const { cycleNo: n, closeReason, rejectionReason: reason } = cycle;

  const text = () => {
    if (closeReason === "returned_to_draft") {
      return reason === null || reason === ""
        ? t("overview.rounds.cycles.sentBackPlain", { n })
        : t("overview.rounds.cycles.sentBack", { n, reason });
    }
    const open = closeReason === null && running;
    return t(`overview.rounds.cycles.${open ? "inProgress" : "ended"}`, { n });
  };

  return (
    <DataTableRow data-testid="trial-cycle-separator" className="border-b-0">
      <DataTableHead
        scope="rowgroup"
        colSpan={columns}
        className="pt-3.5 pr-3 pb-(--space-sm) pl-0 text-(length:--text-meta) font-bold tracking-normal whitespace-normal text-foreground normal-case"
      >
        <span className="sticky left-0 inline-block max-w-[100cqi] wrap-anywhere">{text()}</span>
      </DataTableHead>
    </DataTableRow>
  );
}
