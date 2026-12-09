import { Check, CircleAlert, Info, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { GoogleLinkConfirmation } from "./google-link-confirmation";
import type { Notify } from "../notice";
import { ProfileSectionCard } from "../profile-section-card";
import { useGoogleLink } from "./use-google-link";
import type { GoogleLinkNotice } from "./use-google-link-notice";

/** Props of {@link GoogleLinkSection}. */
export interface GoogleLinkSectionProps {
  /** The caller's profile: whether Google is linked, its Email, whether a local password exists. */
  profile: ProfileData;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** The editing cell is closed: only the title and the current state, as text. */
  locked?: boolean;
}

/** Props of {@link LinkedState}. */
interface LinkedStateProps {
  /** The linked Google account's Email, or null when the platform has not recorded it. */
  googleEmail: string | null;
  /** Whether the account has a local password, so the linked Google account can be changed. */
  changeAvailable: boolean;
  /** The change confirmation while it is open; the change button is hidden meanwhile. */
  confirmation: ReactNode;
  /** 「更換 Google 帳號」: opens the change confirmation. */
  onChange: () => void;
}

/**
 * 「已連結」, the Email when known, then 「更換 Google 帳號」 at the right of
 * that row with a local password, or the muted no-password hint under the
 * Email (under 「已連結」 when no Email is recorded) without one (spec 01-04
 * §連結 Google 帳號 第 11、12 條). The no-unlink line stays below.
 */
function LinkedState({ googleEmail, changeAvailable, confirmation, onChange }: LinkedStateProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div className="flex items-start gap-(--space-sm)">
        <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">{t("google.linked")}</p>
          {googleEmail === null ? null : (
            <p data-testid="google-account-email" className="wrap-anywhere text-muted-foreground">
              {googleEmail}
            </p>
          )}
          {changeAvailable ? null : (
            <p className="text-(length:--text-label) text-muted-foreground">
              {t("google.noPasswordHint")}
            </p>
          )}
        </div>
        {changeAvailable && confirmation === null ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onChange}
            className="shrink-0 rounded-(--radius-sm) font-semibold text-primary"
          >
            {t("google.change")}
          </Button>
        ) : null}
      </div>
      {confirmation}
      <p className="text-(length:--text-label) text-muted-foreground">{t("google.noUnlink")}</p>
    </div>
  );
}

/** Props of {@link GoogleLinkBanner}. */
interface GoogleLinkBannerProps {
  /** The sentence on show. */
  notice: GoogleLinkNotice;
  /** The trace id under the no-response sentence, or null. */
  traceId: string | null;
}

/** The error sentence each failure notice shows. */
const ERROR_SENTENCE = {
  failed: "google.failed",
  changeFailed: "google.changeFailed",
  unavailable: "error.unavailable",
} as const;

/**
 * The one sentence at the top of the section (google-account-change ui-design
 * §橫幅規則): the same-account sentence is information (`role="status"`),
 * every other one an error (`role="alert"`); neither takes focus.
 */
function GoogleLinkBanner({ notice, traceId }: GoogleLinkBannerProps) {
  const { t } = useTranslation("profile");

  if (notice === "changeSame") {
    return (
      <Alert variant="info" role="status">
        <Info aria-hidden="true" />
        <AlertDescription>{t("google.changeSame")}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="error">
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        {t(ERROR_SENTENCE[notice])}
        {notice === "unavailable" ? <TraceIdLine traceId={traceId} /> : null}
      </AlertDescription>
    </Alert>
  );
}

/**
 * The Google link section (ui-design.md §元件樹 GoogleLinkSection, §畫面狀態
 * 連結 Google): the one-time sentence at the top (`role="alert"`, focus left
 * alone), then either the linked state or 「尚未連結」 with the consequence,
 * the entry and, with a local password, the confirmation. The page leaves the
 * section out when the deployment has no Google sign-in.
 */
export function GoogleLinkSection({ profile, notify, locked = false }: GoogleLinkSectionProps) {
  const { t } = useTranslation("profile");
  if (locked) {
    return (
      <ProfileSectionCard id="google-link-section" title={t("google.title")}>
        <LockedGoogleState googleLinked={profile.googleLinked} googleEmail={profile.googleEmail} />
      </ProfileSectionCard>
    );
  }
  return <EditableGoogleLinkSection profile={profile} notify={notify} />;
}

/** Props of {@link LockedGoogleState}. */
interface LockedGoogleStateProps {
  /** Whether a Google account is linked. */
  googleLinked: boolean;
  /** The linked Google account's Email, when the platform has recorded it. */
  googleEmail: string | null;
}

/** The current link state as text: no button, no consequence, no hint (spec 01-04-S182, S203). */
function LockedGoogleState({ googleLinked, googleEmail }: LockedGoogleStateProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium text-foreground">
        {googleLinked ? t("google.linked") : t("google.unlinked")}
      </p>
      {googleLinked && googleEmail !== null ? (
        <p data-testid="google-account-email" className="wrap-anywhere text-muted-foreground">
          {googleEmail}
        </p>
      ) : null}
    </div>
  );
}

/** The editable Google section: the entry, the confirmation and the banner. */
function EditableGoogleLinkSection({ profile, notify }: GoogleLinkSectionProps) {
  const { t } = useTranslation("profile");
  const link = useGoogleLink(profile, notify);
  const confirming = profile.hasPassword && link.step !== "idle";
  const confirmation = confirming ? (
    <GoogleLinkConfirmation link={link} purpose={link.purpose} />
  ) : null;

  return (
    <ProfileSectionCard
      id="google-link-section"
      title={t("google.title")}
      description={t("google.desc")}
    >
      {link.notice === null ? null : (
        <GoogleLinkBanner notice={link.notice} traceId={link.traceId} />
      )}
      {profile.googleLinked ? (
        <LinkedState
          googleEmail={profile.googleEmail}
          changeAvailable={profile.hasPassword}
          confirmation={confirmation}
          onChange={link.open}
        />
      ) : (
        <div className="flex flex-col gap-(--space-md)">
          <p className="font-medium text-foreground">{t("google.unlinked")}</p>
          <Alert variant="info" role="note">
            <Info aria-hidden="true" />
            <AlertDescription>{t("google.consequence")}</AlertDescription>
          </Alert>
          {confirmation ?? (
            <div className="flex flex-col md:flex-row">
              <Button
                type="button"
                variant="outline"
                disabled={link.step === "submitting"}
                onClick={link.open}
                className="w-full md:w-auto"
              >
                {link.step === "submitting" ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="animate-spin motion-reduce:animate-none"
                    />
                    {t("loading")}
                  </>
                ) : (
                  t("google.link")
                )}
              </Button>
            </div>
          )}
        </div>
      )}
    </ProfileSectionCard>
  );
}
