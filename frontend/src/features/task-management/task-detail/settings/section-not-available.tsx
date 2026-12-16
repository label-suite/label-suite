import { useTranslation } from "react-i18next";

/**
 * The body of the three sections #766 fills (ui-design W1; spec task-settings
 * 「尚未開放的三個區塊只有標題列與暫時說明」): one sentence, never a field or an
 * empty state.
 */
export function SectionNotAvailable() {
  const { t } = useTranslation("taskDetail");
  return (
    <p className="text-(length:--text-caption) text-muted-foreground">
      {t("settings.notAvailable")}
    </p>
  );
}
