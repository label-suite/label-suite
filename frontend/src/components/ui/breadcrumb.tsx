import type * as React from "react";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * Breadcrumb (design/system breadcrumb.md; task-detail-overview design D9):
 * shadcn's list structure inside a named `nav`, so assistive technology hears
 * the position of each part. The separator's content is the page's call (the
 * task detail uses `/`) and it is hidden from assistive technology. The
 * current page stays on one line and truncates with an ellipsis; its text
 * and hover title stay the full value, so copying it gets the whole id.
 * Colours follow the prototype's `.breadcrumb` through the theme aliases:
 * muted text, links in the primary text colour (`text-primary`) and the
 * separator in `text-muted-foreground`. No ellipsis node or menu: the
 * prototype has none.
 */

/** Props of {@link Breadcrumb}. */
export interface BreadcrumbProps extends React.ComponentProps<"nav"> {
  /** The trail's accessible name, e.g. 「頁面路徑」. */
  "aria-label": string;
}

/** The trail: a named navigation landmark. */
function Breadcrumb({ className, ...props }: BreadcrumbProps) {
  return <nav data-slot="breadcrumb" className={cn("min-w-0", className)} {...props} />;
}

/** The ordered list of parts, one line that never wraps. */
function BreadcrumbList({ className, ...props }: React.ComponentProps<"ol">) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn(
        "flex min-w-0 flex-nowrap items-center gap-1.5 text-(length:--text-meta) text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

/**
 * One part. It keeps its width, except the part holding the current page,
 * which may shrink so the page's text truncates.
 */
function BreadcrumbItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-item"
      className={cn(
        "inline-flex shrink-0 items-center has-[[aria-current=page]]:min-w-0 has-[[aria-current=page]]:shrink",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link BreadcrumbLink}. */
export interface BreadcrumbLinkProps extends React.ComponentProps<"a"> {
  /** Render the single child element (usually a router Link) instead of an <a>. */
  asChild?: boolean;
}

/** A link to an upper level. */
function BreadcrumbLink({ className, asChild = false, ...props }: BreadcrumbLinkProps) {
  const Comp = asChild ? Slot.Root : "a";

  return (
    <Comp
      data-slot="breadcrumb-link"
      className={cn(
        "rounded-sm whitespace-nowrap text-primary no-underline outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link BreadcrumbPage}. */
export interface BreadcrumbPageProps extends Omit<
  React.ComponentProps<"span">,
  "children" | "title"
> {
  /** The current page's full text; it is also the hover title when it is truncated. */
  children: string;
}

/** The current page: plain text, `aria-current="page"`, truncated on one line. */
function BreadcrumbPage({ className, children, ...props }: BreadcrumbPageProps) {
  return (
    <span
      data-slot="breadcrumb-page"
      aria-current="page"
      title={children}
      className={cn("block min-w-0 truncate", className)}
      {...props}
    >
      {children}
    </span>
  );
}

/** Props of {@link BreadcrumbSeparator}. */
export interface BreadcrumbSeparatorProps extends Omit<React.ComponentProps<"li">, "children"> {
  /** The separator the page draws between two parts, such as `/`. */
  children: React.ReactNode;
}

/** The mark between two parts, hidden from assistive technology. */
function BreadcrumbSeparator({ className, ...props }: BreadcrumbSeparatorProps) {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn("shrink-0 text-(length:--text-label) text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
};
