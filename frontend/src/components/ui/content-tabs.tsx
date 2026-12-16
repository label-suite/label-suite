import type * as React from "react";
import { createContext, useContext, useEffect, useRef } from "react";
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
 *
 * The link type can opt into arrow-key navigation (task-detail-overview
 * design D9, content-tabs.md §鍵盤與焦點): a roving tabindex keeps only the
 * selected tab in the Tab order, Left and Right without a modifier move focus
 * to the neighbouring tab and click it (wrapping at both ends), and the
 * selected tab is scrolled into view on a narrow row. Off by default.
 */

/** Whether the row's link tabs use the roving tabindex. */
const ArrowKeysContext = createContext(false);

const NEXT_KEYS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1 };

/**
 * Moves focus from the focused tab to its neighbour `step` away, wrapping,
 * and clicks it so the page switches to it. True when it handled the key.
 */
function moveToNeighbour(row: HTMLElement, step: number): boolean {
  const tabs = Array.from(row.querySelectorAll<HTMLElement>('[role="tab"]'));
  const from = tabs.findIndex((each) => each === document.activeElement);
  if (from === -1) return false;
  const next = tabs[(from + step + tabs.length) % tabs.length];
  if (next === undefined) return false;
  next.focus();
  next.click();
  return true;
}

/** Handles Left and Right without a modifier on a row with arrow keys. */
function handleArrowKey(event: React.KeyboardEvent<HTMLDivElement>): void {
  const step = NEXT_KEYS[event.key];
  if (step === undefined || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return;
  }
  if (moveToNeighbour(event.currentTarget, step)) event.preventDefault();
}

/** Props of {@link ContentTabs}. */
export interface ContentTabsProps extends React.ComponentProps<"div"> {
  /** The tab row's accessible name, e.g. 「管理功能分頁」. */
  "aria-label": string;
  /**
   * `links` (the default) switch pages: a tablist of {@link ContentTab}.
   * `buttons` switch in place: a group of {@link ContentTabButton}.
   */
  kind?: "links" | "buttons";
  /**
   * Link type only: a roving tabindex, Left and Right to move between tabs
   * (and switch to them), and the selected tab scrolled into view.
   */
  arrowKeys?: boolean;
}

/** The tab row: a named tablist (or group) with the 2px bottom border. */
function ContentTabs({
  className,
  kind = "links",
  arrowKeys = false,
  onKeyDown,
  ...props
}: ContentTabsProps) {
  const roving = arrowKeys && kind === "links";

  return (
    <ArrowKeysContext value={roving}>
      <div
        data-slot="content-tabs"
        data-kind={kind}
        role={kind === "buttons" ? "group" : "tablist"}
        className={cn(
          "flex flex-nowrap overflow-x-auto shadow-[inset_0_-2px_0_var(--border)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          className,
        )}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (roving && !event.defaultPrevented) handleArrowKey(event);
        }}
        {...props}
      />
    </ArrowKeysContext>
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

/** A ref for one tab that scrolls it into view while it is selected in a row with arrow keys. */
function useScrollSelectedIntoView(roving: boolean, active: boolean) {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (roving && active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [roving, active]);
  return ref;
}

/** One tab: a link by default, `role="tab"` with `aria-selected`. */
function ContentTab({
  className,
  active = false,
  asChild = false,
  ref,
  ...props
}: ContentTabProps) {
  const Comp = asChild ? Slot.Root : "a";
  const roving = useContext(ArrowKeysContext);
  const ownRef = useScrollSelectedIntoView(roving, active);

  return (
    <Comp
      data-slot="content-tab"
      data-state={active ? "active" : "inactive"}
      role="tab"
      aria-selected={active}
      className={cn(TAB_CLASSES, className)}
      {...(roving ? { tabIndex: active ? 0 : -1 } : {})}
      {...props}
      ref={(node: HTMLAnchorElement | null) => {
        ownRef.current = node;
        if (typeof ref === "function") return ref(node);
        if (ref) ref.current = node;
        return undefined;
      }}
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
