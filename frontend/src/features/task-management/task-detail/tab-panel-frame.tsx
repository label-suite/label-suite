import type * as React from "react";
import { useTranslation } from "react-i18next";

import { OverviewSkeleton } from "./overview/overview-skeleton";
import { TabLoadError } from "./tab-load-error";
import { TASK_DETAIL_PANEL_ID, taskDetailTabId } from "./visible-tabs";
import type { TaskDetailTab } from "./use-task-detail-params";

/** Props of {@link TabPanelFrame}. */
export interface TabPanelFrameProps {
  /** The selected tab, which names the panel. */
  tab: TaskDetailTab;
  /** The tab's own read: still out, failed, or done. */
  state: "loading" | "error" | "content";
  /** Reads the whole page again, from the error card. */
  onRetry: () => void;
  /** The tab's content. */
  children: React.ReactNode;
}

/**
 * The frame of every tab's content (ui-design §元件樹 TabPanelFrame): the one
 * tabpanel, named by the selected tab, drawing the tab's loading skeleton,
 * its load error or its content. The header and the tab row stay outside it.
 */
export function TabPanelFrame({ tab, state, onRetry, children }: TabPanelFrameProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div
      role="tabpanel"
      id={TASK_DETAIL_PANEL_ID}
      aria-labelledby={taskDetailTabId(tab)}
      aria-busy={state === "loading" ? true : undefined}
      className="min-w-0 outline-none"
    >
      {state === "loading" ? (
        <>
          <p role="status" className="sr-only">
            {t("loading")}
          </p>
          <OverviewSkeleton />
        </>
      ) : null}
      {state === "error" ? <TabLoadError onRetry={onRetry} /> : null}
      {state === "content" ? children : null}
    </div>
  );
}
