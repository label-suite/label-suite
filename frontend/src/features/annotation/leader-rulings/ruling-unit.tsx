import { ChevronRight } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { LeaderRulingListData } from "@/api/generated/label-suite.schemas";
import { Skeleton } from "@/components/ui/skeleton";
import type { ApiRange } from "@/lib/use-page-params";
import { cn } from "@/lib/utils";

import type { OutputType } from "../annotation-workspace/answering/answer-blocks";
import { personName } from "../annotation-workspace/exception/exception-rules";
import { countText } from "../annotation-workspace/numbers";
import { WorkspaceLoadError } from "../annotation-workspace/workspace-load-error";
import { failureOf } from "../read-failure";
import { useUnitRead, type LeaderScope } from "./leader-reads";
import { RulingContent, type OpenRuling } from "./ruling-content";
import {
  readRuling,
  restartRuling,
  rulingKey,
  type KeptRuling,
  type RulingStart,
} from "./unsaved-leader-rulings";
import { useKept } from "./use-kept-ruling";

/** Props of {@link RulingUnit}. */
export interface RulingUnitProps {
  /** The key of the tab, the task and the stage. */
  workspace: string;
  scope: LeaderScope;
  row: LeaderRulingListData;
  /** Where the row stands. */
  index: number;
  range: ApiRange;
  isOpen: boolean;
  outputTypes: readonly OutputType[];
  itemNames: readonly string[];
  /** The id of what says who will read the reasons; undefined where nobody does. */
  audienceId: string | undefined;
  onToggle: (unitId: string) => void;
  /** 「確認裁定」 was pressed; it is given what to do with the first item that keeps the ruling. */
  onConfirm: (unitId: string, content: OpenRuling, onBlocked: (item: number) => void) => void;
  /** When the list that has the unit was read. */
  listReadAt: number;
  /** The platform has no such unit for him any more. */
  onGone: (unitId: string) => void;
}

/** How many items he has chosen for; a reason alone is no choice. */
const chosenOf = (kept: KeptRuling | null): number =>
  kept?.rulings.made.filter((each) => each !== undefined && each.choice !== null).length ?? 0;

/** Props of {@link UnitBody}. */
interface UnitBodyProps extends Omit<RulingUnitProps, "isOpen" | "onToggle" | "index" | "range"> {
  /** What the unit is called. */
  start: Pick<RulingStart, "sampleId" | "annotator" | "place">;
}

/** The open unit: it is read when it opens, and let go of when it closes. */
function UnitBody(props: UnitBodyProps) {
  const { workspace, scope, row, start, onGone, onConfirm } = props;
  const { outputTypes, itemNames, audienceId, listReadAt } = props;
  const { unitId } = row;
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const read = useUnitRead(scope, unitId);
  const key = rulingKey(workspace, unitId);
  const failure = read.isError && !read.isFetching ? failureOf(read.error) : null;
  const isGone = failure === "notFound";
  // Not an error of the unit, as long as the list may not know it yet.
  const isLeaving = isGone && listReadAt <= read.errorUpdatedAt;
  const latest = useRef({ start, onGone });
  latest.current = { start, onGone };
  const isReloading = useRef(false);

  const reading = read.isError ? undefined : read.data;
  // A copy of before is replaced by what is being read; only that is taken for his.
  const fresh = read.isFetching ? undefined : reading;
  useEffect(() => {
    const revision = fresh?.unit.reviewRevision;
    if (fresh === undefined || revision === null || revision === undefined) return;
    const by = { ...latest.current.start, revision, readAt: fresh.readAt };
    if (isReloading.current) restartRuling(key, unitId, by);
    else readRuling(key, unitId, by);
    isReloading.current = false;
  }, [fresh, key, unitId]);
  useEffect(() => {
    if (isGone) latest.current.onGone(unitId);
  }, [isGone, unitId]);

  if (failure !== null && failure !== "pending" && !isLeaving)
    return (
      <WorkspaceLoadError
        title={t("leader.rulings.unitError")}
        onRetry={() => void read.refetch()}
        retrying={read.isFetching}
      />
    );
  if (reading === undefined)
    return (
      <div className="mt-(--space-sm) flex flex-col gap-(--space-sm)">
        <p role="status" className="sr-only">
          {t("annotation.loading", { ns: "common" })}
        </p>
        <Skeleton className="h-24" />
        <Skeleton className="h-16" />
      </div>
    );
  return (
    <RulingContent
      unitKey={key}
      {...{ reading, outputTypes, itemNames, audienceId }}
      onConfirm={(content, onBlocked) => {
        onConfirm(unitId, content, onBlocked);
      }}
      isReloading={isReloading.current && read.isFetching}
      onReload={() => {
        isReloading.current = true;
        void read.refetch();
      }}
    />
  );
}

/**
 * One unit that waits for his ruling (spec 03-03 §負責人裁定 第 14 條): a line
 * with whose it is and how much is in dispute, which opens. Open, it has the
 * reviewer, the question and every item; each name and the question stand once.
 */
export function RulingUnit(props: RulingUnitProps) {
  const { workspace, row, index, range, isOpen, onToggle } = props;
  const { t } = useTranslation("annotationWorkspace");
  const { unitId, sampleId, annotator, reviewer, itemCount } = row;
  const { kept } = useKept(rulingKey(workspace, unitId));
  const chosen = chosenOf(kept);
  const id = useId();
  const count = "text-(length:--text-label) font-normal whitespace-nowrap text-muted-foreground";
  return (
    <div
      role={isOpen ? "group" : undefined}
      aria-labelledby={isOpen ? id : undefined}
      data-testid={isOpen ? "leader-ruling-open" : "leader-ruling-closed"}
      className="min-w-0 border-t border-border py-(--space-md)"
    >
      <h3 className="min-w-0 text-(length:--text-caption) font-semibold text-foreground">
        <button
          type="button"
          aria-expanded={isOpen}
          data-ruling-unit={unitId}
          onClick={() => {
            onToggle(unitId);
          }}
          className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-(--radius-sm) text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-4 flex-none text-muted-foreground transition-transform duration-(--dur-fast) motion-reduce:transition-none",
              isOpen && "rotate-90",
            )}
          />
          <span id={id} className="min-w-0 [overflow-wrap:anywhere]">
            {t("review.unit", { sample: sampleId, annotator: personName(annotator, t) })}
          </span>
          <span className="ml-auto flex flex-wrap justify-end gap-x-(--space-sm)">
            {chosen === 0 || isOpen ? null : (
              <span className={count}>{t("leader.rulings.chosen", { n: countText(chosen) })}</span>
            )}
            <span className={count}>{t("leader.rulings.count", { n: countText(itemCount) })}</span>
          </span>
        </button>
      </h3>
      {isOpen ? (
        <>
          <p
            data-testid="leader-ruling-reviewer"
            className="mt-1.5 text-(length:--text-label) leading-(--leading-body-zh) [overflow-wrap:anywhere] text-muted-foreground"
          >
            {t("leader.rulings.reviewer", { name: personName(reviewer, t) })}
          </p>
          <UnitBody {...props} start={{ sampleId, annotator, place: { range, index } }} />
        </>
      ) : null}
    </div>
  );
}
