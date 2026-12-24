import { afterEach, describe, expect, it, vi } from "vitest";

import * as dateModule from "./date";
import {
  addDays,
  addMonths,
  deviceTimeZone,
  deviceToday,
  formatDevCheckTime,
  formatLocalDate,
  formatLocalDateTime,
  formatLocalMonthDayTime,
  monthOf,
} from "./date";

const INSTANT = "2026-11-20T08:15:30.123Z";

describe("formatDevCheckTime", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the same instant in each device's local time (Taipei and New York)", () => {
    expect(formatDevCheckTime(INSTANT, "Asia/Taipei")).toBe("2026-11-20 16:15:30（UTC+8）");
    expect(formatDevCheckTime(INSTANT, "America/New_York")).toBe("2026-11-20 03:15:30（UTC-5）");
  });

  it("moves the date forward when the conversion crosses midnight", () => {
    expect(formatDevCheckTime("2026-11-20T17:30:00Z", "Asia/Taipei")).toBe(
      "2026-11-21 01:30:00（UTC+8）",
    );
  });

  it("shows the offset in effect at that instant during daylight saving time", () => {
    expect(formatDevCheckTime("2026-07-01T12:00:00Z", "America/New_York")).toBe(
      "2026-07-01 08:00:00（UTC-4）",
    );
  });

  it("shows a zero offset as UTC+0", () => {
    expect(formatDevCheckTime(INSTANT, "UTC")).toBe("2026-11-20 08:15:30（UTC+0）");
  });

  it("shows a non-whole-hour offset with minutes", () => {
    expect(formatDevCheckTime(INSTANT, "Asia/Kolkata")).toBe("2026-11-20 13:45:30（UTC+5:30）");
  });

  it("uses the time zone the device reports when none is given", () => {
    // Override only the reported time zone; the real Intl.DateTimeFormat stays
    // in place because day.js converts through its formatToParts.
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "America/New_York",
    });

    expect(formatDevCheckTime(INSTANT)).toBe("2026-11-20 03:15:30（UTC-5）");
  });

  it("exports the formatters, the device's zone and the calendar arithmetic, and nothing else", () => {
    expect(Object.keys(dateModule).sort()).toEqual([
      "addDays",
      "addMonths",
      "deviceTimeZone",
      "deviceToday",
      "formatDevCheckTime",
      "formatLocalDate",
      "formatLocalDateTime",
      "formatLocalMonthDayTime",
      "monthOf",
    ]);
  });
});

describe("formatLocalDate and formatLocalDateTime (user-management §資料欄位, §異動紀錄)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the calendar date of the instant in the given zone", () => {
    expect(formatLocalDate("2026-01-17T17:30:00Z", "Asia/Taipei")).toBe("2026-01-18");
    expect(formatLocalDate("2026-01-17T17:30:00Z", "UTC")).toBe("2026-01-17");
  });

  it("shows the date and the minute of the instant in the given zone", () => {
    expect(formatLocalDateTime("2026-11-04T01:00:00Z", "Asia/Tokyo")).toBe("2026-11-04 10:00");
    expect(formatLocalDateTime("2026-11-04T01:00:00Z", "Asia/Taipei")).toBe("2026-11-04 09:00");
  });

  it("uses the time zone the device reports when none is given", () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Tokyo",
    });

    expect(formatLocalDateTime("2026-11-04T01:00:00Z")).toBe("2026-11-04 10:00");
    expect(formatLocalDate("2026-11-03T15:30:00Z")).toBe("2026-11-04");
  });
});

describe("deviceTimeZone", () => {
  /** What the zone is when the device reports `timeZone`. */
  function reporting(timeZone: string | undefined): string {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      // Old browsers report nothing at all, against their type.
      timeZone: timeZone as string,
    });
    return deviceTimeZone();
  }

  it("is the name the device reports, an old one too", () => {
    expect(reporting("Asia/Taipei")).toBe("Asia/Taipei");
    expect(reporting("Asia/Calcutta")).toBe("Asia/Calcutta");
  });

  it.each([undefined, "", "Etc/Unknown"])(
    "is UTC when the device reports %j, for the times shown too",
    (zone) => {
      expect(reporting(zone)).toBe("UTC");
      expect(formatLocalDateTime("2026-11-04T01:00:00Z")).toBe("2026-11-04 01:00");
    },
  );
});

describe("formatLocalMonthDayTime (annotation-submission ui-design §操作列)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows month, day, hour and minute of the instant in the given zone, two digits each", () => {
    expect(formatLocalMonthDayTime("2026-12-23T06:05:59Z", "Asia/Taipei")).toBe("12/23 14:05");
    expect(formatLocalMonthDayTime("2026-01-02T01:05:00Z", "UTC")).toBe("01/02 01:05");
  });

  it("goes to the next day and year when the zone does", () => {
    expect(formatLocalMonthDayTime("2026-12-31T17:30:00Z", "Asia/Taipei")).toBe("01/01 01:30");
    expect(formatLocalMonthDayTime("2027-01-01T03:30:00Z", "America/New_York")).toBe("12/31 22:30");
  });

  it("uses the time zone the device reports when none is given", () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Tokyo",
    });

    expect(formatLocalMonthDayTime("2026-12-23T05:05:00Z")).toBe("12/23 14:05");
  });
});

describe("calendar days (list-controls design D5)", () => {
  const ZONES = ["Asia/Taipei", "America/New_York", "Pacific/Kiritimati"];

  /** Makes the device report `timeZone`. */
  function reportZone(timeZone: string): void {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone,
    });
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("adds and takes away days across a month, a year and a leap day", () => {
    expect(addDays("2026-12-07", -7)).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("goes to the same day of another month, or to that month's last day", () => {
    expect(addMonths("2026-12-07", 1)).toBe("2027-01-07");
    expect(addMonths("2026-12-07", -1)).toBe("2026-11-07");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
  });

  it("knows a month's year, number, length and the weekday it starts on", () => {
    expect(monthOf("2026-11-15")).toEqual({ year: 2026, month: 11, firstWeekday: 0, days: 30 });
    expect(monthOf("2026-12-31")).toEqual({ year: 2026, month: 12, firstWeekday: 2, days: 31 });
    expect(monthOf("2028-02-01")).toEqual({ year: 2028, month: 2, firstWeekday: 2, days: 29 });
  });

  it.each(ZONES)("is not a day off in %s, nor on the days the clock changes", (zone) => {
    reportZone(zone);
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(addDays("2026-11-02", -1)).toBe("2026-11-01");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addMonths("2026-10-01", 1)).toBe("2026-11-01");
    expect(monthOf("2026-11-01").firstWeekday).toBe(0);
  });

  it.each([
    ["Asia/Taipei", "2026-12-20"],
    ["America/New_York", "2026-12-19"],
    ["Pacific/Kiritimati", "2026-12-20"],
  ])("takes today from the device: in %s it is %s", (zone, today) => {
    vi.useFakeTimers({ now: new Date("2026-12-19T17:00:00Z"), toFake: ["Date"] });
    reportZone(zone);
    expect(deviceToday()).toBe(today);
  });
});
