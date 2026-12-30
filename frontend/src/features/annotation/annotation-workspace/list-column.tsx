import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { WorkspaceLoadError } from "./workspace-load-error";
import type { PartFailed } from "./workspace-model";

/** Props of {@link ListColumn}. */
export interface ListColumnProps {
  /** What the column is called; 「標記清單」 when it is left out. */
  title?: string;
  /** Whether the rows are there, or why not. */
  queue: { kind: "loading" } | PartFailed | { kind: "rows" };
  /** How many there are, in words; null while it is not known. */
  count: string | null;
  /** What stands there before the first rows. */
  skeleton: ReactNode;
  /** The rows; they are only drawn once they are there. */
  children: ReactNode;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * The frame of the left column (annotation-workspace-open ui-design
 * §左欄; annotation-review-unit ui-design §左欄): its title, the count, and the
 * rows or why there are none. What a row is, is its caller's.
 */
export function ListColumn(props: ListColumnProps) {
  const { queue, count, skeleton, children, className } = props;
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();

  return (
    <nav
      aria-labelledby={title}
      data-testid="ws-sample-column"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden border-r border-border bg-card",
        className,
      )}
    >
      <div
        data-testid="ws-sample-header"
        className="flex shrink-0 items-center justify-between gap-(--space-sm) border-b border-border p-(--space-md)"
      >
        <h2
          id={title}
          data-testid="ws-sample-title"
          className="text-(length:--text-label) font-bold tracking-wide text-muted-foreground uppercase"
        >
          {props.title ?? t("samples.title")}
        </h2>
        {count === null ? null : (
          <span
            data-testid="ws-sample-count"
            className="text-(length:--text-label) text-muted-foreground"
          >
            {count}
          </span>
        )}
      </div>
      {queue.kind === "loading" ? skeleton : null}
      {queue.kind === "failed" ? (
        <div className="p-(--space-md)">
          <WorkspaceLoadError
            title={t("samples.loadError")}
            onRetry={queue.retry}
            retrying={queue.retrying}
          />
        </div>
      ) : null}
      {queue.kind === "rows" ? children : null}
    </nav>
  );
}
