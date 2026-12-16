import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Props of {@link TaskPageLoadError}. */
export interface TaskPageLoadErrorProps {
  /** Reads the whole page again (clarification Q16). */
  onRetry: () => void;
}

/**
 * The task could not be read (approved screen 1; spec 03-03 §載入中 第 2 條):
 * the title, the description and an outline Retry, stacked and left-aligned.
 * Retry reads the page's data again; the browser is not reloaded.
 */
export function TaskPageLoadError({ onRetry }: TaskPageLoadErrorProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <Card
      role="alert"
      data-testid="task-page-load-error"
      className="items-start gap-(--space-md) px-(--space-lg)"
    >
      <h2 className="text-(length:--text-body) font-bold text-foreground">
        {t("pageError.title")}
      </h2>
      <p className="text-(length:--text-meta) text-muted-foreground">
        {t("pageError.description")}
      </p>
      <Button type="button" variant="outline" onClick={onRetry}>
        {t("pageError.retry")}
      </Button>
    </Card>
  );
}
