import { useTranslation } from "react-i18next";

import type { ProfileData } from "@/api/generated/label-suite.schemas";

import type { AccountName, Notify } from "./notice";
import { ProfileInfoSection } from "./profile-info-section";
import { ProfileSectionCard } from "./profile-section-card";

/** Props of {@link ProfileSections}. */
export interface ProfileSectionsProps {
  /** The caller's stored profile. */
  profile: ProfileData;
  /** The signed-in account from the session cache, for the avatar initials. */
  account: AccountName;
  /** Whether the deployment has Google sign-in; without it the fifth section is not drawn. */
  googleEnabled: boolean;
  /** Shows a toast in the shell. */
  notify: Notify;
}

/**
 * The five sections, in the spec's order (spec account-profile 「個人設定頁依序
 * 顯示區塊」; ui-design.md §元件樹): profile, preferences, password,
 * notifications and Google. The Google section is left out when the
 * deployment has no Google sign-in (01-04-S68).
 */
export function ProfileSections({ profile, account, googleEnabled, notify }: ProfileSectionsProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-(--space-lg)">
      <ProfileInfoSection profile={profile} account={account} notify={notify} />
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
