import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { AppearanceSection } from "./appearance-section";
import { GoogleLinkSection } from "./google-link/google-link-section";
import type { AccountName, Notify } from "./notice";
import { NotificationSection } from "./notification-preferences/notification-section";
import { PasswordSection } from "./password-section";
import { ProfileInfoSection } from "./profile-info-section";
import type { EmailChangeController } from "./email-change/use-email-change";
import type { PreferencesState } from "./use-profile-data";

/** Props of {@link ProfileSections}. */
export interface ProfileSectionsProps {
  /** The caller's stored profile. */
  profile: ProfileData;
  /** The signed-in account from the session cache, for the avatar initials. */
  account: AccountName;
  /** The notification preferences read, or its failure. */
  preferences: PreferencesState;
  /** Whether the deployment has Google sign-in; without it the fifth section is not drawn. */
  googleEnabled: boolean;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** The page's Email change, for the Email row. */
  emailChange: EmailChangeController;
  /** The editing cell is closed: the notice shows and four sections lock (`!canEdit`). */
  locked?: boolean;
}

/**
 * The five sections, in the spec's order (spec account-profile 「個人設定頁依序
 * 顯示區塊」; ui-design.md §元件樹): profile, preferences, password,
 * notifications and Google. The Google section is left out when the
 * deployment has no Google sign-in (01-04-S68).
 */
export function ProfileSections({
  profile,
  account,
  preferences,
  googleEnabled,
  notify,
  emailChange,
  locked = false,
}: ProfileSectionsProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-(--space-lg)">
      {locked ? (
        <Alert variant="info">
          <Info aria-hidden="true" />
          <AlertDescription>{t("locked.notice")}</AlertDescription>
        </Alert>
      ) : null}
      <ProfileInfoSection
        profile={profile}
        account={account}
        notify={notify}
        emailChange={emailChange}
        locked={locked}
      />
      <AppearanceSection />
      <PasswordSection hasPassword={profile.hasPassword} notify={notify} locked={locked} />
      <NotificationSection preferences={preferences} notify={notify} />
      {googleEnabled ? (
        <GoogleLinkSection profile={profile} notify={notify} locked={locked} />
      ) : null}
    </div>
  );
}
