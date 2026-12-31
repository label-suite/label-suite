import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { FinalExceptionData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { EmptyCompact } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { EXCEPTION_POOL_ID, exceptionHref } from "@/lib/annotation-address";
import { formatLocalDateTime } from "@/lib/date";
import { usePageParams } from "@/lib/use-page-params";

import { asksTheBrowser } from "../annotation-workspace/asks-the-browser";
import { personName } from "../annotation-workspace/exception/exception-rules";
import { countText } from "../annotation-workspace/numbers";
import { useAskForTitle } from "../annotation-workspace/use-workspace-attention";
import { WorkspaceLoadError } from "../annotation-workspace/workspace-load-error";
import { BlockPager } from "./block-pager";
import { usePoolRead, type LeaderScope, type PoolPage } from "./leader-reads";
import { useAnchorArrival } from "./use-anchor-arrival";
import { useLeaderBlock } from "./use-leader-block";

const PAGES = { prefix: "ap_pool_" } as const;

/** Props of {@link Resolve}. */
interface ResolveProps {
  /** What the task and the stage are. */
  scope: LeaderScope;
  /** The exception it leads to. */
  row: FinalExceptionData;
}

/** 「進入處置」, or why he cannot yet: his own annotation of the item comes first. */
function Resolve({ scope, row }: ResolveProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { sampleId: sample, annotator, exceptionId, isBlocked } = row;
  const unit = t("review.unit", { sample, annotator: personName(annotator, t) });
  const named = { "aria-label": t("leader.pool.resolveNamed", { unit }) };
  const askForTitle = useAskForTitle();
  const to = exceptionHref({ ...scope, exceptionId });
  if (!isBlocked)
    return (
      <Button asChild size="xs" variant="neutral-outline">
        <Link
          data-testid="fep-resolve-link"
          to={to}
          onClick={(event) => {
            // Opened beside this page, it takes nobody anywhere.
            if (!asksTheBrowser(event)) askForTitle(to);
          }}
          {...named}
        >
          {t("leader.pool.resolve")}
        </Link>
      </Button>
    );
  return (
    <span className="flex items-center gap-(--space-sm) max-md:flex-col max-md:items-start">
      <Button
        type="button"
        size="xs"
        variant="neutral-outline"
        aria-disabled
        aria-describedby={id}
        {...named}
      >
        {t("leader.pool.resolve")}
      </Button>
      <span
        id={id}
        className="min-w-37.5 text-(length:--text-label) leading-(--leading-body-zh) whitespace-normal text-muted-foreground"
      >
        {t("exception.ownFirst")}
      </span>
    </span>
  );
}

const CELL = "px-3.5 py-3";
const COLUMNS = [
  "sample",
  "annotator",
  "reviewer",
  "outputType",
  "source",
  "enteredAt",
  "actions",
] as const;

/** Props of {@link PoolTable}. */
interface PoolTableProps {
  /** What the task and the stage are. */
  scope: LeaderScope;
  /** The rows, with what their output types are called. */
  page: PoolPage;
}

/** One row for each exception. On a phone the way in stands under the sample, where nothing hides it. */
function PoolTable({ scope, page }: PoolTableProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const sourceOf = ({ ruledAs, arbiter }: FinalExceptionData) =>
    ruledAs === "arbiter" ? arbiter && personName(arbiter, t) : t(`leader.source.${ruledAs}`);
  const reasonOf = ({ isBlocked, reason }: FinalExceptionData) => {
    if (isBlocked || reason === null) return t("leader.pool.hidden");
    return reason.trim() === "" ? t("ruling.noReason", { ns: "common" }) : reason;
  };
  return (
    <DataTable aria-label={t("leader.pool.table")} className="text-(length:--text-meta)">
      <DataTableHeader>
        <DataTableRow>
          {COLUMNS.map((column) => (
            <DataTableHead
              key={column}
              className={`${CELL}${column === "actions" ? " max-md:hidden" : ""}`}
            >
              {t(`leader.pool.${column}`)}
            </DataTableHead>
          ))}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {page.items.map((row) => (
          <DataTableRow key={row.exceptionId} data-testid="fep-row">
            <DataTableCell className={CELL}>
              {row.sampleId}
              <div className="mt-1.5 md:hidden">
                <Resolve {...{ scope, row }} />
              </div>
            </DataTableCell>
            <DataTableCell className={CELL}>{personName(row.annotator, t)}</DataTableCell>
            <DataTableCell className={CELL}>{personName(row.reviewer, t)}</DataTableCell>
            <DataTableCell className={CELL}>
              {page.names.get(row.outputType) ?? row.outputType}
            </DataTableCell>
            <DataTableCell
              className={`${CELL} min-w-60 [overflow-wrap:anywhere] whitespace-pre-line`}
            >
              {t("leader.pool.from", { source: sourceOf(row), reason: reasonOf(row) })}
            </DataTableCell>
            <DataTableCell className={CELL}>{formatLocalDateTime(row.enteredAt)}</DataTableCell>
            <DataTableCell className={`${CELL} max-md:hidden`}>
              <Resolve {...{ scope, row }} />
            </DataTableCell>
          </DataTableRow>
        ))}
      </DataTableBody>
    </DataTable>
  );
}

/** Props of {@link FinalExceptionCard}. */
export interface FinalExceptionCardProps {
  /** What the task and the stage are. */
  scope: LeaderScope;
  /** What stands above the card was drawn, so a place on the page stays where it is. */
  isAboveReady?: boolean;
  /** The address must stay as it is for now. */
  isHeld?: boolean;
  /** The task or the role may be gone: the page finds out. */
  onAccessLoss: () => void;
}

/**
 * The pool of final exceptions (spec 03-03 §最終例外池): what was ruled 「兩者皆非」
 * and is not settled. It is always there, also when nothing is left, because that
 * it is empty can be seen nowhere else.
 */
export function FinalExceptionCard({
  scope,
  isAboveReady = true,
  isHeld,
  onAccessLoss,
}: FinalExceptionCardProps) {
  const { t, i18n } = useTranslation(["annotationWorkspace", "common"]);
  const pages = usePageParams(PAGES);
  const read = usePoolRead(scope, i18n.language, pages.range);
  const { page, size, isFailed, isBusy, retry } = useLeaderBlock(read, {
    pages,
    isHeld,
    onAccessLoss,
  });
  const title = useRef<HTMLHeadingElement>(null);
  useAnchorArrival(EXCEPTION_POOL_ID, isAboveReady && (page !== null || isFailed), title);
  const pager = <BlockPager block="pool" {...{ pages, size }} />;
  return (
    <Card
      id={EXCEPTION_POOL_ID}
      role="region"
      aria-labelledby={`${EXCEPTION_POOL_ID}-title`}
      aria-busy={isBusy}
      data-testid="final-exception-card"
      className="min-w-0 scroll-mt-(--space-lg) gap-(--space-sm) p-(--space-lg)"
    >
      <h2
        ref={title}
        id={`${EXCEPTION_POOL_ID}-title`}
        tabIndex={-1}
        className="heading-card text-foreground outline-none"
      >
        {t("leader.pool.title", { n: size === null ? "—" : countText(size.total) })}
      </h2>
      <p
        data-testid="final-exception-subtitle"
        className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
      >
        {t("leader.pool.note")}
      </p>
      {isFailed ? (
        <WorkspaceLoadError title={t("leader.pool.error")} onRetry={retry} retrying={isBusy} />
      ) : null}
      {page === null && !isFailed ? (
        <>
          <p role="status" className="sr-only">
            {t("annotation.loading", { ns: "common" })}
          </p>
          <Skeleton className="h-24" />
        </>
      ) : null}
      {page !== null && page.total === 0 && !isFailed ? (
        <EmptyCompact data-testid="final-exception-empty">{t("leader.pool.empty")}</EmptyCompact>
      ) : null}
      {page === null || page.items.length === 0 ? null : (
        <div className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
          <PoolTable {...{ scope, page }} />
          {pager}
        </div>
      )}
      {page === null ? pager : null}
    </Card>
  );
}
