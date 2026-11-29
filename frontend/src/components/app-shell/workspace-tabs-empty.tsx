import { Layers } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

import type { ShellViewport } from "./types";
import { WORKSPACE_TABS_EMPTY_TITLE_ID } from "./workspace-tab-ids";

/** Props of {@link WorkspaceTabsEmpty}. */
export interface WorkspaceTabsEmptyProps {
  /** Picks the sentence: the menu on the left, or the menu at the bottom. */
  viewport: ShellViewport;
  /** 「回儀表板」: opens the dashboard by the open rule. */
  onBackToDashboard: () => void;
}

/**
 * What the content area shows instead of the page when no tab is open
 * (workspace-tabs ui-design §狀態, UQ-3, UQ-4): the Layers icon, the title
 * 「沒有開啟的頁籤」, the sentence for this width and 「回儀表板」. The title
 * takes focus when the last tab closes but stays out of the Tab order.
 */
export function WorkspaceTabsEmpty({ viewport, onBackToDashboard }: WorkspaceTabsEmptyProps) {
  const { t } = useTranslation("appShell");

  return (
    <div className="p-(--space-lg) md:p-(--space-2xl)">
      <Empty
        icon={Layers}
        title={
          <span id={WORKSPACE_TABS_EMPTY_TITLE_ID} tabIndex={-1} className="outline-none">
            {t("workspaceTabs.empty.title")}
          </span>
        }
        description={t(
          viewport === "desktop"
            ? "workspaceTabs.empty.description"
            : "workspaceTabs.empty.descriptionMobile",
        )}
        action={
          <Button type="button" variant="outline" onClick={onBackToDashboard}>
            {t("workspaceTabs.empty.backToDashboard")}
          </Button>
        }
      />
    </div>
  );
}
