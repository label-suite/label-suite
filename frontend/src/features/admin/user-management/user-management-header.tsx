import { useTranslation } from "react-i18next";

/**
 * The page header (user-management ui-design §元件樹 UserManagementHeader):
 * the serif title and the subtitle, written like ProfileHeader and
 * DashboardHeader (F5 does not share them yet; design token table: --text-h2).
 */
export function UserManagementHeader() {
  const { t } = useTranslation("admin");

  return (
    <header>
      <h1 className="mb-(--space-xs) font-(family-name:--font-serif-display) text-(length:--text-h2) leading-(--leading-snug) font-bold text-foreground">
        {t("title")}
      </h1>
      <p className="text-(length:--text-caption) text-muted-foreground">{t("subtitle")}</p>
    </header>
  );
}
