import { useTranslation } from "react-i18next";

/**
 * The page header (role-settings ui-design §元件樹 RoleSettingsHeader): the
 * serif title 「角色設定」 over the subtitle, laid out like
 * user-management/user-management-header.tsx.
 */
export function RoleSettingsHeader() {
  const { t } = useTranslation("admin");

  return (
    <header>
      <h1 className="mb-(--space-xs) font-(family-name:--font-serif-display) text-(length:--text-h2) leading-(--leading-snug) font-bold text-foreground">
        {t("roleSettings.title")}
      </h1>
      <p className="text-(length:--text-caption) text-muted-foreground">
        {t("roleSettings.subtitle")}
      </p>
    </header>
  );
}
