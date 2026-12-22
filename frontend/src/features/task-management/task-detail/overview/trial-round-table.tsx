import { useId } from "react";
import { useTranslation } from "react-i18next";

import type {
  TaskOverviewData,
  TaskRunCycleData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { formatLocalDate } from "@/lib/date";
import { cn } from "@/lib/utils";

import {
  agreementLines,
  roundResult,
  type AgreementLine,
  type FigureText,
  type RoundResult,
} from "./agreement-text";
import { CycleSeparatorRow } from "./cycle-separator-row";

/** Props of {@link TrialRoundTable}. */
export interface TrialRoundTableProps {
  /** Every round of the task, earlier cycles included, oldest first. */
  rounds: readonly TaskTrialRoundData[];
  /** Every cycle, oldest first; says how each one ended. */
  cycles: readonly TaskRunCycleData[];
  /** The task's status: whether the open cycle is still in its trials. */
  status: TaskOverviewData["status"];
  /** The key of the sentence shown while there is no round. */
  emptyKey: string;
}

/** The seven columns, in order. */
const COLUMNS = ["round", "items", "annotators", "iaa", "std", "result", "completed"] as const;

/** Only a verdict has a colour of its own; the word says it too. */
const RESULT_TONES: Partial<Record<RoundResult, string>> = {
  passed: "text-success",
  failed: "text-error",
};

/*
 * The prototype's `.round-table`, not the list table's look: no fill in the
 * header, no hover, and the lines on the cells, so the last row has one too.
 */
const ROW = "border-b-0";
const PADDING = "py-(--space-sm) pr-3 pl-0";
const HEAD = `${PADDING} text-(length:--text-label) tracking-normal normal-case`;
const CELL = `${PADDING} border-b border-border align-top text-(length:--text-meta)`;

/** Props of {@link OutputCell}. */
interface OutputCellProps {
  /** The round's lines; null while it has no IAA. */
  lines: readonly AgreementLine[] | null;
  /** Which of a line's figures. */
  figure: "iaa" | "std";
}

/** One figure for the round, or one line per output type, in the same order in both columns. */
function OutputCell({ lines, figure }: OutputCellProps) {
  const { t } = useTranslation("taskDetail");
  const words = (text: FigureText) =>
    typeof text === "string" ? text : t(text.key, { ...text.values });
  const line = (each: AgreementLine) =>
    each.name === null || figure === "std"
      ? words(each[figure])
      : `${each.name} ${words(each[figure])}`;

  if (lines === null) {
    return <DataTableCell className={CELL}>{t("overview.metrics.empty")}</DataTableCell>;
  }
  return (
    <DataTableCell className={CELL}>
      {lines.length === 1
        ? lines.map(line)
        : lines.map((each) => (
            <div key={each.outputType} data-testid="round-output-line">
              {line(each)}
            </div>
          ))}
    </DataTableCell>
  );
}

/** Props of {@link RoundRow}. */
interface RoundRowProps {
  /** The round. */
  round: TaskTrialRoundData;
}

/** One round: what it drew, its IAA, its result and when it ended. */
function RoundRow({ round }: RoundRowProps) {
  const { t } = useTranslation("taskDetail");
  const { completedAt } = round;
  const result = roundResult(round);
  const lines = agreementLines(round);

  return (
    <DataTableRow data-testid="trial-round-row" className={ROW}>
      <DataTableCell className={CELL}>{`R${String(round.roundNo)}`}</DataTableCell>
      <DataTableCell className={CELL}>
        {t("overview.figure", { count: round.itemCount })}
      </DataTableCell>
      <DataTableCell className={CELL}>
        {t("overview.figure", { count: round.annotatorsPerItem })}
      </DataTableCell>
      <OutputCell lines={lines} figure="iaa" />
      <OutputCell lines={lines} figure="std" />
      <DataTableCell className={CELL}>
        <span
          data-testid="trial-round-result"
          className={cn("font-bold", RESULT_TONES[result] ?? "text-primary")}
        >
          {t(`overview.rounds.results.${result}`)}
        </span>
      </DataTableCell>
      <DataTableCell className={CELL}>
        {completedAt === null ? null : formatLocalDate(completedAt)}
      </DataTableCell>
    </DataTableRow>
  );
}

/** The rounds by cycle, in the order given. */
function byCycle(rounds: readonly TaskTrialRoundData[]): [number, TaskTrialRoundData[]][] {
  const groups = new Map<number, TaskTrialRoundData[]>();
  for (const round of rounds) {
    groups.set(round.cycleNo, [...(groups.get(round.cycleNo) ?? []), round]);
  }
  return [...groups];
}

/** The statuses in which the open cycle is still in its trials. */
const IN_TRIAL: readonly TaskOverviewData["status"][] = [
  "dry_run_in_progress",
  "waiting_iaa_confirmation",
];

/** One row group per cycle; each says which cycle it is once there is more than one. */
function CycleGroups({ rounds, cycles, status }: Omit<TrialRoundTableProps, "emptyKey">) {
  const groups = byCycle(rounds);
  return groups.map(([cycleNo, own]) => (
    <DataTableBody key={cycleNo} className="[&>tr:hover]:bg-transparent">
      {groups.length > 1 ? (
        <CycleSeparatorRow
          cycle={
            cycles.find((each) => each.cycleNo === cycleNo) ?? {
              cycleNo,
              closeReason: null,
              rejectionReason: null,
            }
          }
          running={IN_TRIAL.includes(status)}
          columns={COLUMNS.length}
        />
      ) : null}
      {own.map((round) => (
        <RoundRow key={round.roundNo} round={round} />
      ))}
    </DataTableBody>
  ));
}

/**
 * The trial round history (ui-design §元件樹 TrialRoundTable, §回合表; spec
 * 03-03 §概覽 第 23–30 條): its title and description, then one row per round,
 * the running one included, under a separator per cycle once the task was
 * sent back and started again. Without a round it says so in one sentence and
 * draws no table. The table scrolls inside its own box when it does not fit.
 */
export function TrialRoundTable({ rounds, cycles, status, emptyKey }: TrialRoundTableProps) {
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
          containerClassName="@container"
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
          <CycleGroups rounds={rounds} cycles={cycles} status={status} />
        </DataTable>
      )}
    </section>
  );
}
