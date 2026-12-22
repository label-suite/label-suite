import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { TaskTrialRoundData } from "@/api/generated/label-suite.schemas";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { formatLocalDate } from "@/lib/date";

/** Props of {@link TrialRoundTable}. */
export interface TrialRoundTableProps {
  /** Every round of the task, earlier cycles included, oldest first. */
  rounds: readonly TaskTrialRoundData[];
  /** The key of the sentence shown while there is no round. */
  emptyKey: string;
}

/** The seven columns, in order. */
const COLUMNS = ["round", "items", "annotators", "iaa", "std", "result", "completed"] as const;

/** The result word of a finished round's IAA; none of them is a verdict (ui-design W6). */
const RESULTS = {
  pending: "computing",
  failed: "computationFailed",
  uncomputable: "undetermined",
  computed: "undetermined",
} as const satisfies Record<NonNullable<TaskTrialRoundData["iaaStatus"]>, string>;

/*
 * The prototype's `.round-table`, not the list table's look: no fill in the
 * header, no hover, and the lines on the cells, so the last row has one too.
 */
const ROW = "border-b-0";
const PADDING = "py-(--space-sm) pr-3 pl-0";
const HEAD = `${PADDING} text-(length:--text-label) tracking-normal normal-case`;
const CELL = `${PADDING} border-b border-border text-(length:--text-meta)`;

/** Props of {@link RoundRow}. */
interface RoundRowProps {
  /** The round. */
  round: TaskTrialRoundData;
}

/** One round: what it drew, how far its IAA is and when it ended. */
function RoundRow({ round }: RoundRowProps) {
  const { t } = useTranslation("taskDetail");
  const { iaaStatus, completedAt } = round;
  const empty = t("overview.metrics.empty");
  const result = iaaStatus === null ? "inProgress" : RESULTS[iaaStatus];

  return (
    <DataTableRow data-testid="trial-round-row" className={ROW}>
      <DataTableCell className={CELL}>{`R${String(round.roundNo)}`}</DataTableCell>
      <DataTableCell className={CELL}>{round.itemCount}</DataTableCell>
      <DataTableCell className={CELL}>{round.annotatorsPerItem}</DataTableCell>
      <DataTableCell className={CELL}>
        {iaaStatus === "uncomputable" ? t("overview.metrics.notComputable") : empty}
      </DataTableCell>
      <DataTableCell className={CELL}>{empty}</DataTableCell>
      <DataTableCell className={CELL}>
        <span data-testid="trial-round-result" className="font-bold text-primary">
          {t(`overview.rounds.results.${result}`)}
        </span>
      </DataTableCell>
      <DataTableCell className={CELL}>
        {completedAt === null ? null : formatLocalDate(completedAt)}
      </DataTableCell>
    </DataTableRow>
  );
}

/**
 * The trial round history (ui-design §元件樹 TrialRoundTable, §回合表; spec
 * 03-03 §概覽 第 23–30 條): its title and description, then one row per round,
 * the running one included. Without a round it says so in one sentence and
 * draws no table. The table scrolls inside its own box when it does not fit.
 */
export function TrialRoundTable({ rounds, emptyKey }: TrialRoundTableProps) {
  const { t } = useTranslation("taskDetail");
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-(--space-sm)">
      <div>
        <h3 id={headingId} className="text-(length:--text-caption) font-bold text-foreground">
          {t("overview.rounds.title")}
        </h3>
        <p className="text-(length:--text-meta) text-muted-foreground">
          {t("overview.rounds.description")}
        </p>
      </div>
      {rounds.length === 0 ? (
        <p className="text-(length:--text-meta) text-muted-foreground">{t(emptyKey)}</p>
      ) : (
        <DataTable
          labelledBy={headingId}
          data-testid="trial-round-table"
          className="min-w-140 tabular-nums"
        >
          <DataTableHeader className="bg-transparent">
            <DataTableRow className={ROW}>
              {COLUMNS.map((column) => (
                <DataTableHead key={column} className={HEAD}>
                  {t(`overview.rounds.columns.${column}`)}
                </DataTableHead>
              ))}
            </DataTableRow>
          </DataTableHeader>
          <DataTableBody className="[&>tr:hover]:bg-transparent">
            {rounds.map((round) => (
              <RoundRow key={`${String(round.cycleNo)}-${String(round.roundNo)}`} round={round} />
            ))}
          </DataTableBody>
        </DataTable>
      )}
    </section>
  );
}
