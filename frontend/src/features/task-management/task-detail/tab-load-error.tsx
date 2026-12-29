import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Props of {@link TabLoadError}. */
export interface TabLoadErrorProps {
  /** Reads the whole page again (clarification Q16). */
  onRetry: () => void;
  /** The Retry button, for a tab that hands the focus to it. */
  retryRef?: Ref<HTMLButtonElement>;
}

/**
 * One tab's own read failed (ui-design §元件樹 TabLoadError; spec 03-03
 * §載入中 第 4、5 條): only this tab's content area says so, and Retry reads
 * the whole page again without reloading the browser.
 */
export function TabLoadError({ onRetry, retryRef }: TabLoadErrorProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <Card className="items-start gap-(--space-md) px-(--space-lg)">
      <h2 className="text-(length:--text-body) font-bold text-foreground">{t("tabError.title")}</h2>
      <p role="alert" className="text-(length:--text-meta) text-muted-foreground">
        {t("tabError.description")}
      </p>
      <Button ref={retryRef} type="button" variant="outline" onClick={onRetry}>
        {t("tabError.retry")}
      </Button>
    </Card>
  );
}
