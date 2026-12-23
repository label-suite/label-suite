import type { MouseEvent, Ref } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { AnnotationWorkspaceItemData } from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

import { POSITION_MARK } from "./dimensions";
import { countText } from "./numbers";

type Status = AnnotationWorkspaceItemData["status"];

/** The number's colours. A state that is more than 「待標記」 keeps its own on the current row. */
const MARKS: Readonly<Record<Status, string>> = {
  submitted: "border-cta bg-cta text-card",
  saved: "border-warning-border bg-warning-bg text-warning",
  pending: "border-border bg-background text-muted-foreground",
};
const CURRENT_MARK = "border-ring bg-ring text-card";

const STATUS_TEXT: Readonly<Record<Status, string>> = {
  submitted: "text-cta",
  saved: "text-warning",
  pending: "text-muted-foreground",
};

const CURRENT_ROW =
  "border-[color-mix(in_srgb,var(--ring)_20%,transparent)] bg-accent hover:bg-accent";

/** Props of {@link SampleRow}. */
export interface SampleRowProps {
  /** The row as the server gives it. */
  row: AnnotationWorkspaceItemData;
  /** It is the item in the address. */
  current: boolean;
  /** The list's one stop of the Tab key. */
  tabStop: boolean;
  /** The address of this item. */
  href: string;
  /** Moves to this item without leaving the page. */
  onPick: (datasetItemId: string) => void;
  /** The link, for the list that moves the focus and scrolls. */
  ref?: Ref<HTMLAnchorElement>;
}

/** A click that asks the browser for a new tab, a new window or a download. */
function asksTheBrowser(event: MouseEvent): boolean {
  return event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
}

/**
 * One item of the left column (annotation-workspace-open ui-design §左欄): its
 * place, at most two lines of its summary, how many turns and speakers a
 * dialogue has, and its state in words. Without a summary its place stands in
 * for it; nothing says why.
 */
export function SampleRow({ row, current, tabStop, href, onPick, ref }: SampleRowProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const position = countText(row.position);
  const tags = [
    { name: "turns", count: row.turnCount },
    { name: "speakers", count: row.speakerCount },
  ] as const;
  const status =
    row.status === "pending"
      ? t("samples.pending")
      : t(`annotation.status.${row.status}`, { ns: "common" });

  return (
    <Link
      ref={ref}
      to={href}
      replace
      data-testid="ws-sample-item"
      data-status={row.status}
      data-dataset-item-id={row.datasetItemId}
      aria-current={current ? "true" : undefined}
      tabIndex={tabStop ? 0 : -1}
      onClick={(event) => {
        if (asksTheBrowser(event)) return;
        event.preventDefault();
        if (!current) onPick(row.datasetItemId);
      }}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-(--radius-md) border border-transparent px-3 py-2.5 text-left text-foreground no-underline outline-none hover:bg-background focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
        current && CURRENT_ROW,
      )}
    >
      <span
        data-testid="ws-sample-position"
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full border text-(length:--text-label) font-bold",
          POSITION_MARK[position.length > 2 ? "wide" : "round"],
          current && row.status === "pending" ? CURRENT_MARK : MARKS[row.status],
        )}
      >
        {position}
      </span>
      <span className="min-w-0 flex-1">
        <span
          data-testid="ws-sample-summary"
          title={row.summary ?? undefined}
          className="line-clamp-2 text-(length:--text-label) leading-normal [overflow-wrap:anywhere] text-foreground"
        >
          {row.summary ?? position}
        </span>
        {tags.map(({ name, count }) =>
          count === null ? null : (
            <span
              key={name}
              data-testid="ws-sample-tag"
              className="mt-0.5 mr-(--space-xs) inline-block rounded-(--radius-sm) border border-border bg-background px-1.5 text-(length:--text-label) leading-normal text-muted-foreground"
            >
              {t(count === 1 ? `samples.${name}One` : `samples.${name}`, {
                total: countText(count),
              })}
            </span>
          ),
        )}
        <span
          data-testid="ws-sample-status"
          className={cn(
            "mt-[3px] block text-(length:--text-label) font-semibold tracking-wide uppercase",
            STATUS_TEXT[row.status],
          )}
        >
          {status}
        </span>
      </span>
    </Link>
  );
}
