/**
 * The single entry point to day.js (frontend-agent-rules F10, design D12).
 *
 * Server instants are shown in the viewer's device time zone; no time zone is
 * hard-coded here. A calendar day (`YYYY-MM-DD`) is not an instant: it is
 * counted at midnight UTC, so no time zone can move it by a day.
 */
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone";
import utc from "dayjs/plugin/utc";

dayjs.extend(utc);
dayjs.extend(timezone);

/** Formats a UTC offset in minutes as `UTC+8`, `UTC-5`, `UTC+0` or `UTC+5:30`. */
function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absolute = Math.abs(offsetMinutes);
  const hours = Math.floor(absolute / 60);
  const minutes = absolute % 60;
  const minutePart = minutes === 0 ? "" : `:${String(minutes).padStart(2, "0")}`;
  return `UTC${sign}${String(hours)}${minutePart}`;
}

/**
 * Formats an ISO 8601 UTC instant for the dev pages as
 * `YYYY-MM-DD HH:mm:ss（UTC±H）`, where the bracket shows the offset in effect
 * at that instant in the given time zone.
 *
 * @param value An ISO 8601 UTC instant, e.g. `2026-11-20T08:15:30.123Z`.
 * @param timeZone An IANA time zone; defaults to the zone the device reports.
 */
export function formatDevCheckTime(value: string, timeZone?: string): string {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local = dayjs.utc(value).tz(zone);
  return `${local.format("YYYY-MM-DD HH:mm:ss")}（${formatOffset(local.utcOffset())}）`;
}

/**
 * The IANA name of the time zone the device reports, as it reports it (old
 * names too); `UTC` when it cannot tell. Some browsers then report nothing,
 * others the name `Etc/Unknown`, which no clock knows.
 */
export function deviceTimeZone(): string {
  const reported = Intl.DateTimeFormat().resolvedOptions().timeZone as string | undefined;
  return reported === undefined || reported === "" || reported === "Etc/Unknown" ? "UTC" : reported;
}

/**
 * Formats an ISO 8601 UTC instant as the calendar date `YYYY-MM-DD` in the
 * device's time zone (user-management: the account's creation date).
 *
 * @param value An ISO 8601 UTC instant.
 * @param timeZone An IANA time zone; defaults to the zone the device reports.
 */
export function formatLocalDate(value: string, timeZone?: string): string {
  return dayjs
    .utc(value)
    .tz(timeZone ?? deviceTimeZone())
    .format("YYYY-MM-DD");
}

/**
 * Formats an ISO 8601 UTC instant as `YYYY-MM-DD HH:mm` in the device's time
 * zone (user-management: when a recorded change happened, spec 06-01-S57).
 *
 * @param value An ISO 8601 UTC instant.
 * @param timeZone An IANA time zone; defaults to the zone the device reports.
 */
export function formatLocalDateTime(value: string, timeZone?: string): string {
  return dayjs
    .utc(value)
    .tz(timeZone ?? deviceTimeZone())
    .format("YYYY-MM-DD HH:mm");
}

/**
 * Formats an ISO 8601 UTC instant as `MM/DD HH:mm` in the device's time zone
 * (spec 04-02 §自動儲存狀態: when an answer was last saved).
 *
 * @param value An ISO 8601 UTC instant.
 * @param timeZone An IANA time zone; defaults to the zone the device reports.
 */
export function formatLocalMonthDayTime(value: string, timeZone?: string): string {
  return dayjs
    .utc(value)
    .tz(timeZone ?? deviceTimeZone())
    .format("MM/DD HH:mm");
}

/** The day it is on the device, as `YYYY-MM-DD`. */
export function deviceToday(): string {
  return formatLocalDate(new Date().toISOString());
}

/** The calendar day `count` days after `day`, before it when negative. */
export function addDays(day: string, count: number): string {
  return dayjs.utc(day).add(count, "day").format("YYYY-MM-DD");
}

/** The same day `count` months later, or that month's last day where it has no such day. */
export function addMonths(day: string, count: number): string {
  return dayjs.utc(day).add(count, "month").format("YYYY-MM-DD");
}

/** What a calendar needs to know to draw one month. */
export interface CalendarMonth {
  /** The year. */
  year: number;
  /** The month, 1 to 12. */
  month: number;
  /** The weekday its first day is on, Sunday being 0. */
  firstWeekday: number;
  /** How many days it has. */
  days: number;
}

/** The month the calendar day `day` is in. */
export function monthOf(day: string): CalendarMonth {
  const first = dayjs.utc(day).startOf("month");
  return {
    year: first.year(),
    month: first.month() + 1,
    firstWeekday: first.day(),
    days: first.daysInMonth(),
  };
}
