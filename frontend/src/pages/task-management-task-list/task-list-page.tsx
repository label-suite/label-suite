import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { BlockedScreen } from "@/components/blocked-screen";
import {
  BlockedNotice,
  showToast,
  useActiveTabBlocked,
  useActiveTabFresh,
} from "@/features/app-shell";
import { useSessionState } from "@/features/auth";
import { TaskListView, useTaskList } from "@/features/task-management";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import { useTaskListTabMarks } from "./use-task-list-tab-marks";

const FRAME =
  "mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)";

/**
 * /task-management/task-list (spec 03-01; task-list ui-design §頁面與路由,
 * §元件樹): a composition layer inside the signed-in shell. It reads the
 * signed-in account and the active tab's marks, hands them to the task list,
 * and draws either the list (with the dataset analysis notice between the
 * header and the toolbar) or, once an open tab has lost the viewing cell, the
 * blocked screen alone, with no notice (D22). A newly opened tab that cannot
 * be viewed leaves for the dashboard while it shows the skeleton. The browser
 * title is 「Label Suite — 任務列表」 in every state.
 */
export function TaskListPage() {
  const { t } = useTranslation("taskList");
  const session = useSessionState();
  const owner = session.data?.kind === "signedIn" ? session.data.user.id : undefined;
  const fresh = useActiveTabFresh();
  const blocked = useActiveTabBlocked();
  const model = useTaskList({ owner, fresh, blocked });
  const screen = useTaskListTabMarks(model, fresh, blocked);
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
          backTo={DASHBOARD_HREF}
          backLabel={t("denied.back")}
        />
      </div>
    );
  }

  return (
    <div className={FRAME}>
      <TaskListView
        model={screen === "leaving" ? { ...model, area: { kind: "skeleton" } } : model}
        notify={showToast}
        notice={<BlockedNotice />}
      />
    </div>
  );
}
