import { useTranslation } from "react-i18next";

import { ProfileSectionCard } from "./profile-section-card";

/** Props of {@link ProfileSections}. */
export interface ProfileSectionsProps {
  /** Whether the deployment has Google sign-in; without it the fifth section is not drawn. */
  googleEnabled: boolean;
}

/**
 * The five sections, in the spec's order (spec account-profile 「個人設定頁依序
 * 顯示區塊」; ui-design.md §元件樹): profile, preferences, password,
 * notifications and Google. The Google section is left out when the
 * deployment has no Google sign-in (01-04-S68).
 */
export function ProfileSections({ googleEnabled }: ProfileSectionsProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-(--space-lg)">
      <ProfileSectionCard
        id="profile-section"
        title={t("info.title")}
        description={t("info.desc")}
      />
      <ProfileSectionCard
        id="preferences-section"
        title={t("appearance.title")}
        description={t("appearance.desc")}
      />
      <ProfileSectionCard
        id="password-section"
        title={t("password.title")}
        description={t("password.desc")}
      />
      <ProfileSectionCard
        id="notification-section"
        title={t("notif.title")}
        description={t("notif.desc")}
      />
      {googleEnabled ? (
        <ProfileSectionCard
          id="google-link-section"
          title={t("google.title")}
          description={t("google.desc")}
        />
      ) : null}
    </div>
  );
}
