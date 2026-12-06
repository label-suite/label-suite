import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { NotificationPreferenceItem } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { FieldMessage } from "../field-message";
import type { Notify } from "../notice";
import { NotificationMatrix } from "./notification-matrix";
import { ProfileSectionCard } from "../profile-section-card";
import { SubmitButton } from "../submit-button";
import { useNotificationForm } from "./use-notification-form";
import type { PreferencesState } from "../use-profile-data";

/** Props of {@link NotificationSection}. */
export interface NotificationSectionProps {
  /** The preferences read, its failure, or a retry in progress. */
  preferences: PreferencesState;
  /** Shows a toast in the shell. */
  notify: Notify;
}

/** Props of {@link NotificationForm}. */
interface NotificationFormProps {
  /** The rows the backend answered with. */
  events: NotificationPreferenceItem[];
  /** Shows a toast in the shell. */
  notify: Notify;
}

/** The table, the section's sentence and 「儲存設定」. */
function NotificationForm({ events, notify }: NotificationFormProps) {
  const { t } = useTranslation("profile");
  const form = useNotificationForm(events, notify);
  const alertId = useId();

  return (
    <div className="flex flex-col gap-(--space-md)">
      <NotificationMatrix rows={form.draft} disabled={form.submitting} onChange={form.set} />
      <FieldMessage
        id={alertId}
        message={form.unavailable ? t("error.unavailable") : undefined}
        traceId={form.traceId}
      />
      <div className="flex flex-col md:flex-row md:justify-end">
        <SubmitButton type="button" submitting={form.submitting} onClick={form.save}>
          {t("notif.save")}
        </SubmitButton>
      </div>
    </div>
  );
}

/**
 * The notification section (ui-design.md §元件樹 NotificationSection, §畫面狀態
 * 通知設定): the table of switches and 「儲存設定」 once the preferences are
 * read; six placeholder rows while a retry runs; a retryable sentence and no
 * switch when they could not be read. It holds no link to another page.
 */
export function NotificationSection({ preferences, notify }: NotificationSectionProps) {
  const { t } = useTranslation("profile");
  const alertId = useId();

  return (
    <ProfileSectionCard
      id="notification-section"
      title={t("notif.title")}
      description={t("notif.desc")}
    >
      {preferences.status === "ready" ? (
        <NotificationForm events={preferences.events} notify={notify} />
      ) : null}
      {preferences.status === "loading" ? (
        <div aria-busy="true" className="flex flex-col gap-(--space-sm)">
          {Array.from({ length: 6 }, (_, row) => (
            <Skeleton key={row} className="h-12 w-full" />
          ))}
        </div>
      ) : null}
      {preferences.status === "error" ? (
        <div className="flex flex-col items-start gap-(--space-sm)">
          <FieldMessage
            id={alertId}
            message={t("error.unavailable")}
            traceId={preferences.traceId}
          />
          <Button type="button" variant="outline" size="sm" onClick={preferences.retry}>
            {t("retry")}
          </Button>
        </div>
      ) : null}
    </ProfileSectionCard>
  );
}
