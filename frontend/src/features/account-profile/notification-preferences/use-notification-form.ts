/**
 * The notification section's draft and save (spec notification-preferences
 * 「儲存通知偏好且跨裝置一致」; ui-design.md §資料來源 儲存通知偏好). The draft
 * starts from the answer and changes only on this page; Save sends the whole
 * set at once. A success writes the answer back to the preferences cache; a
 * failure keeps every switch as the user left it and shows one sentence.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { isAccessLoss, traceIdOf } from "@/api/api-error";
import {
  getGetNotificationPreferencesQueryKey,
  useUpdateNotificationPreferences,
} from "@/api/generated/label-suite";
import type { NotificationPreferenceItem } from "@/api/generated/label-suite.schemas";

import { useUnsentContent } from "@/lib/unsent-content";

import { useReportAccessLoss } from "../access-loss-report";
import type { Notify } from "../notice";

/** One switch of a row. */
export type NotificationChannel = "inAppEnabled" | "emailEnabled";

/** What the section draws and wires up. */
export interface NotificationForm {
  /** The rows as the user has set them. */
  draft: NotificationPreferenceItem[];
  /** The platform did not answer the last save. */
  unavailable: boolean;
  /** The failed save's trace id under that sentence, or null. */
  traceId: string | null;
  /** A save is under way. */
  submitting: boolean;
  /** Turns one switch of one row. */
  set: (eventKey: string, channel: NotificationChannel, on: boolean) => void;
  /** Sends the whole draft. */
  save: () => void;
}

/** Whether a switch stands otherwise than stored. */
function differs(
  draft: readonly NotificationPreferenceItem[],
  stored: readonly NotificationPreferenceItem[],
): boolean {
  return JSON.stringify(draft) !== JSON.stringify(stored);
}

/**
 * Holds the draft and sends it.
 *
 * @param events The rows the backend answered with, in its order.
 * @param notify Shows the success toast.
 */
export function useNotificationForm(
  events: NotificationPreferenceItem[],
  notify: Notify,
): NotificationForm {
  const { t } = useTranslation("profile");
  const queryClient = useQueryClient();
  const reportAccessLoss = useReportAccessLoss();
  const [draft, setDraft] = useState(events);
  const unsent = useUnsentContent(differs(draft, events));
  const mutation = useUpdateNotificationPreferences({ request: { onSent: unsent.onSent } });
  // The sentence and its trace id live in one value, so one never outlives the other.
  const [failure, setFailure] = useState<{ traceId: string | null } | null>(null);
  const sending = useRef(false);

  const save = () => {
    if (sending.current) return;
    sending.current = true;
    setFailure(null);
    mutation.mutate(
      { data: { events: draft } },
      {
        onSuccess: (result) => {
          queryClient.setQueryData(getGetNotificationPreferencesQueryKey(), result);
          setDraft(result.data.events);
          notify({ variant: "success", message: t("notif.saved") });
        },
        onError: (error) => {
          if (isAccessLoss(error)) {
            // The page rechecks and swaps screens; the switches go back and no sentence is shown.
            setDraft(events);
            reportAccessLoss();
            return;
          }
          setFailure({ traceId: traceIdOf(error) });
        },
        onSettled: () => {
          sending.current = false;
          unsent.onSettled();
        },
      },
    );
  };

  return {
    draft,
    unavailable: failure !== null,
    traceId: failure?.traceId ?? null,
    submitting: mutation.isPending,
    set: (eventKey, channel, on) => {
      setDraft((rows) =>
        rows.map((row) => (row.eventKey === eventKey ? { ...row, [channel]: on } : row)),
      );
    },
    save,
  };
}
