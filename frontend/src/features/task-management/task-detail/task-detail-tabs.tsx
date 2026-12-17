import type * as React from "react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";
import { ContentTab, ContentTabs } from "@/components/ui/content-tabs";
import { Skeleton } from "@/components/ui/skeleton";

import type { TaskDetailTab } from "./use-task-detail-params";
import { TASK_DETAIL_PANEL_ID, taskDetailTabId, visibleTabs } from "./visible-tabs";

/** True for a click the browser should handle itself: a modifier or another button. */
function opensElsewhere(event: React.MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * The address of the tab a switch in this row asked for. The workspace shell
 * remounts the page on every in-tab address change, so the focus a click or an
 * arrow key gave that tab is lost; the row drawn for that address takes it
 * back once, and any other drawing forgets the request.
 */
let focusOnMount: string | null = null;

/** Props of {@link TaskDetailTabs}. */
export interface TaskDetailTabsProps {
  /** The caller's roles; they alone decide which tabs show (Q8). */
  roles: readonly TaskViewerDataRolesItem[];
  /** The selected tab. */
  tab: TaskDetailTab;
  /** Switches to a tab in place. */
  onSelect: (tab: TaskDetailTab) => void;
  /** Each tab's address, so it opens elsewhere with a modifier click. */
  hrefFor: (tab: TaskDetailTab) => string;
}

/**
 * The tab row (ui-design §元件樹 TaskDetailTabs): Content Tabs' link type with
 * arrow keys, in the fixed order of spec 03-03 §六個分頁. A plain click
 * switches in place through `onSelect`; the arrows move focus and click.
 */
export function TaskDetailTabs({ roles, tab, onSelect, hrefFor }: TaskDetailTabsProps) {
  const { t } = useTranslation("taskDetail");
  const selectedHref = hrefFor(tab);

  useEffect(() => {
    if (focusOnMount === null) return;
    if (focusOnMount === selectedHref) document.getElementById(taskDetailTabId(tab))?.focus();
    focusOnMount = null;
  }, [selectedHref, tab]);

  return (
    <ContentTabs arrowKeys aria-label={t("tabs.label")} className="mb-(--space-lg)">
      {visibleTabs(roles).map((value) => (
        <ContentTab
          key={value}
          id={taskDetailTabId(value)}
          href={hrefFor(value)}
          active={value === tab}
          aria-controls={TASK_DETAIL_PANEL_ID}
          onClick={(event) => {
            if (opensElsewhere(event)) return;
            event.preventDefault();
            // Only a switch remounts the page; the shown tab keeps its focus.
            if (value !== tab) focusOnMount = hrefFor(value);
            onSelect(value);
          }}
        >
          {t(`tabs.${value}`)}
        </ContentTab>
      ))}
    </ContentTabs>
  );
}

/** The row's place before the roles are known: the same height, no tab yet (Q11). */
export function TaskDetailTabsSkeleton() {
  return (
    <div className="mb-(--space-lg) flex h-10.5 items-center gap-(--space-lg) shadow-[inset_0_-2px_0_var(--border)]">
      {[0, 1, 2].map((each) => (
        <Skeleton key={each} className="h-3 w-16" />
      ))}
    </div>
  );
}
