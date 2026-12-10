import { useTranslation } from "react-i18next";

/**
 * The page header (task-list ui-design §元件樹 TaskListHeader): the serif
 * title 「任務列表」 and the subtitle, written like the other list pages'
 * headers (design token table: --text-h2). New Task lives in the toolbar, not here.
 */
export function TaskListHeader() {
  const { t } = useTranslation("taskList");

  return (
    <header>
      <h1 className="mb-(--space-xs) font-(family-name:--font-serif-display) text-(length:--text-h2) leading-(--leading-snug) font-bold text-foreground">
        {t("title")}
      </h1>
      <p className="text-(length:--text-caption) text-muted-foreground">{t("subtitle")}</p>
    </header>
  );
}
