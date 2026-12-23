import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/**
 * Nothing to pick (annotation-list-shell ui-design §挑任務): the panel with a
 * title, the sentence on how tasks get here, and the way back to the
 * dashboard. It does not say whether there is no role or the task is not
 * published yet, and it never sends anyone away by itself.
 */
export function TaskPickerEmpty() {
  const { t } = useTranslation("annotationList");

  return (
    <div role="status" data-testid="list-task-picker-empty">
      <Empty
        title={t("picker.empty.title")}
        description={t("picker.empty.description")}
        action={
          <Button asChild variant="outline" size="md">
            <Link to={DASHBOARD_HREF}>{t("picker.empty.back")}</Link>
          </Button>
        }
      />
    </div>
  );
}
