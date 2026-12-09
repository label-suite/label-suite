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
 *
 * A second type switches in place instead of between pages (role-settings
 * design D13, the role matrix's layer choice below 768px): the row is a
 * named `role="group"` and each tab a `<button aria-pressed>`, drawn the
 * same. The link type's props and behaviour are unchanged.
 */

/** Props of {@link ContentTabs}. */
export interface ContentTabsProps extends React.ComponentProps<"div"> {
  /** The tab row's accessible name, e.g. 「管理功能分頁」. */
  "aria-label": string;
  /**
   * `links` (the default) switch pages: a tablist of {@link ContentTab}.
   * `buttons` switch in place: a group of {@link ContentTabButton}.
   */
  kind?: "links" | "buttons";
}

/** The tab row: a named tablist (or group) with the 2px bottom border. */
function ContentTabs({ className, kind = "links", ...props }: ContentTabsProps) {
  return (
    <div
      data-slot="content-tabs"
      data-kind={kind}
      role={kind === "buttons" ? "group" : "tablist"}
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

/**
 * One tab's look, shared by both types. --ring maps to the prototype's
 * primary underline colour (styles/theme.css); the current tab is keyed on
 * aria-selected for a link and aria-pressed for a button.
 */
const TAB_CLASSES =
  "inline-block shrink-0 cursor-pointer border-b-2 border-transparent px-5 py-2.5 text-(length:--text-caption) font-medium whitespace-nowrap text-muted-foreground no-underline transition-colors duration-(--dur-fast) outline-none hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset motion-reduce:transition-none aria-selected:border-ring aria-selected:font-semibold aria-selected:text-primary aria-pressed:border-ring aria-pressed:font-semibold aria-pressed:text-primary";

/** One tab: a link by default, `role="tab"` with `aria-selected`. */
function ContentTab({ className, active = false, asChild = false, ...props }: ContentTabProps) {
  const Comp = asChild ? Slot.Root : "a";

  return (
    <Comp
      data-slot="content-tab"
      data-state={active ? "active" : "inactive"}
      role="tab"
      aria-selected={active}
      className={cn(TAB_CLASSES, className)}
      {...props}
    />
  );
}

/** Props of {@link ContentTabButton}. */
export interface ContentTabButtonProps extends Omit<React.ComponentProps<"button">, "type"> {
  /** This tab is the current one: `aria-pressed`, the primary text and underline. */
  active?: boolean;
}

/** One tab of the button type: a `<button aria-pressed>` that switches in place. */
function ContentTabButton({ className, active = false, ...props }: ContentTabButtonProps) {
  return (
    <button
      type="button"
      data-slot="content-tab"
      data-state={active ? "active" : "inactive"}
      aria-pressed={active}
      className={cn(TAB_CLASSES, className)}
      {...props}
    />
  );
}

export { ContentTab, ContentTabButton, ContentTabs };
