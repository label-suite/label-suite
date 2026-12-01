import { useTranslation } from "react-i18next";

/**
 * The profile settings page header (spec account-profile 「個人設定頁依序顯示
 * 區塊」; ui-design.md §元件樹 ProfileHeader): the page's only h1 and its
 * subtitle. It follows features/dashboard's header; the two are alike but not
 * yet worth a shared component (frontend-agent-rules F5).
 */
export function ProfileHeader() {
  const { t } = useTranslation("profile");

  return (
    <header>
      <h1 className="mb-(--space-xs) font-(family-name:--font-serif-display) text-(length:--text-h2) leading-(--leading-snug) font-bold text-foreground">
        {t("title")}
      </h1>
      <p className="text-(length:--text-caption) text-muted-foreground">{t("subtitle")}</p>
    </header>
  );
}
