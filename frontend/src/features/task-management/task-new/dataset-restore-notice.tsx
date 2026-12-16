import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

/**
 * The note above the current step's card when a reload could not bring the
 * dataset's files back (ui-design §重新整理後的還原, E11; clarification Q2):
 * Alert's info style; the rest of the page is restored, and choosing the
 * files again lifts it.
 */
export function DatasetRestoreNotice() {
  const { t } = useTranslation("taskNew");
  return (
    <Alert variant="info" role="note" data-testid="dataset-restore-notice">
      <CircleAlert aria-hidden="true" />
      <AlertDescription>{t("restore.dataset")}</AlertDescription>
    </Alert>
  );
}
