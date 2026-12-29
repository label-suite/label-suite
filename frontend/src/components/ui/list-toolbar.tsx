import type * as React from "react";
import { ChevronDown, Search } from "lucide-react";

import { cn } from "@/lib/utils";

import { Input } from "./input";

/*
 * List Toolbar (design/system list-toolbar.md): the row above a list with a
 * search box, filter selects and actions. Below 768px the search box and the
 * selects stack at the content's width and the actions sit right-aligned
 * under them (user-management ui-design §斷點; maintainer 2026-12-04). The selects are
 * native, drawn with the Input outline (no shadcn Select, ui-design §元件樹);
 * their chevron is a Lucide icon, so it follows the theme without a colour
 * value in a data URI (G-02, G-04). A list whose filters are the buttons of
 * components/list-controls asks for another layout.
 */

/**
 * The rows a toolbar can be. `stacked`, when nothing is asked for: stacked on a
 * phone, one wrapping line from 768px. `filters`: filter buttons at the start,
 * the search box (260px at most) and the main button at the end; on a phone the
 * search box stands on a line of its own above them. What is in it takes the
 * row's height, 36px or 44px on a phone. `sort-only`: a row a phone alone has,
 * for a list with nothing but the sort button.
 */
const layoutClasses = {
  stacked: "flex flex-col items-stretch gap-(--space-sm) md:flex-row md:flex-wrap md:items-center",
  filters: cn(
    "flex flex-wrap items-center gap-(--space-sm)",
    "[&_[data-slot=input]]:h-11 [&_[data-slot=input]]:text-(length:--text-body) md:[&_[data-slot=input]]:h-9 md:[&_[data-slot=input]]:text-(length:--text-caption)",
    "[&_[data-slot=button]]:h-11 [&_[data-slot=button]]:px-3.5 md:[&_[data-slot=button]]:h-9",
    "[&>[data-slot=list-toolbar-search]]:order-first [&>[data-slot=list-toolbar-search]]:basis-full",
    "md:[&>[data-slot=list-toolbar-search]]:order-none md:[&>[data-slot=list-toolbar-search]]:ml-auto md:[&>[data-slot=list-toolbar-search]]:min-w-0 md:[&>[data-slot=list-toolbar-search]]:grow-0 md:[&>[data-slot=list-toolbar-search]]:basis-65",
    "[&>[data-slot=button]]:ml-auto md:[&>[data-slot=list-toolbar-search]~[data-slot=button]]:ml-0",
    "[&>[data-slot=list-toolbar-actions]]:ml-auto md:[&>[data-slot=list-toolbar-search]~[data-slot=list-toolbar-actions]]:ml-0",
  ),
  "sort-only": "flex flex-wrap items-center gap-(--space-sm) md:hidden",
} satisfies Record<"stacked" | "filters" | "sort-only", string>;

/** Props of {@link ListToolbar}. */
export interface ListToolbarProps extends React.ComponentProps<"div"> {
  /** Another row than the stacked one. */
  layout?: "filters" | "sort-only";
}

/** The toolbar row. */
function ListToolbar({ className, layout, ...props }: ListToolbarProps) {
  return (
    <div
      data-slot="list-toolbar"
      className={cn(layoutClasses[layout ?? "stacked"], className)}
      {...props}
    />
  );
}

/** Clears every filter at once; the list decides when it is there, what it clears and where the focus goes. */
function ListToolbarClear({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="list-toolbar-clear"
      className={cn(
        "h-11 cursor-pointer rounded-(--radius-md) px-(--space-sm) text-(length:--text-caption) whitespace-nowrap text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/45 md:h-9",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link ListToolbarSearch}. */
export interface ListToolbarSearchProps extends Omit<React.ComponentProps<"input">, "type"> {
  /** The search box's accessible name; it has no visible label. */
  "aria-label": string;
  /** Extra classes for the wrapper, e.g. a narrower width limit from 768px. */
  wrapperClassName?: string;
}

/** The search box with a leading search icon; 220–360px wide from 768px unless the page narrows it. */
function ListToolbarSearch({ className, wrapperClassName, ...props }: ListToolbarSearchProps) {
  return (
    <div
      data-slot="list-toolbar-search"
      className={cn("relative w-full md:max-w-90 md:min-w-55 md:flex-1", wrapperClassName)}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input type="search" className={cn("h-10 pl-9", className)} {...props} />
    </div>
  );
}

/**
 * The actions at the end of the toolbar: right-aligned at their natural width,
 * on a phone under the stacked fields (as the prototype draws it; maintainer
 * 2026-12-04) and from 768px at the right end of the row.
 */
function ListToolbarActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="list-toolbar-actions"
      className={cn("flex flex-row flex-wrap justify-end gap-(--space-sm) md:ml-auto", className)}
      {...props}
    />
  );
}

/** The two select heights: `md` for toolbars and forms, `sm` for the pagination bar. */
export type NativeSelectSize = "sm" | "md";

const selectSizeClasses = {
  sm: "h-8 pr-7 pl-2.5 text-(length:--text-label)",
  md: "h-10 pr-8 pl-3 text-(length:--text-caption)",
} satisfies Record<NativeSelectSize, string>;

/** Props of {@link NativeSelect}. */
export interface NativeSelectProps extends Omit<React.ComponentProps<"select">, "size"> {
  /** The height; `md` when omitted. */
  size?: NativeSelectSize;
  /** Extra classes for the wrapper that holds the select and its chevron. */
  wrapperClassName?: string;
}

/** A native select with the Input outline and focus ring, and a decorative chevron. */
function NativeSelect({ className, wrapperClassName, size = "md", ...props }: NativeSelectProps) {
  return (
    <div data-slot="native-select" className={cn("relative inline-flex", wrapperClassName)}>
      <select
        data-size={size}
        className={cn(
          "w-full min-w-0 cursor-pointer appearance-none rounded-md border border-input bg-card text-foreground transition-[color,box-shadow] outline-none",
          "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          "disabled:cursor-not-allowed disabled:border-border disabled:bg-control-disabled disabled:text-muted-foreground",
          "aria-invalid:border-error aria-invalid:ring-error/20",
          selectSizeClasses[size],
          className,
        )}
        {...props}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

export { ListToolbar, ListToolbarActions, ListToolbarClear, ListToolbarSearch, NativeSelect };
