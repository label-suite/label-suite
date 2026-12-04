import type * as React from "react";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

/*
 * Desktop Content Tabs (design/system content-tabs.md): a row of tabs that
 * usually switch pages, drawn as `.admin-tabs` / `.admin-tab`. The row only
 * draws and names; which tab is current and where each one leads is the
 * page's call. It adds what the prototype leaves to each page: the tablist
 * semantics (G-22) and a focus ring (G-05). The row's 2px baseline is an inset
 * shadow rather than the prototype's border with a -2px tab margin: the row
 * scrolls sideways, and a scroll container clips anything drawn below its
 * padding box, so the current tab's 2px underline is painted over the
 * baseline inside the row instead. Below 768px the row stays on one line and
 * scrolls sideways, scrollbar hidden.
 */

/** Props of {@link ContentTabs}. */
export interface ContentTabsProps extends React.ComponentProps<"div"> {
  /** The tab row's accessible name, e.g. 「管理功能分頁」. */
  "aria-label": string;
}

/** The tab row: a named tablist with the 2px bottom border. */
function ContentTabs({ className, ...props }: ContentTabsProps) {
  return (
    <div
      data-slot="content-tabs"
      role="tablist"
      className={cn(
        "flex flex-nowrap overflow-x-auto shadow-[inset_0_-2px_0_var(--border)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
      {...props}
    />
  );
}

/** Props of {@link ContentTab}. */
export interface ContentTabProps extends React.ComponentProps<"a"> {
  /** This tab is the current one: `aria-selected`, the primary text and underline. */
  active?: boolean;
  /** Render the single child element (usually a router Link) instead of an <a>. */
  asChild?: boolean;
}

/** One tab: a link by default, `role="tab"` with `aria-selected`. */
function ContentTab({ className, active = false, asChild = false, ...props }: ContentTabProps) {
  const Comp = asChild ? Slot.Root : "a";

  return (
    <Comp
      data-slot="content-tab"
      data-state={active ? "active" : "inactive"}
      role="tab"
      aria-selected={active}
      className={cn(
        // --ring maps to the prototype's primary underline colour (styles/theme.css).
        "inline-block shrink-0 border-b-2 border-transparent px-5 py-2.5 text-(length:--text-caption) font-medium whitespace-nowrap text-muted-foreground no-underline transition-colors duration-(--dur-fast) outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset motion-reduce:transition-none aria-selected:border-ring aria-selected:font-semibold aria-selected:text-primary",
        className,
      )}
      {...props}
    />
  );
}

export { ContentTab, ContentTabs };
