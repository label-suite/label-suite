import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { LeaderRulingPageData } from "@/api/generated/label-suite.schemas";
import { ReasonAudienceNote } from "@/components/ruling/reason-audience-note";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { countText } from "../annotation-workspace/numbers";
import { WorkspaceLoadError } from "../annotation-workspace/workspace-load-error";
import { BlockPager } from "./block-pager";
import { RulingUnit } from "./ruling-unit";
import { useLeaderRulings, type LeaderRulingsOptions } from "./use-leader-rulings";

/** Props of {@link LeaderRulingCard}. */
export type LeaderRulingCardProps = LeaderRulingsOptions;

/** Props of {@link RulingsHead}. */
interface RulingsHeadProps {
  /** The id of the title. */
  id: string;
  /** What the list says of itself; null before it was read. */
  page: Pick<LeaderRulingPageData, "itemCount" | "opening"> | null;
  /** The id of what says who will read the reasons; undefined where that is not said. */
  audienceId: string | undefined;
}

/** How much waits for him, why it does, and in a dry run who will read his reasons. */
function RulingsHead({ id, page, audienceId }: RulingsHeadProps) {
  const { t } = useTranslation("annotationWorkspace");
  const opening = page === null || page.opening === "none" ? null : page.opening;
  return (
    <>
      <h2 id={id} tabIndex={-1} className="heading-card text-foreground outline-none">
        {t("leader.rulings.title", { n: page === null ? "—" : countText(page.itemCount) })}
      </h2>
      {opening === null ? null : (
        <p
          data-testid="leader-ruling-subtitle"
          className="mt-(--space-xs) mb-2.5 text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
        >
          {t(`leader.rulings.${opening}`)}
        </p>
      )}
      {audienceId === undefined ? null : <ReasonAudienceNote id={audienceId} />}
    </>
  );
}

/** What stands for the units while they are read for the first time. */
function RulingsSkeleton() {
  const { t } = useTranslation("common");
  return (
    <div className="mt-(--space-sm) flex flex-col gap-(--space-sm)">
      <p role="status" className="sr-only">
        {t("annotation.loading")}
      </p>
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  );
}

/**
 * What nobody but the project leader can rule on (spec 03-03 §負責人裁定). It is
 * there as long as the task has no arbiter, also with nothing to rule on; when
 * there are some, only while a unit is left to him.
 */
export function LeaderRulingCard(props: LeaderRulingCardProps) {
  const { scope } = props;
  const { t } = useTranslation("annotationWorkspace");
  const card = useRef<HTMLDivElement>(null);
  const rulings = useLeaderRulings(props, card);
  const { page, size, isFailed, isBusy, retry, workspace, pages, openId } = rulings;
  const id = useId();
  // The head stays as it was while a page is read, or cannot be.
  const last = useRef<LeaderRulingPageData | null>(null);
  if (page !== null) last.current = page;
  const { opening, total, itemCount } = last.current ?? { opening: null, total: 0, itemCount: 0 };
  if (!isFailed && opening === "none" && total === 0) return null;
  // Who will read the reasons is said once, and only where there is one to write.
  const isTold = scope.runType === "dry_run" && itemCount > 0;
  const audienceId = isTold ? `${id}-audience` : undefined;
  return (
    <Card
      ref={card}
      role="region"
      aria-labelledby={id}
      aria-busy={isBusy}
      data-testid="leader-ruling-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <RulingsHead {...{ id, audienceId }} page={last.current} />
      {isFailed ? (
        <WorkspaceLoadError title={t("leader.rulings.error")} onRetry={retry} retrying={isBusy} />
      ) : null}
      {page === null && !isFailed ? <RulingsSkeleton /> : null}
      {page?.items.map((row, index) => (
        <RulingUnit
          key={row.unitId}
          {...{ workspace, scope, row, index, audienceId }}
          range={pages.range}
          isOpen={row.unitId === openId}
          outputTypes={page.outputTypes}
          itemNames={page.itemNames}
          onToggle={rulings.toggle}
          onConfirm={rulings.confirm}
          listReadAt={rulings.listReadAt}
          onGone={rulings.reread}
        />
      ))}
      <BlockPager block="rulings" {...{ pages, size }} />
    </Card>
  );
}
