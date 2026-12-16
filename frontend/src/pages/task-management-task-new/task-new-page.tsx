import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { BlockedScreen } from "@/components/blocked-screen";
import { showToast, useActiveTabBlocked, useActiveTabFresh } from "@/features/app-shell";
import { useCachedSessionState } from "@/features/auth";
import {
  TaskNewView,
  isTaskNewDirty,
  subscribeTaskNewDraft,
  useTaskNew,
} from "@/features/task-management";
import { TASK_LIST_HREF } from "@/lib/route-paths";

import { useTaskNewBeforeUnload } from "./use-task-new-before-unload";
import { useTaskNewSuccess } from "./use-task-new-success";
import { useTaskNewTabMarks } from "./use-task-new-tab-marks";
import { useTaskNewUnsaved } from "./use-task-new-unsaved";

const FRAME =
  "mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)";

/**
 * /task-management/task-new (spec 03-02; task-new-basics ui-design §頁面與路由,
 * §元件樹): a composition layer inside the signed-in shell. It reads the
 * active tab's marks, the New Task model and the unsaved-work wiring, and
 * draws the wizard or, once an open tab has lost the create cell, the blocked
 * screen alone (clarification Q16). Step two's config tool card raises its
 * notices through the shell's toast. A newly opened tab that cannot be used
 * leaves for the task list while it shows the skeleton. The browser title is
 * 「Label Suite — 新增任務」 in every state.
 *
 * The signed-in account is handed to the model as the one the creation
 * expects (#762 clarification Q6); unsaved work arms the browser's own
 * question on F5 or closing the browser tab (Q4); a successful creation goes
 * on to the task (Q5).
 */
export function TaskNewPage() {
  const { t } = useTranslation("taskNew");
  const fresh = useActiveTabFresh();
  const blocked = useActiveTabBlocked();
  const session = useCachedSessionState();
  const model = useTaskNew(session?.kind === "signedIn" ? session.user.id : null);
  const dirty = useSyncExternalStore(subscribeTaskNewDraft, isTaskNewDirty);
  useTaskNewBeforeUnload(dirty && model.attempt.phase !== "succeeded");
  useTaskNewSuccess(model);
  const screen = useTaskNewTabMarks(model, fresh, blocked);
  const unsaved = useTaskNewUnsaved();
  const documentTitle = t("documentTitle", { ns: "common", page: t("title") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  if (screen === "blockedScreen") {
    return (
      <div className={FRAME}>
        <BlockedScreen
          kind="denied"
          headingLevel={1}
          title={t("denied.title")}
          description={t("denied.description")}
          backTo={TASK_LIST_HREF}
          backLabel={t("denied.back")}
        />
      </div>
    );
  }

  return (
    <div className={FRAME}>
      <TaskNewView
        model={screen === "leaving" ? { ...model, status: "loading" } : model}
        onCancel={unsaved.cancel}
        leave={unsaved.leave}
        notify={showToast}
      />
    </div>
  );
}
