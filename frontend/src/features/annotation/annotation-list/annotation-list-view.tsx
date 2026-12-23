import { useTranslation } from "react-i18next";

import { BlockedScreen } from "@/components/blocked-screen";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import { AnnotationListHeader } from "./annotation-list-header";
import { TaskPicker } from "./task-picker";
import { useAnnotationListParams } from "./use-annotation-list-params";

/**
 * The annotation list under its header (annotation-list-shell ui-design
 * §各畫面): the picker for the entry mark, 「尚未選擇任務」 for an address that
 * names nothing, and the task's information card and list for one that names a
 * task. The address alone decides which, never anything remembered.
 */
export function AnnotationListView() {
  const { t } = useTranslation("annotationList");
  const params = useAnnotationListParams();
  const { address } = params;

  if (address.taskId === null && address.entry) {
    return (
      <>
        <AnnotationListHeader guide="picker" role={address.role} end={{ kind: "none" }} />
        <TaskPicker params={params} />
      </>
    );
  }
  if (address.taskId === null) {
    return (
      <>
        <AnnotationListHeader guide={address.role} role={address.role} end={{ kind: "none" }} />
        <BlockedScreen
          kind="notFound"
          headingLevel={2}
          focusOnMount={false}
          title={t("notSelected.title")}
          description={t("notSelected.description")}
          backTo={DASHBOARD_HREF}
          backLabel={t("notSelected.back")}
        />
      </>
    );
  }
  return (
    <AnnotationListHeader guide={address.role} role={address.role} end={{ kind: "loading" }} />
  );
}
