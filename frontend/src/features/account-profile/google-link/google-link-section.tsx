import { Check, CircleAlert, Info, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProfileData } from "@/api/generated/label-suite.schemas";
import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { GoogleLinkConfirmation } from "./google-link-confirmation";
import type { Notify } from "../notice";
import { ProfileSectionCard } from "../profile-section-card";
import { useGoogleLink } from "./use-google-link";

/** Props of {@link GoogleLinkSection}. */
export interface GoogleLinkSectionProps {
  /** The caller's profile: whether Google is linked, its Email, whether a local password exists. */
  profile: ProfileData;
  /** Shows a toast in the shell. */
  notify: Notify;
}

/** Props of {@link LinkedState}. */
interface LinkedStateProps {
  /** The linked Google account's Email, or null when the platform has not recorded it. */
  googleEmail: string | null;
}

/** 「已連結」, the Email when known, and the no-unlink line; no control at all. */
function LinkedState({ googleEmail }: LinkedStateProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div className="flex items-start gap-(--space-sm)">
        <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
        <div>
          <p className="font-medium text-foreground">{t("google.linked")}</p>
          {googleEmail === null ? null : (
            <p data-testid="google-account-email" className="wrap-anywhere text-muted-foreground">
              {googleEmail}
            </p>
          )}
        </div>
      </div>
      <p className="text-(length:--text-label) text-muted-foreground">{t("google.noUnlink")}</p>
    </div>
  );
}

/**
 * The Google link section (ui-design.md §元件樹 GoogleLinkSection, §畫面狀態
 * 連結 Google): the one-time sentence at the top (`role="alert"`, focus left
 * alone), then either the linked state or 「尚未連結」 with the consequence,
 * the entry and, with a local password, the confirmation. The page leaves the
 * section out when the deployment has no Google sign-in.
 */
export function GoogleLinkSection({ profile, notify }: GoogleLinkSectionProps) {
  const { t } = useTranslation("profile");
  const link = useGoogleLink(profile.hasPassword, notify);
  const confirming = profile.hasPassword && link.step !== "idle";

  return (
    <ProfileSectionCard
      id="google-link-section"
      title={t("google.title")}
      description={t("google.desc")}
    >
      {link.notice === null ? null : (
        <Alert variant="error">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>
            {link.notice === "failed" ? t("google.failed") : t("error.unavailable")}
            {link.notice === "unavailable" ? <TraceIdLine traceId={link.traceId} /> : null}
          </AlertDescription>
        </Alert>
      )}
      {profile.googleLinked ? (
        <LinkedState googleEmail={profile.googleEmail} />
      ) : (
        <div className="flex flex-col gap-(--space-md)">
          <p className="font-medium text-foreground">{t("google.unlinked")}</p>
          <Alert variant="info" role="note">
            <Info aria-hidden="true" />
            <AlertDescription>{t("google.consequence")}</AlertDescription>
          </Alert>
          {confirming ? (
            <GoogleLinkConfirmation link={link} />
          ) : (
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
