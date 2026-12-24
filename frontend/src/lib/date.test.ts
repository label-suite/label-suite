import { afterEach, describe, expect, it, vi } from "vitest";

import * as dateModule from "./date";
import {
  deviceTimeZone,
  formatDevCheckTime,
  formatLocalDate,
  formatLocalDateTime,
  formatLocalMonthDayTime,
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

  it("exports the four formatters, the device's zone and nothing else", () => {
    expect(Object.keys(dateModule).sort()).toEqual([
      "deviceTimeZone",
      "formatDevCheckTime",
      "formatLocalDate",
      "formatLocalDateTime",
      "formatLocalMonthDayTime",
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
