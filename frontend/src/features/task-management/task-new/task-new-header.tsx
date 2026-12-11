import { useTranslation } from "react-i18next";

/**
 * The page header (ui-design §元件樹 TaskNewHeader, §design token 對應): the
 * serif `h1` 「新增任務」 and the subtitle.
 */
export function TaskNewHeader() {
  const { t } = useTranslation("taskNew");

  return (
    <header>
      <h1 className="mb-(--space-xs) font-(family-name:--font-serif-display) text-(length:--text-h1) leading-(--leading-snug) font-bold text-foreground">
        {t("title")}
      </h1>
      <p className="text-(length:--text-caption) text-muted-foreground">{t("subtitle")}</p>
    </header>
  );
}
