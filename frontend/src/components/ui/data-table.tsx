import type * as React from "react";

import { cn } from "@/lib/utils";

/*
 * Data Table (design/system data-table.md): the list table of
 * `shared/list-page.css`. Cells never wrap; the outer container scrolls
 * sideways instead, so it is required. That container is a named region with
 * `tabIndex=0`, so the keyboard can scroll it (G-27). Header cells are
 * `scope="col"`. Row hover and empty rows stay with the page;
 * sorting is in components/list-controls.
 */

/** Props of {@link DataTable}. */
export interface DataTableProps extends Omit<React.ComponentProps<"table">, "aria-label"> {
  /** The table's accessible name; the scroll region gets the same name. Ignored when `labelledBy` is given. */
  label?: string;
  /** The id of a visible heading that names the table and the scroll region (`aria-labelledby`). */
  labelledBy?: string;
  /** New rows are on the way: the old rows stay and the table reports `aria-busy`. */
  busy?: boolean;
  /**
   * Columns can be sorted from the head (components/list-controls): the whole
   * head row, plain heads too, is 42px high in 13px text as it is written.
   */
  sortable?: boolean;
  /** Extra classes for the scroll container. */
  containerClassName?: string;
}

/** The scroll container and the table. */
function DataTable({
  label,
  labelledBy,
  busy = false,
  sortable = false,
  className,
  containerClassName,
  ...props
}: DataTableProps) {
  return (
    <div
      data-slot="data-table"
      role="region"
      aria-label={labelledBy === undefined ? label : undefined}
      aria-labelledby={labelledBy}
      tabIndex={0}
      className={cn(
        "overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        containerClassName,
      )}
    >
      <table
        aria-label={labelledBy === undefined ? label : undefined}
        aria-labelledby={labelledBy}
        aria-busy={busy ? true : undefined}
        className={cn(
          "w-full min-w-160 border-collapse text-left text-(length:--text-caption) whitespace-nowrap",
          sortable &&
            "[&_th]:h-10.5 [&_th]:bg-surface-subtle [&_th]:py-1 [&_th]:text-(length:--text-meta) [&_th]:tracking-normal [&_th]:normal-case",
          className,
        )}
        {...props}
      />
    </div>
  );
}

/** The header row group, on the subtle surface. */
function DataTableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="data-table-header"
      className={cn("bg-surface-subtle", className)}
      {...props}
    />
  );
}

/** The body row group; its rows are tinted on hover. */
function DataTableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="data-table-body"
      className={cn("[&>tr:hover]:bg-surface-subtle", className)}
      {...props}
    />
  );
}

/** One row, divided from the next by the muted border. */
function DataTableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="data-table-row"
      className={cn(
        "border-b border-muted transition-colors duration-(--dur-fast) last:border-b-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

/** A column header: 11px uppercase muted text, `scope="col"` unless given. */
function DataTableHead({ className, scope = "col", ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="data-table-head"
      scope={scope}
      className={cn(
        "border-b border-border px-5 py-3 text-[11px] font-semibold tracking-[0.05em] whitespace-nowrap text-muted-foreground uppercase",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link DataTableCell}. */
export interface DataTableCellProps extends React.ComponentProps<"td"> {
  /** Secondary text (Email, dates): the muted text colour. */
  muted?: boolean;
}

/** A body cell, vertically centred. */
function DataTableCell({ className, muted = false, ...props }: DataTableCellProps) {
  return (
    <td
      data-slot="data-table-cell"
      className={cn(
        "px-5 py-3.5 align-middle",
        muted ? "text-muted-foreground" : "text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { DataTable, DataTableBody, DataTableCell, DataTableHead, DataTableHeader, DataTableRow };
