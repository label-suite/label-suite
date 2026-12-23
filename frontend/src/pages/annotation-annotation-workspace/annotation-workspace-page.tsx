import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AnnotationWorkspaceView, useAnnotationWorkspace } from "@/features/annotation";
import { reportCurrentTaskRoles } from "@/features/app-shell";

import { useWorkspaceTabMarks } from "./use-workspace-tab-marks";

/**
 * /annotation/annotation-workspace (spec 04-02; annotation-workspace-open
 * ui-design §頁面與路由): a composition layer inside the signed-in shell. The
 * browser title is 「Label Suite — 標記作業」 in every state and never carries
 * the task's name or the item's place.
 */
export function AnnotationWorkspacePage() {
  const { t } = useTranslation("annotationWorkspace");
  const model = useAnnotationWorkspace();
  const leaving = useWorkspaceTabMarks(model);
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

  return <AnnotationWorkspaceView model={model} leaving={leaving} />;
}
