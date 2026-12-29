/** The total time of a review unit (spec 04-01 §審核員的處理狀況與逐列統計 第 59–64 條). */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { ReviewTotalTimeData } from "@/api/generated/label-suite.schemas";
import { formatLocalDateTime } from "@/lib/date";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { LastActivity } from "../../last-activity";
import { LeadTime } from "./lead-time";

const AT = "2026-12-23T01:00:00.000Z";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const measured = (leadTimeMs: number): ReviewTotalTimeData => ({ state: "measured", leadTimeMs });

/** The line's text after its name, which only a screen reader gets. */
function shown(): string {
  const line = screen.getByTestId("list-summary-lead-time");
  const name = line.querySelector(".sr-only")?.textContent ?? "";
  return line.textContent.slice(name.length).trim();
}

describe("LeadTime", () => {
  it("[04-01-S149] 審核員看得到累計耗時: under the action and its time, 「45 秒」", () => {
    const { container } = render(
      <LastActivity action="submitted" at={AT}>
        <LeadTime total={measured(45_000)} />
      </LastActivity>,
    );

    expect(
      [...(container.firstElementChild?.children ?? [])].map((line) => line.textContent),
    ).toEqual(["已送出", formatLocalDateTime(AT), "累計耗時 45 秒"]);
    expect(screen.getByText("累計耗時")).toHaveClass("sr-only");
  });

  it.each([
    ["zh-TW", 145_000, "2 分 25 秒"],
    ["zh-TW", 60_000, "1 分 0 秒"],
    ["zh-TW", 3_600_400, "60 分 0 秒"],
    ["zh-TW", 0, "0 秒"],
    ["en", 145_000, "2m 25s"],
    ["en", 125_000, "2m 05s"],
    ["en", 45_000, "45s"],
    ["en", 59_600, "1m 00s"],
  ] as const)("in %s writes %d ms as %s", async (language, ms, words) => {
    await changeInterfaceLanguage(language);
    render(<LeadTime total={measured(ms)} />);
    expect(shown()).toBe(words);
  });

  it.each([
    ["zh-TW", "未知"],
    ["en", "Unknown"],
  ] as const)("writes a time that cannot be told as unknown (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    render(<LeadTime total={{ state: "unknown", leadTimeMs: null }} />);
    expect(shown()).toBe(words);
  });
});
