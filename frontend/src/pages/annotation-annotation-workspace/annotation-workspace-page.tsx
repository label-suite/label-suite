import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  AnnotationWorkspaceView,
  UnsavedDialog,
  useAnnotationWorkspace,
  workspaceNotify,
} from "@/features/annotation";
import {
  reportCurrentTaskRoles,
  showToast,
  useNoticesAt,
  useWorkspaceTabsSnapshot,
} from "@/features/app-shell";

import { useWorkspaceTabMarks } from "./use-workspace-tab-marks";
import { useWorkspaceUnsaved } from "./use-workspace-unsaved";

/**
 * /annotation/annotation-workspace (spec 04-02; annotation-workspace-open
 * ui-design §頁面與路由): a composition layer inside the signed-in shell. The
 * browser title is 「Label Suite — 標記作業」 in every state and never carries
 * the task's name or the item's place.
 */
export function AnnotationWorkspacePage() {
  const { t } = useTranslation("annotationWorkspace");
  // The buttons that save stand where the shell puts its notices.
  useNoticesAt("top-center");
  const tabId = useWorkspaceTabsSnapshot().state.activeId ?? "";
  const page = useMemo(() => ({ tabId, notify: workspaceNotify(showToast) }), [tabId]);
  const model = useAnnotationWorkspace(page);
  const leaving = useWorkspaceTabMarks(model);
  const unsaved = useWorkspaceUnsaved(tabId);
  const documentTitle = t("documentTitle", { ns: "common", page: t("pageName") });

  // The sidebar's current task role: the annotator's while the task is on the screen, none after.
  const open = model.screen.kind === "open";
  useEffect(() => {
    if (!open) return;
    reportCurrentTaskRoles(["annotator"]);
    return () => {
      reportCurrentTaskRoles(null);
    };
  }, [open]);

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <>
      <AnnotationWorkspaceView model={model} leaving={leaving} />
      <UnsavedDialog {...unsaved} />
    </>
  );
}
