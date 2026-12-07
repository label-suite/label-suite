import { useTranslation } from "react-i18next";

import type { NotificationPreferenceItem } from "@/api/generated/label-suite.schemas";
import { Switch } from "@/components/ui/switch";

import type { NotificationChannel } from "./use-notification-form";

/** Props of {@link NotificationMatrix}. */
export interface NotificationMatrixProps {
  /** The rows to draw, in the order the backend sent. */
  rows: NotificationPreferenceItem[];
  /** Every switch is disabled (while saving). */
  disabled: boolean;
  /** Turns one switch of one row. */
  onChange: (eventKey: string, channel: NotificationChannel, on: boolean) => void;
}

/** The two channels, as column order and locale keys. */
const CHANNELS: readonly { channel: NotificationChannel; labelKey: string }[] = [
  { channel: "inAppEnabled", labelKey: "notif.inApp" },
  { channel: "emailEnabled", labelKey: "notif.email" },
];

/**
 * The events × channels table (ui-design.md §元件樹 NotificationMatrix, §a11y):
 * a real table with a caption and header cells. One row per answered event,
 * in the answer's order; each event's name and trigger are looked up by its
 * key, so no event is written into the screen (Hard Rule 5). Each switch is
 * named 「事件 — 方式」. The two switch columns keep a fixed 90px, so a narrow
 * screen wraps the event text instead of scrolling sideways.
 */
export function NotificationMatrix({ rows, disabled, onChange }: NotificationMatrixProps) {
  const { t } = useTranslation("profile");

  return (
    <table className="w-full table-fixed border-collapse text-(length:--text-caption)">
      <caption className="sr-only">{t("notif.title")}</caption>
      <thead>
        <tr className="border-b border-border text-left text-muted-foreground">
          <th scope="col" className="py-(--space-sm) pr-(--space-sm) font-medium">
            {t("notif.event")}
          </th>
          {CHANNELS.map(({ channel, labelKey }) => (
            // The 90px channel column width has no matching size token.
            <th
              key={channel}
              scope="col"
              className="w-[90px] py-(--space-sm) text-center font-medium"
            >
              {t(labelKey)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const name = t(`notif.events.${row.eventKey}.name`);
          return (
            <tr key={row.eventKey} className="border-b border-border last:border-b-0">
              <th scope="row" className="py-(--space-md) pr-(--space-sm) text-left font-normal">
                <p className="font-medium wrap-anywhere text-foreground">{name}</p>
                <span className="text-(length:--text-label) wrap-anywhere text-muted-foreground">
                  {t(`notif.events.${row.eventKey}.trigger`)}
                </span>
              </th>
              {CHANNELS.map(({ channel, labelKey }) => (
                <td key={channel} className="py-(--space-md) text-center">
                  <Switch
                    checked={row[channel]}
                    disabled={disabled}
                    aria-label={t("notif.toggleLabel", { event: name, channel: t(labelKey) })}
                    onCheckedChange={(on) => {
                      onChange(row.eventKey, channel, on);
                    }}
                  />
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
