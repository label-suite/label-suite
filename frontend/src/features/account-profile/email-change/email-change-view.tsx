import { useTranslation } from "react-i18next";

import { BackToProfileLink } from "./back-to-profile-link";
import { EmailChangeForm } from "./email-change-form";
import { ProfileSectionCard } from "../profile-section-card";
import type { EmailChangeController } from "./use-email-change";

/** Props of {@link EmailChangeView}. */
export interface EmailChangeViewProps {
  /** Whether the account has a local password to confirm. */
  hasPassword: boolean;
  /** The page's Email change. */
  emailChange: EmailChangeController;
}

/**
 * The 「變更電子郵件」 input state (prototype `#emailChangeState`; ui-design.md
 * §元件樹 EmailChangeView): it replaces the profile sections inside the same
 * route, with the quiet way back above one card holding the form.
 */
export function EmailChangeView({ hasPassword, emailChange }: EmailChangeViewProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-(--space-md)">
      <BackToProfileLink onBack={emailChange.back} />
      <ProfileSectionCard
        id="email-change-section"
        title={t("emailChange.title")}
        description={t("emailChange.desc")}
      >
        <EmailChangeForm
          hasPassword={hasPassword}
          form={emailChange.form}
          onBack={emailChange.back}
        />
      </ProfileSectionCard>
    </div>
  );
}
