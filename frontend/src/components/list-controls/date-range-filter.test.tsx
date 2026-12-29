/** The filter button of a range of days (list-controls design D2, D3, D5; specs/list-controls). */
import { screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { DateRangeFilter, type DateRange, type DateRangeFilterProps } from "./date-range-filter";
import { expectOpen, focusOn, neighbour, renderBetween } from "./keyboard.test-helper";

const NONE: DateRange = { from: null, to: null };
const WEEK: DateRange = { from: "2026-12-07", to: "2026-12-16" };
const TODAY = "2026-12-20";

/** A list that takes over what the control tells it. */
function List({ value: initial, onChange, ...rest }: DateRangeFilterProps) {
  const [value, setValue] = useState(initial);
  return (
    <DateRangeFilter
      {...rest}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

function setup(value: DateRange, props: Partial<DateRangeFilterProps> = {}) {
  const onChange = vi.fn<(value: DateRange) => void>();
  const user = userEvent.setup();
  renderBetween(<List label="日期" value={value} onChange={onChange} today={TODAY} {...props} />);
  return { onChange, user };
}

function trigger(): HTMLElement {
  return screen.getByRole("button", { name: /^(日期|Date)/ });
}

function day(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

/** The days drawn as a range: its ends and those between. */
function drawn(): string[] {
  return screen
    .getAllByRole("button")
    .filter((each) => each.hasAttribute("data-range"))
    .map((each) => `${each.getAttribute("aria-label") ?? ""} ${each.dataset.range ?? ""}`);
}

function pressed(): (string | null)[] {
  return screen
    .queryAllByRole("button", { pressed: true })
    .map((each) => each.getAttribute("aria-label"));
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("what the button says", () => {
  it.each([
    ["zh-TW", WEEK, "2026-12-07 ～ 2026-12-16"],
    ["zh-TW", { ...WEEK, to: null }, "2026-12-07 ～ 不限"],
    ["zh-TW", { ...WEEK, from: null }, "不限 ～ 2026-12-16"],
    ["en", WEEK, "2026-12-07 to 2026-12-16"],
    ["en", { ...WEEK, to: null }, "From 2026-12-07"],
    ["en", { ...WEEK, from: null }, "Until 2026-12-16"],
  ] as const)("日期區間寫兩端或一端: %s, %j", async (language, value, text) => {
    await changeInterfaceLanguage(language);
    setup(value, { label: language === "en" ? "Date" : "日期" });

    expect(trigger().textContent).toBe(text);
    expect(trigger()).toHaveAccessibleName(language === "en" ? `Date: ${text}` : `日期：${text}`);
  });

  it("writes the column's name, without a ×, when there is no range", () => {
    setup(NONE);
    expect(trigger().textContent).toBe("日期");
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });
});

describe("choosing a range", () => {
  it("只點一天不套用: Esc forgets it", async () => {
    const { user, onChange } = setup(NONE);
    await user.click(trigger());
    expect(screen.getByText("點選開始日期")).toHaveAttribute("role", "status");
    await user.click(day("2026-12-07"));
    expect(screen.getByRole("status")).toHaveTextContent("再點結束日期");
    await user.keyboard("{Escape}");

    expectOpen(trigger(), false);
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger()).toHaveFocus();
    await user.click(trigger());
    expect(pressed()).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("點選開始日期");
  });

  it.each([
    ["先點較晚的一天", "2026-12-16", "2026-12-07", WEEK],
    ["the earlier one first", "2026-12-07", "2026-12-16", WEEK],
    ["the same day twice", "2026-12-09", "2026-12-09", { from: "2026-12-09", to: "2026-12-09" }],
  ])("%s", async (_name, first, second, range) => {
    const { user, onChange } = setup(NONE);
    await user.click(trigger());
    await user.click(day(first));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(day(second));

    expect(onChange.mock.calls).toEqual([[range]]);
    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
  });

  it("only closes when the same range is chosen again", async () => {
    const { user, onChange } = setup(WEEK);
    await user.click(trigger());
    await user.click(day("2026-12-07"));
    await user.click(day("2026-12-16"));

    expectOpen(trigger(), false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("經過的範圍先畫出來, by the pointer and by the arrows", async () => {
    const { user, onChange } = setup(NONE);
    await user.click(trigger());
    await user.click(day("2026-12-07"));
    await user.hover(day("2026-12-10"));

    const four = ["2026-12-07 end", "2026-12-08 between", "2026-12-09 between", "2026-12-10 end"];
    expect(drawn()).toEqual(four);
    expect(pressed()).toEqual(["2026-12-07"]);

    await user.hover(neighbour("after"));
    expect(drawn()).toEqual(["2026-12-07 end"]);
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(drawn()).toEqual(four);
    expect(pressed()).toEqual(["2026-12-07"]);
    await user.keyboard("{ArrowLeft}{ArrowUp}");
    expect(drawn()[0]).toBe("2026-12-02 end");
    expect(drawn().at(-1)).toBe("2026-12-07 end");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("用 × 清掉: both ends", async () => {
    const { user, onChange } = setup(WEEK);
    await user.click(trigger());
    await user.click(screen.getByRole("button", { name: "清除日期篩選" }));

    expect(onChange.mock.calls).toEqual([[NONE]]);
    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
  });

  it.each(["Asia/Taipei", "America/New_York", "Pacific/Kiritimati"])(
    "不因時區差一天: %s",
    async (timeZone) => {
      const reported = new Intl.DateTimeFormat().resolvedOptions();
      vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
        ...reported,
        timeZone,
      });
      const { user, onChange } = setup(NONE, { today: "2026-11-15" });
      await user.click(trigger());
      // The first day stands right under 日, the first of the seven columns.
      const cells = [...(day("2026-11-01").parentElement?.children ?? [])];
      expect(cells.indexOf(day("2026-11-01")) % 7).toBe(0);
      expect(cells[0]).toHaveTextContent("日");
      await user.click(day("2026-11-01"));
      await user.click(day("2026-11-02"));

      expect(onChange.mock.calls).toEqual([[{ from: "2026-11-01", to: "2026-11-02" }]]);
    },
  );
});

describe("where it opens", () => {
  it.each([
    [WEEK, "2026-12-07"],
    [{ from: null, to: "2026-10-16" }, "2026-10-16"],
    [NONE, TODAY],
  ])("with %j on %s", async (value, first) => {
    const { user } = setup(value);
    await user.click(trigger());
    expect(day(first)).toHaveFocus();
  });

  it("on the device's today when the list gives none", async () => {
    vi.useFakeTimers({ now: new Date("2027-03-05T04:00:00Z"), toFake: ["Date"] });
    const { user } = setup(NONE, { today: undefined });
    await user.click(trigger());
    expect(day("2027-03-05")).toHaveFocus();
  });
});

describe("the keyboard's frame on a day", () => {
  it("is drawn inside both ends in the colour of their text, and at the edge of other days", async () => {
    const { user } = setup(WEEK);
    await user.click(trigger());

    for (const end of ["2026-12-07", "2026-12-16"]) {
      expect(day(end)).toHaveClass(
        "focus-visible:outline-primary-foreground",
        "focus-visible:-outline-offset-4",
      );
      expect(day(end)).not.toHaveClass("focus-visible:outline-ring");
    }
    for (const other of ["2026-12-10", "2026-12-20"]) {
      expect(day(other)).toHaveClass(
        "focus-visible:outline-ring",
        "focus-visible:-outline-offset-2",
      );
    }
  });
});

describe("鍵盤操作日期區間", () => {
  /** 起點: 2026-12-07 was picked, and nothing yet for the other end. */
  const STARTED = true;
  const NOV = "2026 年 11 月";
  const DEC = "2026 年 12 月";
  const JAN = "2027 年 1 月";

  /** Opens the calendar, picks the start when asked to, and puts the focus on `from`. */
  async function stand(user: UserEvent, from: string, started: boolean): Promise<void> {
    focusOn(trigger());
    if (from === "button") return;
    await user.keyboard("{Enter}");
    if (started) {
      while (document.activeElement !== day("2026-12-07")) await user.keyboard("{ArrowLeft}");
      await user.keyboard("{Enter}");
    }
    if (from === "2026-12-10") await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    if (from.endsWith("個月")) focusOn(day(from));
    expect(day(from)).toHaveFocus();
  }

  function expectFocus(to: string): void {
    if (to === "button") expect(trigger()).toHaveFocus();
    else if (to === "before" || to === "after") expect(neighbour(to)).toHaveFocus();
    else expect(day(to)).toHaveFocus();
  }

  it.each<[DateRange, boolean, string, string, string | null, DateRange | null, string]>([
    [WEEK, !STARTED, "button", "{Enter}", DEC, null, "2026-12-07"],
    [WEEK, !STARTED, "button", " ", DEC, null, "2026-12-07"],
    [{ ...WEEK, from: null }, !STARTED, "button", "{Enter}", DEC, null, "2026-12-16"],
    [{ ...WEEK, from: null }, !STARTED, "button", " ", DEC, null, "2026-12-16"],
    [NONE, !STARTED, "button", "{Enter}", DEC, null, TODAY],
    [NONE, !STARTED, "button", " ", DEC, null, TODAY],
    [WEEK, !STARTED, "2026-12-07", "{ArrowRight}", DEC, null, "2026-12-08"],
    [WEEK, !STARTED, "2026-12-07", "{ArrowLeft}", DEC, null, "2026-12-06"],
    [WEEK, !STARTED, "2026-12-07", "{ArrowDown}", DEC, null, "2026-12-14"],
    [WEEK, !STARTED, "2026-12-07", "{ArrowUp}", NOV, null, "2026-11-30"],
    [WEEK, !STARTED, "2026-12-07", "{Enter}", DEC, null, "2026-12-07"],
    [WEEK, !STARTED, "2026-12-07", " ", DEC, null, "2026-12-07"],
    [WEEK, STARTED, "2026-12-10", "{Enter}", null, { ...WEEK, to: "2026-12-10" }, "button"],
    [WEEK, STARTED, "2026-12-10", " ", null, { ...WEEK, to: "2026-12-10" }, "button"],
    [WEEK, !STARTED, "上個月", "{Enter}", NOV, null, "上個月"],
    [WEEK, !STARTED, "下個月", " ", JAN, null, "下個月"],
    [WEEK, STARTED, "2026-12-10", "{Escape}", null, null, "button"],
    [WEEK, !STARTED, "上個月", "{Tab}", DEC, null, "下個月"],
    [WEEK, !STARTED, "下個月", "{Tab}", DEC, null, "2026-12-07"],
    [WEEK, STARTED, "2026-12-07", "{Tab}", null, null, "after"],
    [NONE, STARTED, "2026-12-07", "{Tab}", null, null, "after"],
    [WEEK, !STARTED, "2026-12-07", "{Shift>}{Tab}{/Shift}", DEC, null, "下個月"],
    [WEEK, !STARTED, "上個月", "{Shift>}{Tab}{/Shift}", null, null, "清除日期篩選"],
    [NONE, !STARTED, "上個月", "{Shift>}{Tab}{/Shift}", null, null, "button"],
  ])("%j, started %s, from %s, %s", async (value, started, from, key, month, told, to) => {
    const { user, onChange } = setup(value);
    await stand(user, from, started);

    await user.keyboard(key);

    expectOpen(trigger(), month !== null);
    if (month !== null) expect(screen.getByText(month)).toBeInTheDocument();
    expect(onChange.mock.calls).toEqual(told === null ? [] : [[told]]);
    expectFocus(to);
  });

  it.each(["{Enter}", " "])("remembers the start by %j, and Tab or Esc forgets it", async (key) => {
    const { user } = setup(WEEK);
    for (const leave of ["{Tab}", "{Escape}"]) {
      focusOn(trigger());
      await user.keyboard("{Enter}");
      expect(pressed()).toEqual(["2026-12-07", "2026-12-16"]);
      expect(screen.getByRole("status")).toHaveTextContent("點選開始日期");
      await user.keyboard(key);
      expect(pressed()).toEqual(["2026-12-07"]);
      expect(screen.getByRole("status")).toHaveTextContent("再點結束日期");
      await user.keyboard(leave);
      expectOpen(trigger(), false);
    }
  });

  it("方向鍵跨年時月份跟著換", async () => {
    const { user } = setup({ from: "2026-12-31", to: "2027-01-05" });
    focusOn(trigger());
    await user.keyboard(" ");
    expect(day("2026-12-31")).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(day("2027-01-01")).toHaveFocus();
    expect(screen.getByText("2027 年 1 月")).toBeInTheDocument();

    await user.click(day("上個月"));
    expect(screen.getByText("2026 年 12 月")).toBeInTheDocument();
    expect(day("2026-12-01")).toHaveAttribute("tabindex", "0");
    expect(day("上個月")).toHaveFocus();
  });

  it("換月到沒有那一天的月份", async () => {
    const { user } = setup(NONE, { today: "2027-01-31" });
    await user.click(trigger());
    await user.click(day("下個月"));
    await user.tab();
    expect(day("2027-02-28")).toHaveFocus();
  });
});

describe("每一種按鈕與面板念成什麼: a range of days", () => {
  it.each([
    ["zh-TW", "日期"],
    ["en", "Date"],
  ] as const)("a dialog by the column's name, in %s", async (language, label) => {
    await changeInterfaceLanguage(language);
    const { user } = setup(WEEK, { label });
    expect(trigger()).toHaveAttribute("aria-haspopup", "dialog");
    expectOpen(trigger(), false);

    await user.click(trigger());
    expectOpen(trigger(), true);
    expect(screen.getByRole("dialog", { name: label })).toBeInTheDocument();
    expect(pressed()).toEqual(["2026-12-07", "2026-12-16"]);
    expect(day("2026-12-10")).toHaveAttribute("aria-pressed", "false");
    expect(day("2026-12-20")).toHaveAttribute("aria-pressed", "false");
  });

  it.each(["Escape", "Tab", "elsewhere", "button"])("is closed again by %s", async (by) => {
    const { user, onChange } = setup(WEEK);
    await user.click(trigger());
    if (by === "elsewhere") await user.click(neighbour("after"));
    else if (by === "button") await user.click(trigger());
    else await user.keyboard(`{${by}}`);

    expectOpen(trigger(), false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["zh-TW", "下個月", "2027 年 1 月", "再點結束日期", "日一二三四五六"],
    ["en", "Next month", "January 2027", "Now pick an end date", "SuMoTuWeThFrSa"],
  ] as const)("換月與下一步念得出來: %s", async (language, next, month, help, weekdays) => {
    await changeInterfaceLanguage(language);
    const { user } = setup(WEEK);
    await user.click(trigger());
    await user.click(day(next));

    const title = screen.getByText(month);
    expect(title).toHaveAttribute("aria-live", "polite");
    expect(day(next)).toHaveFocus();
    const heads = [...document.querySelectorAll('[data-slot="range-weekday"]')];
    expect(heads.map((each) => each.textContent).join("")).toBe(weekdays);
    expect(heads.every((each) => each.getAttribute("aria-hidden") === "true")).toBe(true);

    await user.click(day("2027-01-05"));
    expect(screen.getByRole("status")).toHaveTextContent(help);
    expect(day("2027-01-05")).toHaveFocus();
  });
});
