import type { ReactNode } from "react";

import { TraceIdLine } from "@/components/trace-id-line";
import { Toast, ToastProvider, ToastViewport, type ToastPlacement } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

import {
  MOBILE_CONTENT_INSET,
  NOTICE_POSITION,
  NOTICE_POSITION_BOTTOM_END,
  NOTICE_POSITION_TOP_CENTER,
} from "./dimensions";
import type { ShellNotice, ShellViewport, ShellWorkspaceTabs } from "./types";
import { WorkspaceTabBar } from "./workspace-tab-bar";
import { WORKSPACE_TAB_PANEL_ID, workspaceTabDomId } from "./workspace-tab-ids";
import { WorkspaceTabOverview } from "./workspace-tab-overview";
import { WorkspaceTabsEmpty } from "./workspace-tabs-empty";

/** Props of {@link ShellMain}. */
export interface ShellMainProps {
  /** Which layout. */
  viewport: ShellViewport;
  /** The desktop sidebar is collapsed (moves the notice's centre). */
  collapsed: boolean;
  /** The workspace tabs; without them the page is drawn alone. */
  workspaceTabs?: ShellWorkspaceTabs;
  /** The one notice on show, or null. */
  notice: ShellNotice | null;
  /** The notice closed (its button or its lifetime). */
  onNoticeDismiss: () => void;
  /** The page, or nothing while the tabs and the URL are not in step. */
  children: ReactNode;
}

/** Props of {@link ShellOverview}. */
export interface ShellOverviewProps {
  /** Which layout. */
  viewport: ShellViewport;
  /** The workspace tabs. */
  tabs: ShellWorkspaceTabs;
}

/** The overview trigger and menu for this layout. */
export function ShellOverview({ viewport, tabs }: ShellOverviewProps) {
  return (
    <WorkspaceTabOverview
      viewport={viewport}
      tabs={tabs.tabs}
      activeId={tabs.activeId}
      canReopen={tabs.canReopen}
      open={tabs.overviewOpen}
      onOpenChange={tabs.onOverviewOpenChange}
      onActivate={tabs.onActivate}
      onClose={tabs.onClose}
      onReopen={tabs.onReopen}
      onCloseAll={tabs.onCloseAll}
      matchesFilter={tabs.matchesFilter}
    />
  );
}

/**
 * The main content area (workspace-tabs ui-design §元件樹): the shell's single
 * notice host (design D11), the tab strip on top from 768px, and the tab
 * panel named by the active tab holding the page, or the empty state when no
 * tab is open.
 */
export function ShellMain(props: ShellMainProps) {
  const { viewport, workspaceTabs: tabs } = props;
  const desktop = viewport === "desktop";
  const active = tabs?.tabs.find((tab) => tab.id === tabs.activeId) ?? null;
  const placement = props.notice?.placement ?? "bottom-center";
  const position = noticePosition(placement, desktop, props.collapsed);

  return (
    <main className={cn("min-w-0 flex-1", !desktop && MOBILE_CONTENT_INSET)}>
      <ToastProvider>
        {props.notice === null ? null : (
          <Toast
            key={props.notice.key}
            variant={props.notice.variant}
            message={props.notice.message}
            description={props.notice.description}
            trace={<TraceIdLine traceId={props.notice.traceId ?? null} />}
            onOpenChange={(open) => {
              if (!open) props.onNoticeDismiss();
            }}
          />
        )}
        <ToastViewport data-placement={placement} className={position} />
      </ToastProvider>
      {tabs === undefined ? (
        props.children
      ) : (
        <>
          {desktop ? (
            <WorkspaceTabBar
              tabs={tabs.tabs}
              activeId={tabs.activeId}
              onActivate={tabs.onActivate}
              onClose={tabs.onClose}
              overviewTrigger={<ShellOverview viewport={viewport} tabs={tabs} />}
            />
          ) : null}
          <div
            role="tabpanel"
            id={WORKSPACE_TAB_PANEL_ID}
            aria-labelledby={desktop && active !== null ? workspaceTabDomId(active.id) : undefined}
            aria-label={!desktop && active !== null ? active.title : undefined}
          >
            {tabs.empty ? (
              <WorkspaceTabsEmpty viewport={viewport} onBackToDashboard={tabs.onBackToDashboard} />
            ) : (
              props.children
            )}
          </div>
        </>
      )}
    </main>
  );
}

/**
 * The notice's position classes: the shell's default spot (the bottom centre
 * of the main content), or the bottom-right corner or the top centre when the
 * notice asks for it.
 */
function noticePosition(placement: ToastPlacement, desktop: boolean, collapsed: boolean): string {
  if (placement === "top-center") return NOTICE_POSITION_TOP_CENTER;
  if (placement === "bottom-end") {
    return desktop ? NOTICE_POSITION_BOTTOM_END.desktop : NOTICE_POSITION_BOTTOM_END.mobile;
  }
  return desktop ? NOTICE_POSITION[collapsed ? "collapsed" : "expanded"] : NOTICE_POSITION.mobile;
}
