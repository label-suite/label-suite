import { CircleAlert, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link TaskNewLoadError}. */
export interface TaskNewLoadErrorProps {
  /** Reads the creation options again. */
  onRetry: () => void;
  /** A retry is under way: Retry shows loading and takes no click (UXC-06). */
  retrying: boolean;
}

/**
 * The creation options could not be read on the first arrival, for a reason
 * other than a lost permission (ui-design §畫面狀態 error; clarification Q17):
 * a panel with the error icon, the title, the description and 「重試」. The
 * backend's message is not shown.
 */
export function TaskNewLoadError({ onRetry, retrying }: TaskNewLoadErrorProps) {
  const { t } = useTranslation("taskNew");

  return (
    <Empty
      icon={CircleAlert}
      title={t("loadError.title")}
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
