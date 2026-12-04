import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { ContentTab, ContentTabs } from "@/components/ui/content-tabs";
import { ROLE_SETTINGS_HREF, USER_MANAGEMENT_HREF } from "@/lib/route-paths";

/** The two admin pages the tabs switch between. */
export type AdminTabKey = "userManagement" | "roleSettings";

/** Props of {@link AdminTabs}. */
export interface AdminTabsProps {
  /** The page the tabs sit on; that tab is the current one. */
  current: AdminTabKey;
}

const TABS = [
  { key: "userManagement", href: USER_MANAGEMENT_HREF },
  { key: "roleSettings", href: ROLE_SETTINGS_HREF },
] as const satisfies readonly { key: AdminTabKey; href: string }[];

/**
 * The admin pages' tab row (user-management ui-design §元件樹 AdminTabs; spec
 * 06-01 §存取與分頁切換): 「使用者管理」 and 「角色設定」 as links, the current
 * one selected. 06-02 uses the same row, so it lives at the feature root.
 * Until 06-02 lands the role settings address is not registered and falls
 * through `/` to the dashboard (clarification Q3).
 */
export function AdminTabs({ current }: AdminTabsProps) {
  const { t } = useTranslation("admin");

  return (
    <ContentTabs aria-label={t("tabs.label")}>
      {TABS.map((tab) => (
        <ContentTab key={tab.key} active={tab.key === current} asChild>
          <Link to={tab.href}>{t(`tabs.${tab.key}`)}</Link>
        </ContentTab>
      ))}
    </ContentTabs>
  );
}
