import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AnnotationListView, useAnnotationList, workspaceNotify } from "@/features/annotation";
import {
  reportCurrentTaskRoles,
  showToast,
  useActiveTabBlocked,
  useActiveTabFresh,
} from "@/features/app-shell";

import { useAnnotationListTabMarks } from "./use-annotation-list-tab-marks";

const FRAME =
  "mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)";

/** This page's notices stand where the workspace's do. */
const notify = workspaceNotify(showToast);

/**
 * /annotation/annotation-list (spec 04-01; annotation-list-shell ui-design
 * §頁面與路由): a composition layer inside the signed-in shell. The browser
 * title is 「Label Suite — 標記清單」 in every state and never carries a task
 * name (spec 07-02 §頁籤的標題).
 */
export function AnnotationListPage() {
  const { t } = useTranslation("annotationList");
  const model = useAnnotationList();
  const fresh = useActiveTabFresh();
  const blocked = useActiveTabBlocked();
  useAnnotationListTabMarks(model, fresh, blocked);
  const documentTitle = t("documentTitle", { ns: "common", page: t("title") });

  // The sidebar's current task role: the role in the address while the task can be read, none after.
  const { actingRole } = model;
  useEffect(() => {
    if (actingRole === null) return;
    reportCurrentTaskRoles([actingRole]);
    return () => {
      reportCurrentTaskRoles(null);
    };
  }, [actingRole]);

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <div className={FRAME} data-testid="annotation-list-shell">
      <AnnotationListView model={model} notify={notify} />
    </div>
  );
}
