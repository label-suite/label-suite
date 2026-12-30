import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  ExceptionView,
  UnsavedDialog,
  discardTabExceptions,
  hasUnsavedExceptions,
  subscribeUnsavedExceptions,
  unsavedExceptions,
  useExceptionName,
  useExceptions,
  workspaceNotify,
  type ExceptionWorkspaceModel,
  type UnsavedDialogProps,
} from "@/features/annotation";
import {
  reportCurrentTaskRoles,
  showToast,
  useNoticesAt,
  useWorkspaceTabsSnapshot,
} from "@/features/app-shell";
import { exceptionPoolHref } from "@/lib/annotation-address";
import { TASK_LIST_HREF } from "@/lib/route-paths";

import { useWorkspaceTabMarks } from "./use-workspace-tab-marks";
import { useWorkspaceUnsaved, type UnsavedSource } from "./use-workspace-unsaved";

const NONE: readonly never[] = [];

/** The question before a tab with something he has not confirmed is closed. */
function useExceptionUnsaved(
  tabId: string,
  { screen }: ExceptionWorkspaceModel,
): UnsavedDialogProps {
  const { t } = useTranslation("annotationWorkspace");
  const nameOf = useExceptionName(screen.kind === "open" ? screen.outputTypes : NONE);
  const source = useMemo<UnsavedSource>(
    () => ({
      subscribe: subscribeUnsavedExceptions,
      isMarked: hasUnsavedExceptions,
      isLosable: hasUnsavedExceptions,
      items: (tab) =>
        unsavedExceptions(tab).map((each) => ({
          ...{ itemId: each.exceptionId, position: each.position, name: nameOf(each) },
        })),
      discard: discardTabExceptions,
    }),
    [nameOf],
  );
  const words = {
    title: t("review.unsaved.title"),
    describe: (n: string, list: string) => t("exception.unsaved.description", { n, list }),
  };
  return { ...useWorkspaceUnsaved(tabId, source), words };
}

/**
 * The workspace of a project leader (spec 04-02 §例外處置畫面的外殼;
 * final-exceptions ui-design §頁面與路由): a composition layer inside the
 * signed-in shell. When nothing is left he goes back to where the task lists its
 * exceptions, and what he is told is a notice there. The browser title never
 * carries the task's name or the item.
 */
export function ExceptionWorkspace() {
  const { t } = useTranslation("annotationWorkspace");
  useNoticesAt("top-center");
  const tabId = useWorkspaceTabsSnapshot().state.activeId ?? "";
  const page = useMemo(() => ({ tabId, notify: workspaceNotify(showToast) }), [tabId]);
  const model = useExceptions(page);
  const { task, screen } = model;

  // Before the page goes, which the next hook sees to.
  const notice = screen.kind === "leave" ? screen.notice : null;
  useEffect(() => {
    if (notice !== null) page.notify(notice);
  }, [notice, page]);
  useWorkspaceTabMarks(model, task === null ? TASK_LIST_HREF : exceptionPoolHref(task.taskId));
  const unsaved = useExceptionUnsaved(tabId, model);
  const documentTitle = t("documentTitle", { ns: "common", page: t("exception.documentName") });

  // The sidebar's current task role: the leader's while the task is on the screen, none after.
  const open = screen.kind === "open";
  useEffect(() => {
    if (!open) return;
    reportCurrentTaskRoles(["project_leader"]);
    return () => {
      reportCurrentTaskRoles(null);
    };
  }, [open]);

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <>
      <ExceptionView model={model} notify={page.notify} />
      <UnsavedDialog {...unsaved} />
    </>
  );
}
