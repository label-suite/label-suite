import type * as React from "react";
import { Inbox, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Props of {@link Empty}. shadcn/ui has no empty-state primitive, so this one
 * is hand-written from design/system/components/empty-state.md.
 */
export interface EmptyProps extends Omit<React.ComponentProps<"div">, "title"> {
  /** What is missing, e.g. "No data yet". The `page` size may leave it out. */
  title?: React.ReactNode;
  /** Why it is empty and what to do next (UXC-09 keeps first-use and filtered apart by copy). */
  description?: React.ReactNode;
  /** An optional next step, usually a Button. */
  action?: React.ReactNode;
  /** The Lucide icon; Inbox when omitted, none with null. The cell size draws no icon. */
  icon?: LucideIcon | null;
  /**
   * `panel` (the default) is the dashed box with an icon; `cell` sits inside a
   * table cell with no box and no icon (empty-state.md §變體 `.empty-state-cell`);
   * `page` fills a whole area with no box and no icon, and its title may be left out
   * (`.empty-state-page`).
   */
  size?: EmptySize;
}

/** The sizes {@link Empty} draws. */
export type EmptySize = "panel" | "cell" | "page";

/**
 * The empty state. The panel size is a dashed border around the Inbox icon, a
 * title, a description and an optional action (empty-state.md §變體
 * `.empty-state-panel`; icon chosen in Q19 UI-5). The cell size is the same
 * text without box or icon, at most 520px wide and centred, with a 20px bold
 * title (`.empty-state-cell`); a load error reuses it with its own title colour.
 * The page size is the same text without box or icon, with a 14px, 600 title
 * that may be omitted, padded 48px 24px.
 */
export function Empty({
  title,
  description,
  action,
  icon: Icon = Inbox,
  size = "panel",
  className,
  ...props
}: EmptyProps) {
  if (size === "page") {
    return (
      <div
        data-slot="empty"
        data-variant="page"
        className={cn("px-(--space-lg) py-(--space-2xl) text-center", className)}
        {...props}
      >
        {title === undefined ? null : (
          <p className="mb-1.5 text-(length:--text-caption) font-semibold text-foreground">
            {title}
          </p>
        )}
        <p className="text-(length:--text-meta) text-muted-foreground">{description}</p>
        {action === undefined ? null : <div className="mt-(--space-lg)">{action}</div>}
      </div>
    );
  }

  if (size === "cell") {
    return (
      <div
        data-slot="empty"
        data-variant="cell"
        className={cn(
          "mx-auto flex w-full max-w-[520px] flex-col items-center text-center",
          className,
        )}
        {...props}
      >
        {title === undefined ? null : (
          <p className="mb-(--space-sm) text-[20px] font-bold text-foreground">{title}</p>
        )}
        <p className="text-(length:--text-caption) text-muted-foreground">{description}</p>
        {action === undefined ? null : <div className="mt-(--space-md)">{action}</div>}
      </div>
    );
  }

  return (
    <div
      data-slot="empty"
      data-variant="panel"
      className={cn(
        "flex flex-col items-center gap-(--space-sm) rounded-lg border border-dashed border-border bg-surface-subtle p-(--space-lg) text-center",
        className,
      )}
      {...props}
    >
      {Icon === null ? null : <Icon aria-hidden="true" className="size-10 text-muted-foreground" />}
      {title === undefined ? null : (
        <p className="text-(length:--text-caption) font-semibold text-foreground">{title}</p>
      )}
      {description === undefined ? null : (
        <p className="text-(length:--text-caption) text-muted-foreground">{description}</p>
      )}
      {action === undefined ? null : <div className="mt-(--space-sm)">{action}</div>}
    </div>
  );
}

/**
 * The compact empty state: one line of text in a dashed box, no icon and no
 * title (empty-state.md §變體 `.empty-state-compact`), for a small area such
 * as a side panel with nothing in it.
 */
export function EmptyCompact({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="empty"
      data-variant="compact"
      className={cn(
        "rounded-md border border-dashed border-border bg-surface-subtle p-3.5 text-center text-(length:--text-meta) text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
