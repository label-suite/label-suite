import { CircleAlert } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { BlockedScreen } from "@/components/blocked-screen";
import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { showToast, useActiveTabBlocked, useActiveTabFresh } from "@/features/app-shell";
import { useSessionState, type SessionState } from "@/features/auth";
import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import type { ProfileData } from "@/api/generated/label-suite.schemas";
import type { AccountName } from "@/features/account-profile";
import { DASHBOARD_HREF } from "@/lib/route-paths";
import {
  AccessLossProvider,
  EmailChangeView,
  type EmailChangeController,
  type ProfileDataState,
  EmailSentView,
  ProfileHeader,
  ProfileSections,
  ProfileSkeleton,
  useEmailChange,
  useProfileData,
} from "@/features/account-profile";

import { useFocusHeadingWhenLocked } from "./use-focus-heading-when-locked";
import { useProfileTabMarks } from "./use-profile-tab-marks";

const FRAME =
  "mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)";

/** The signed-in account as the sections need it: who it is, whether it is still current, how to refresh it. */
function useProfileAccount(
  user:
    { id: string; name: string; email: string; avatarUrl: string | null; role: string } | undefined,
): (AccountName & { id: string }) | undefined {
  const client = useQueryClient();
  const key = getGetCurrentSessionQueryKey();
  return (
    user && {
      ...user,
      isCurrent: () => {
        const latest = client.getQueryData<SessionState>(key);
        return latest?.kind === "signedIn" && latest.user.id === user.id;
      },
      updateSession: ({ name, avatarUrl }: ProfileData) => {
        client.setQueryData<SessionState>(key, (latest) =>
          latest?.kind === "signedIn" && latest.user.id === user.id
            ? { ...latest, user: { ...latest.user, name, avatarUrl } }
            : latest,
        );
      },
    }
  );
}

/** The page-level failure: the platform did not answer, with the trace id and Retry. */
function ProfileLoadError({ traceId, onRetry }: { traceId: string | null; onRetry: () => void }) {
  const { t } = useTranslation("profile");
  return (
    <Alert variant="error" className="items-center">
      <CircleAlert aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
        <div className="flex min-w-0 flex-col gap-(--space-xs)">
          <span>{t("error.unavailable")}</span>
          <TraceIdLine traceId={traceId} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Props of {@link ProfileReady}. */
interface ProfileReadyProps {
  /** The state once the profile is read. */
  state: Extract<ProfileDataState, { status: "ready" }>;
  /** The signed-in account. */
  account: AccountName & { id: string };
  /** The Email change, which also says which of the three screens shows. */
  emailChange: EmailChangeController;
}

/** The sections, the 「變更電子郵件」 input state or the 「驗證信已寄送」 state. */
function ProfileReady({ state, account, emailChange }: ProfileReadyProps) {
  return (
    <AccessLossProvider value={state.reportAccessLoss}>
      <ProfileReadyScreen state={state} account={account} emailChange={emailChange} />
    </AccessLossProvider>
  );
}

/** Which of the three screens the Email change says is showing. */
function ProfileReadyScreen({ state, account, emailChange }: ProfileReadyProps) {
  if (emailChange.view === "emailChange") {
    return <EmailChangeView hasPassword={state.profile.hasPassword} emailChange={emailChange} />;
  }
  if (emailChange.view === "emailSent") {
    return (
      <EmailSentView canResend={state.profile.emailChangeAvailable} emailChange={emailChange} />
    );
  }
  return (
    <ProfileSections
      key={account.id}
      profile={state.profile}
      account={account}
      preferences={state.preferences}
      googleEnabled={state.googleEnabled}
      notify={showToast}
      emailChange={emailChange}
      locked={!state.canEdit}
    />
  );
}

/**
 * /account/profile (spec 01-04; profile-settings ui-design.md §頁面與路由,
 * §元件樹): a composition layer inside the signed-in shell. The header is
 * always drawn; under it the skeleton until the profile, the notification
 * preferences and the sign-in options have answered, the page-level error
 * banner with Retry when the profile could not be read, or the five sections.
 * The browser title stays 「個人設定」 in every state (design P-D6).
 *
 * The page also holds which screen shows once the profile is read: the
 * sections, the 「變更電子郵件」 input state or the 「驗證信已寄送」 state
 * (email-change ui-design.md §頁面與路由, design decision 12). That is UI state
 * only, never in the URL; the header stays above all three.
 */
export function ProfilePage() {
  const { t } = useTranslation("profile");
  const session = useSessionState();
  const user = session.data?.kind === "signedIn" ? session.data.user : undefined;
  const owner = user?.id;
  const fresh = useActiveTabFresh();
  const blocked = useActiveTabBlocked();
  const state = useProfileData(owner, { fresh, blocked });
  const screen = useProfileTabMarks(state, fresh, blocked);
  const emailChange = useEmailChange(
    owner,
    state.status === "ready" ? state.profile : undefined,
    showToast,
    state.status === "ready" ? state.reportAccessLoss : undefined,
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusHeadingWhenLocked(state.status === "ready" ? !state.canEdit : null, headingRef);
  const account = useProfileAccount(user);
  const documentTitle = t("documentTitle", { ns: "common", page: t("title") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  if (screen === "blockedScreen") {
    return (
      <div className={FRAME}>
        <BlockedScreen
          kind="denied"
          title={t("denied.title")}
          description={t("denied.description")}
          backTo={DASHBOARD_HREF}
          backLabel={t("denied.back")}
        />
      </div>
    );
  }

  return (
    <div className={FRAME}>
      <ProfileHeader headingRef={headingRef} />
      {state.status === "loading" || screen === "leaving" ? <ProfileSkeleton /> : null}
      {state.status === "error" ? (
        <ProfileLoadError traceId={state.traceId} onRetry={state.retry} />
      ) : null}
      {state.status === "ready" && account ? (
        <ProfileReady state={state} account={account} emailChange={emailChange} />
      ) : null}
    </div>
  );
}
