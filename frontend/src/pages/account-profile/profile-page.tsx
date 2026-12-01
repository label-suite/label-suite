import { CircleAlert } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { showToast } from "@/features/app-shell";
import { useSessionState } from "@/features/auth";
import {
  ProfileHeader,
  ProfileSections,
  ProfileSkeleton,
  useProfileData,
} from "@/features/account-profile";

/**
 * /account/profile (spec 01-04; profile-settings ui-design.md §頁面與路由,
 * §元件樹): a composition layer inside the signed-in shell. The header is
 * always drawn; under it the skeleton until the profile, the notification
 * preferences and the sign-in options have answered, the page-level error
 * banner with Retry when the profile could not be read, or the five sections.
 * The browser title stays 「個人設定」 in every state (design P-D6).
 */
export function ProfilePage() {
  const { t } = useTranslation("profile");
  const state = useProfileData();
  const session = useSessionState();
  const account = session.data?.kind === "signedIn" ? session.data.user : { name: "", email: "" };
  const documentTitle = t("documentTitle", { ns: "common", page: t("title") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)">
      <ProfileHeader />
      {state.status === "loading" ? <ProfileSkeleton /> : null}
      {state.status === "error" ? (
        <Alert variant="error" className="items-center">
          <CircleAlert aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
            <span>{t("error.unavailable")}</span>
            <Button type="button" variant="outline" size="sm" onClick={state.retry}>
              {t("retry")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {state.status === "ready" ? (
        <ProfileSections
          profile={state.profile}
          account={account}
          preferences={state.preferences}
          googleEnabled={state.googleEnabled}
          notify={showToast}
        />
      ) : null}
    </div>
  );
}
