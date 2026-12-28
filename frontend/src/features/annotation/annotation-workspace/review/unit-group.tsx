import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import type {
  ReviewWorkspaceSampleData,
  ReviewWorkspaceUnitData,
} from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

import { POSITION_MARK } from "../dimensions";
import { countText } from "../numbers";
import { annotatorName, baseName } from "./unit-name";

type State = ReviewWorkspaceUnitData["state"];

const STATE_TEXT: Readonly<Record<State, string>> = {
  pending: "text-muted-foreground",
  disputed: "text-error",
  finalized: "text-success",
};

/** Props of {@link UnitRow}. */
interface UnitRowProps {
  /** The unit as the platform gives it. */
  unit: ReviewWorkspaceUnitData;
  /** It is the unit in the address. */
  isCurrent: boolean;
  /** The list's one stop of the Tab key. */
  isTabStop: boolean;
  /** Moves to this unit without leaving the page. */
  onPick: (unitId: string) => void;
  /** The button, for the list that moves the focus and scrolls. */
  ref: Ref<HTMLButtonElement>;
}

/**
 * One unit: its place, its annotator and its state. The item is named in the
 * header above, and for a screen reader in the row, too. One of an item he has
 * to annotate first is there and says so, and a press does nothing.
 */
function UnitRow({ unit, isCurrent, isTabStop, onPick, ref }: UnitRowProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const { unitId, annotator, state, blocked, sample } = unit;
  const position = countText(unit.position);
  const who = annotatorName(annotator, t);
  const reason = t("annotation.ownAnnotationFirst", { ns: "common" });
  const name = t("review.row.name", {
    sample: sample.sampleId,
    annotator: who,
    state: t(`review.state.${state}`),
  });
  return (
    <button
      ref={ref}
      type="button"
      data-testid="ws-unit-item"
      data-state={state}
      data-unit-id={unitId}
      aria-label={blocked ? t("review.row.blocked", { name, reason }) : name}
      aria-current={isCurrent ? "true" : undefined}
      aria-disabled={blocked ? true : undefined}
      tabIndex={isTabStop ? 0 : -1}
      onClick={() => {
        if (!blocked && !isCurrent) onPick(unitId);
      }}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-(--radius-md) border border-transparent px-3 py-2.5 text-left text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
        blocked ? "cursor-not-allowed" : "cursor-pointer hover:bg-background",
        isCurrent &&
          "border-[color-mix(in_srgb,var(--ring)_20%,transparent)] bg-accent hover:bg-accent",
      )}
    >
      <span
        data-testid="ws-sample-position"
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full border text-(length:--text-label) font-bold",
          POSITION_MARK[position.length > 2 ? "wide" : "round"],
          isCurrent
            ? "border-ring bg-ring text-card"
            : "border-border bg-background text-muted-foreground",
          blocked && "opacity-50",
        )}
      >
        {position}
      </span>
      <span className="min-w-0 flex-1 text-(length:--text-label)">
        <span className="flex min-w-0 items-center gap-(--space-xs) font-semibold">
          <span data-testid="ws-unit-annotator" title={who} className="truncate">
            {baseName(annotator, t)}
          </span>
          {/* The code tells two of one name, or two deleted accounts, apart: only the name is ever cut. */}
          {annotator.code === null ? null : (
            <span data-testid="ws-unit-code" className="shrink-0">{`#${annotator.code}`}</span>
          )}
        </span>
        <span
          data-testid="ws-unit-state"
          className={cn("mt-[3px] block font-semibold tracking-wide uppercase", STATE_TEXT[state])}
        >
          {t(`review.state.${state}`)}
        </span>
        {blocked ? (
          <span
            data-testid="ws-unit-blocked"
            className="mt-0.5 block leading-normal text-muted-foreground"
          >
            {reason}
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** The item the units below are about: what it is called, how many annotators, and its summary once. */
function GroupHeader({
  sample,
  isCurrent,
}: {
  sample: ReviewWorkspaceSampleData;
  isCurrent: boolean;
}) {
  const { t } = useTranslation("annotationWorkspace");
  const { sampleId, summary, turnCount, speakerCount } = sample;
  const annotators = useAnnotatorCount(sample);
  const tags = [
    { name: "turns", count: turnCount },
    { name: "speakers", count: speakerCount },
  ] as const;
  return (
    <div className="px-3 pt-0.5 pb-1.5 text-(length:--text-label) text-muted-foreground">
      <div className="flex min-w-0 items-baseline justify-between gap-(--space-sm)">
        <span
          data-testid="ws-unit-group-id"
          title={sampleId}
          className={cn("truncate font-bold", isCurrent ? "text-primary" : "text-foreground")}
        >
          {sampleId}
        </span>
        <span data-testid="ws-unit-group-count" className="shrink-0">
          {annotators}
        </span>
      </div>
      <p
        data-testid="ws-unit-group-summary"
        title={summary ?? undefined}
        className="mt-0.5 line-clamp-2 leading-normal [overflow-wrap:anywhere]"
      >
        {summary ?? sampleId}
      </p>
      {tags.map(({ name, count }) =>
        count === null ? null : (
          <span
            key={name}
            data-testid="ws-sample-tag"
            className="mt-0.5 mr-(--space-xs) inline-block rounded-(--radius-sm) border border-border bg-background px-1.5 leading-normal"
          >
            {t(count === 1 ? `samples.${name}One` : `samples.${name}`, {
              total: countText(count),
            })}
          </span>
        ),
      )}
    </div>
  );
}

/** How many annotators the column has of an item; it never says how many are still to submit. */
function useAnnotatorCount({ unitCount }: ReviewWorkspaceSampleData): string {
  const { t } = useTranslation("annotationWorkspace");
  return t(unitCount === 1 ? "review.group.countOne" : "review.group.count", {
    n: countText(unitCount),
  });
}

/** Props of {@link UnitGroup}. */
export interface UnitGroupProps {
  /** The loaded units of one item, in order; there is at least one. */
  units: readonly [ReviewWorkspaceUnitData, ...ReviewWorkspaceUnitData[]];
  /** The unit in the address. */
  current: string;
  /** The unit that is the list's stop of the Tab key. */
  tabStop: string | undefined;
  /** Moves to a unit without leaving the page. */
  onPick: (unitId: string) => void;
  /** Registers the button of a unit. */
  rowRef: (unitId: string) => Ref<HTMLButtonElement>;
}

/**
 * The units of one item under its header (spec 04-02 §左欄依樣本分組). The one
 * with the current unit has a line at its left and says so, besides the colour
 * of its name.
 */
export function UnitGroup({ units, current, tabStop, onPick, rowRef }: UnitGroupProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { sample } = units[0];
  const count = useAnnotatorCount(sample);
  const isCurrent = units.some(({ unitId }) => unitId === current);
  return (
    <div
      role="group"
      data-testid="ws-unit-group"
      aria-label={t("review.group.name", { sample: sample.sampleId, count })}
      aria-current={isCurrent ? "true" : undefined}
      className={cn(
        "border-border pb-(--space-sm) not-first:border-t not-first:pt-(--space-sm)",
        // Not a border and not a box of its own: the rows are placed from the list's top.
        isCurrent && "shadow-[inset_3px_0_0_var(--ring)]",
      )}
    >
      <GroupHeader sample={sample} isCurrent={isCurrent} />
      <ul className="flex flex-col gap-0.5">
        {units.map((unit) => (
          <li key={unit.unitId}>
            <UnitRow
              ref={rowRef(unit.unitId)}
              unit={unit}
              isCurrent={unit.unitId === current}
              isTabStop={unit.unitId === tabStop}
              onPick={onPick}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
