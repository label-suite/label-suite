import type * as React from "react";
import { useLayoutEffect, useRef, type FocusEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

/*
 * Pagination (design/system pagination.md): a navigation landmark with the
 * summary (total, current page, page size) on the left and previous, page
 * numbers and next on the right; on a phone the two groups wrap into rows.
 * At most five page numbers are shown, with an ellipsis for the gaps
 * (components-showcase.html:1182). The page numbers are computed here once,
 * not by each list page. The current page is solid primary with the CTA
 * foreground (G-12); every button has a focus ring (G-05). Focus stays on the
 * pressed button; when the first or last page disables it, the current page
 * takes the focus.
 */

/** One slot of the page-number row: a page number or a gap. */
export type PageItem = number | "ellipsis";

/** How many page numbers the row shows at most. */
const MAX_NUMBERS = 5;

/**
 * The page numbers to show for `page` of `pageCount`: all of them up to five;
 * otherwise the first, the last, and the pages around the current one, with
 * an ellipsis for each gap, never more than five numbers.
 *
 * @param page The current page, 1-based.
 * @param pageCount How many pages there are; at least 1.
 */
export function pageItems(page: number, pageCount: number): PageItem[] {
  if (pageCount <= MAX_NUMBERS) {
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }
  if (page <= 3) {
    return [1, 2, 3, 4, "ellipsis", pageCount];
  }
  if (page >= pageCount - 2) {
    return [1, "ellipsis", pageCount - 3, pageCount - 2, pageCount - 1, pageCount];
  }
  return [1, "ellipsis", page - 1, page, page + 1, "ellipsis", pageCount];
}

/** Props of {@link Pagination}. */
export interface PaginationProps extends React.ComponentProps<"nav"> {
  /** The landmark's accessible name, e.g. 「分頁」. */
  "aria-label": string;
}

/** The pagination bar: a named navigation landmark under the table. */
function Pagination({ className, ...props }: PaginationProps) {
  return (
    <nav
      data-slot="pagination"
      className={cn(
        "flex flex-wrap items-center justify-between gap-(--space-md) border-t border-border px-(--space-lg) py-(--space-md)",
        className,
      )}
      {...props}
    />
  );
}

/** The left group: the summary text and the page-size select. */
function PaginationInfo({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="pagination-info"
      className={cn(
        "flex flex-wrap items-center gap-(--space-md) text-(length:--text-meta) text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

const pageButtonClasses =
  "inline-flex size-8 cursor-pointer items-center justify-center rounded-md border border-border bg-card text-(length:--text-meta) text-foreground transition-colors duration-(--dur-fast) outline-none motion-reduce:transition-none hover:border-ring hover:bg-accent hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:bg-control-disabled disabled:text-muted-foreground aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground [&_svg]:size-3.5";

/** Props of {@link PaginationControls}. */
export interface PaginationControlsProps {
  /** The current page, 1-based. */
  page: number;
  /** How many pages there are; anything below 1 counts as 1. */
  pageCount: number;
  /** Asks for another page; never called with the current one. */
  onPageChange: (page: number) => void;
  /** Accessible name of the previous-page button. */
  previousLabel: string;
  /** Accessible name of the next-page button. */
  nextLabel: string;
  /** Extra classes for the group. */
  className?: string;
}

/** Previous or next, pressed while it had the focus. */
interface PressedStep {
  /** The button. */
  button: HTMLButtonElement;
  /** The page it asked for. */
  target: number;
}

/**
 * Hands the focus of a pressed previous or next button to the current page
 * once the page it asked for has disabled it, unless the user went elsewhere
 * meanwhile. A disabled button loses the focus to the page's body, where a
 * keyboard user would start over (list-page-stays-mounted system-design
 * §捲動與焦點).
 */
function useFocusAfterStep(page: number, pages: number) {
  const group = useRef<HTMLDivElement>(null);
  const pressed = useRef<PressedStep | null>(null);

  useLayoutEffect(() => {
    if (pressed.current === null) return;
    const { button, target } = pressed.current;
    if (target !== page || !button.disabled) return;
    pressed.current = null;
    const { activeElement } = document;
    if (activeElement !== button && activeElement !== document.body) return;
    group.current
      ?.querySelector<HTMLElement>("[aria-current='page']")
      ?.focus({ preventScroll: true });
  }, [page, pages]);

  return {
    group,
    notePress: (button: HTMLButtonElement, target: number) => {
      pressed.current = document.activeElement === button ? { button, target } : null;
    },
    /** The user left the button; being disabled does not count as leaving. */
    onBlur: (event: FocusEvent<HTMLButtonElement>) => {
      if (!event.currentTarget.disabled) pressed.current = null;
    },
  };
}

/** The right group: previous, the page numbers with gaps, next. */
function PaginationControls({
  page,
  pageCount,
  onPageChange,
  previousLabel,
  nextLabel,
  className,
}: PaginationControlsProps) {
  const pages = Math.max(1, pageCount);
  const { group, notePress, onBlur } = useFocusAfterStep(page, pages);
  const go = (target: number) => {
    if (target !== page && target >= 1 && target <= pages) onPageChange(target);
  };

  return (
    <div
      ref={group}
      data-slot="pagination-controls"
      className={cn("flex items-center gap-(--space-xs)", className)}
    >
      <button
        type="button"
        aria-label={previousLabel}
        disabled={page <= 1}
        className={pageButtonClasses}
        onBlur={onBlur}
        onClick={(event) => {
          notePress(event.currentTarget, page - 1);
          go(page - 1);
        }}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      {pageItems(page, pages).map((item, index) =>
        item === "ellipsis" ? (
          // Two gaps can appear; their position in the row keeps the keys apart.
          <span
            key={`ellipsis-${String(index)}`}
            aria-hidden="true"
            className="inline-flex w-6 justify-center text-(length:--text-meta) text-muted-foreground"
          >
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            aria-current={item === page ? "page" : undefined}
            className={pageButtonClasses}
            onClick={() => {
              go(item);
            }}
          >
            {item}
          </button>
        ),
      )}
      <button
        type="button"
        aria-label={nextLabel}
        disabled={page >= pages}
        className={pageButtonClasses}
        onBlur={onBlur}
        onClick={(event) => {
          notePress(event.currentTarget, page + 1);
          go(page + 1);
        }}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}

export { Pagination, PaginationControls, PaginationInfo };
