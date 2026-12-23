import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link AnnotationLoadError}. */
export interface AnnotationLoadErrorProps {
  /** Reads again whatever failed. */
  onRetry: () => void;
  /** A retry is under way: Retry shows loading and takes no click. */
  retrying: boolean;
}

/**
 * The task or the list could not be read (annotation-list-shell ui-design
 * §畫面狀態): the table-cell empty state with its title in the error colour and
 * 「重試」. It says nothing of rows, counts or test sets, and the backend's
 * message has no place here.
 */
export function AnnotationLoadError({ onRetry, retrying }: AnnotationLoadErrorProps) {
  const { t } = useTranslation("annotationList");

  return (
    <div data-testid="list-load-error">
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
    </div>
  );
}
