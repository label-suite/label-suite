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

import { isAuthError } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getGetNotificationPreferencesQueryKey,
  useUpdateNotificationPreferences,
} from "@/api/generated/label-suite";
import type { NotificationPreferenceItem } from "@/api/generated/label-suite.schemas";

import type { Notify } from "../notice";

/** One switch of a row. */
export type NotificationChannel = "inAppEnabled" | "emailEnabled";

/** What the section draws and wires up. */
export interface NotificationForm {
  /** The rows as the user has set them. */
  draft: NotificationPreferenceItem[];
  /** The platform did not answer the last save. */
  unavailable: boolean;
  /** A save is under way. */
  submitting: boolean;
  /** Turns one switch of one row. */
  set: (eventKey: string, channel: NotificationChannel, on: boolean) => void;
  /** Sends the whole draft. */
  save: () => void;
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
  const mutation = useUpdateNotificationPreferences();
  const [draft, setDraft] = useState(events);
  const [unavailable, setUnavailable] = useState(false);
  const sending = useRef(false);

  const save = () => {
    if (sending.current) return;
    sending.current = true;
    setUnavailable(false);
    mutation.mutate(
      { data: { events: draft } },
      {
        onSuccess: (result) => {
          queryClient.setQueryData(getGetNotificationPreferencesQueryKey(), result);
          setDraft(result.data.events);
          notify({ variant: "success", message: t("notif.saved") });
        },
        onError: (error) => {
          if (isAuthError(error)) {
            void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
          }
          setUnavailable(true);
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  };

  return {
    draft,
    unavailable,
    submitting: mutation.isPending,
    set: (eventKey, channel, on) => {
      setDraft((rows) =>
        rows.map((row) => (row.eventKey === eventKey ? { ...row, [channel]: on } : row)),
      );
    },
    save,
  };
}
