import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link TaskListLoadError}. */
export interface TaskListLoadErrorProps {
  /** Reads again whatever failed (the catalog, the list). */
  onRetry: () => void;
  /** A retry is under way: Retry shows loading and takes no click. */
  retrying: boolean;
}

/**
 * The list or the catalog could not be read (task-list ui-design §元件樹
 * TaskListLoadError; D21; S34, S35): the table-cell empty state with its title
 * in the error colour (`.error-row`) and 「重試」. The backend's message and a
 * trace id have no place here.
 */
export function TaskListLoadError({ onRetry, retrying }: TaskListLoadErrorProps) {
  const { t } = useTranslation("taskList");

  return (
    <Empty
      size="cell"
      title={<span className="text-error">{t("loadError.title")}</span>}
      description={t("loadError.description")}
      action={
        <Button type="button" variant="outline" size="sm" loading={retrying} onClick={onRetry}>
          {retrying ? null : <RefreshCw aria-hidden="true" />}
          {t("loadError.retry")}
        </Button>
      }
    />
  );
}
