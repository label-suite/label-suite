import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { ReviewWorkspaceView, useReviewWorkspace, workspaceNotify } from "@/features/annotation";
import {
  reportCurrentTaskRoles,
  showToast,
  useNoticesAt,
  useShellViewport,
  useWorkspaceTabsSnapshot,
} from "@/features/app-shell";

import { useWorkspaceTabMarks } from "./use-workspace-tab-marks";

/**
 * The workspace of a reviewer (spec 04-02; annotation-review-unit ui-design
 * §頁面與路由): a composition layer inside the signed-in shell. The browser title
 * is 「Label Suite — 審核作業」 in every state and never carries the task's name
 * or the unit.
 */
export function ReviewerWorkspace() {
  const { t } = useTranslation("common");
  useNoticesAt("top-center");
  const viewport = useShellViewport();
  const tabId = useWorkspaceTabsSnapshot().state.activeId ?? "";
  const page = useMemo(() => ({ tabId, notify: workspaceNotify(showToast) }), [tabId]);
  const model = useReviewWorkspace(page);
  const leaving = useWorkspaceTabMarks(model);
  const documentTitle = t("documentTitle", { page: t("annotation.breadcrumb.reviewer") });

  // The sidebar's current task role: the reviewer's while the task is on the screen, none after.
  const open = model.screen.kind === "open";
  useEffect(() => {
    if (!open) return;
    reportCurrentTaskRoles(["reviewer"]);
    return () => {
      reportCurrentTaskRoles(null);
    };
  }, [open]);

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <ReviewWorkspaceView
      model={model}
      leaving={leaving}
      sheetSide={viewport === "desktop" ? "right" : "bottom"}
      notify={page.notify}
    />
  );
}
