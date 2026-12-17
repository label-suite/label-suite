import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";

/**
 * A tab whose content has not landed yet — annotation progress, annotation
 * results and the work log (clarification Q3; ui-design W1): one card with
 * one sentence, never an empty state or a load error.
 */
export function TabNotAvailable() {
  const { t } = useTranslation("taskDetail");

  return (
    <Card className="px-(--space-lg)">
      <p className="text-(length:--text-caption) text-muted-foreground">{t("notAvailable")}</p>
    </Card>
  );
}
