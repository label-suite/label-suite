import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { ShellTabCloseOptions, ShellWorkspaceTab } from "./types";
import { WorkspaceTab } from "./workspace-tab";
import { workspaceTabDomId } from "./workspace-tab-ids";

/** Props of {@link WorkspaceTabBar}. */
export interface WorkspaceTabBarProps {
  /** Open tabs, left to right. */
  tabs: readonly ShellWorkspaceTab[];
  /** The active tab, or null. */
  activeId: string | null;
  /** Switches to a tab. */
  onActivate: (id: string) => void;
  /** Closes a tab. */
  onClose: (id: string, options: ShellTabCloseOptions) => void;
  /** The overview trigger, kept at the right end outside the tablist. */
  overviewTrigger: ReactNode;
}

/**
 * The workspace tab strip at the top of the main content area, from 768px
 * (design/system App Shell `.workspace-tab-bar`; workspace-tabs design D5). A
 * tablist named 「工作頁籤」 with one roving Tab stop: arrows move focus between
 * tabs and wrap, Enter or Space switches. The strip scrolls sideways on its
 * own; the overview trigger stays at the right end. With no tab it says
 * 「沒有開啟的頁籤」 instead.
 */
export function WorkspaceTabBar({
  tabs,
  activeId,
  onActivate,
  onClose,
  overviewTrigger,
}: WorkspaceTabBarProps) {
  const { t } = useTranslation("appShell");
  // The arrow-moved Tab stop, valid only while the same tab stays active.
  const [moved, setMoved] = useState<{ id: string; activeId: string | null } | null>(null);
  const rovingId =
    moved !== null && moved.activeId === activeId && tabs.some((tab) => tab.id === moved.id)
      ? moved.id
      : (activeId ?? tabs[0]?.id ?? null);

  const stripRef = useRef<HTMLDivElement>(null);

  // When the active tab is outside the strip's visible range (a shortcut, the
  // overview or reopen switched to it), scroll only the strip, never the
  // window, so window.scrollY stays (workspace-tabs design D7).
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const tab = activeId === null ? null : document.getElementById(workspaceTabDomId(activeId));
    const item = tab?.parentElement;
    if (strip === null || item === null || item === undefined) return;
    const visible = strip.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    if (box.left < visible.left) strip.scrollLeft -= visible.left - box.left;
    else if (box.right > visible.right) strip.scrollLeft += box.right - visible.right;
  }, [activeId]);

  const moveFocus = (id: string, direction: 1 | -1) => {
    const index = tabs.findIndex((tab) => tab.id === id);
    const next = tabs[(index + direction + tabs.length) % tabs.length];
    if (next === undefined) return;
    setMoved({ id: next.id, activeId });
    document.getElementById(workspaceTabDomId(next.id))?.focus();
  };

  return (
    <div
      data-testid="workspace-tab-bar"
      className="sticky top-0 z-(--z-sticky) flex min-w-0 border-b border-border bg-card"
    >
      <div
        ref={stripRef}
        data-testid="workspace-tab-strip"
        className="flex min-w-0 flex-1 overflow-x-auto"
      >
        {tabs.length === 0 ? (
          <p className="px-(--space-md) py-(--space-xs) text-(length:--text-label) text-muted-foreground">
            {t("workspaceTabs.emptyBar")}
          </p>
        ) : (
          <div
            role="tablist"
            aria-label={t("workspaceTabs.tablist")}
            className="flex min-w-0 flex-1"
          >
            {tabs.map((tab) => (
              <WorkspaceTab
                key={tab.id}
                tab={tab}
                active={tab.id === activeId}
                roving={tab.id === rovingId}
                onActivate={onActivate}
                onClose={onClose}
                onArrowKey={moveFocus}
              />
            ))}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center px-(--space-xs)">{overviewTrigger}</div>
    </div>
  );
}
