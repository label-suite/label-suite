import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";

import { Tooltip, TooltipAnchor, TooltipContent } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { NAV_ICONS, navItemClassName, phoneLabelKey } from "./nav-item-style";
import type { ShellNavItem, ShellViewport } from "./types";

/** How long a tapped hint stays on a phone (prototype NAV_HINT_TOUCH_MS; clarification Q3). */
export const NAV_HINT_TOUCH_MS = 4000;

/** Props of {@link DisabledNavItem}. */
export interface DisabledNavItemProps {
  /** The item to draw; its `disabled` holds the hint key. */
  item: ShellNavItem;
  /** Desktop sidebar or phone bottom bar, from the shell's viewport. */
  viewport: ShellViewport;
  /** The desktop sidebar shows icons only; the name and hint stay for assistive technology. */
  collapsed: boolean;
}

/**
 * A sidebar item drawn disabled (sidebar-task-role-disable design D5; spec
 * 07-01 §導覽項目與可見性 7–11, Q31, Q33; prototype sidebar.js navItem and
 * bindDisabledNavHints). It is not a router link and has no href or title:
 * `role="link"` with `aria-disabled`, in the Tab order, named by `aria-label`
 * and described once through a visually hidden copy of the hint. Enter,
 * Space and clicks do nothing.
 *
 * The visible hint is the tooltip's nav-hint bubble, hidden from assistive
 * technology. On a desktop it shows on hover and focus, to the item's right;
 * on a phone a tap shows it above the item, and it hides after four seconds,
 * on a tap elsewhere, on Esc, or when the window is resized or scrolled. Only
 * the icon and text fade, so the focus ring keeps its full contrast.
 */
export function DisabledNavItem({ item, viewport, collapsed }: DisabledNavItemProps) {
  const { t } = useTranslation("appShell");
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const phone = viewport === "mobile";
  const label = t(item.labelKey);
  const hint = item.disabled ? t(item.disabled.hintKey) : "";
  const Icon = NAV_ICONS[item.key];

  // A tapped hint on a phone goes away on its own.
  useEffect(() => {
    if (!open || !phone) return undefined;
    const timer = window.setTimeout(() => {
      setOpen(false);
    }, NAV_HINT_TOUCH_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, phone]);

  // The bubble is placed once; resizing or scrolling would leave it adrift.
  useEffect(() => {
    if (!open) return undefined;
    const hide = () => {
      setOpen(false);
    };
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
    };
  }, [open]);

  const onClick = (event: MouseEvent<HTMLSpanElement>) => {
    // Nothing to follow; preventing the default also keeps the tooltip from closing on the click.
    event.preventDefault();
    if (phone) setOpen(true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    // Space would scroll the page; Enter has nothing to follow.
    if (event.key === " " || event.key === "Enter") event.preventDefault();
  };

  return (
    // The bubble takes no pointer events, so it closes as soon as the pointer leaves the item.
    <Tooltip open={open} onOpenChange={setOpen} disableHoverableContent>
      <TooltipAnchor describedByBubble={false}>
        <span
          role="link"
          tabIndex={0}
          aria-disabled="true"
          aria-label={label}
          aria-describedby={hintId}
          aria-current={item.current ? "page" : undefined}
          data-current={item.current}
          data-nav-disabled={item.key}
          onClick={onClick}
          onKeyDown={onKeyDown}
          className={cn(
            navItemClassName(viewport, collapsed),
            "cursor-not-allowed hover:bg-transparent hover:text-muted-foreground",
          )}
        >
          <Icon aria-hidden="true" className="size-4 shrink-0 opacity-40" />
          <span className={collapsed ? "sr-only" : "opacity-40"} aria-hidden="true">
            {phone ? t(phoneLabelKey(item.labelKey)) : label}
          </span>
          <span id={hintId} className="sr-only">
            {hint}
          </span>
        </span>
      </TooltipAnchor>
      {/* 4px plus the 4px arrow: the bubble sits 8px from the item, as the prototype's does. */}
      <TooltipContent
        data-testid="nav-disabled-hint-bubble"
        variant="navHint"
        side={phone ? "top" : "right"}
        sideOffset={4}
      >
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}
