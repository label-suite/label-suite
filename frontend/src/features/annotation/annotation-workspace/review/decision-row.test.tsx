/** The three decisions and the reason (spec 04-02 §三向決策, §修正與無法裁決要附理由; review-decisions). */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage, type AppLanguage } from "@/lib/i18n";

import { DecisionRow } from "./decision-row";
import { NO_DECISION, decided, type OutputDecision } from "./review-decisions";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** Draws the row and keeps what he does, as the page does. */
function show(start: Partial<OutputDecision> = {}, isDryRun = true) {
  let now: OutputDecision = { ...NO_DECISION, ...start };
  function Host() {
    const [made, setMade] = useState(now);
    now = made;
    return (
      <DecisionRow
        name="單一標籤"
        outputKey="a"
        isNamed={false}
        isDryRun={isDryRun}
        made={made}
        onDecide={(pressed) => {
          setMade((was) => decided({ a: was }, "a", pressed).a ?? NO_DECISION);
        }}
        onReason={(reason) => {
          setMade((was) => ({ ...was, reason }));
        }}
        onReasonDone={() => undefined}
      />
    );
  }
  render(<Host />);
  return { now: () => now };
}

const group = () => screen.getByRole("group");
const press = (name: string) => userEvent.click(within(group()).getByRole("button", { name }));
const pressed = () =>
  within(group())
    .queryAllByRole("button", { pressed: true })
    .map(({ textContent }) => textContent);
const box = () => screen.queryByRole("textbox");

const WORDS = {
  "zh-TW": {
    modify: "修正",
    bypass: "無法裁決",
    accept: "通過",
    reason: "理由（選填）",
    told: "這一回合結束後，標記員看得到你的姓名和這段理由。請不要寫出其他標記員的答案。",
    limit: "已達字數上限 500 字",
  },
  en: {
    modify: "Modify",
    bypass: "Cannot adjudicate",
    accept: "Approve",
    reason: "Reason (optional)",
    told: "After this round ends, the annotator can see your name and this reason. Please don't mention other annotators' answers.",
    limit: "You have reached the 500-character limit",
  },
} as const satisfies Record<AppLanguage, object>;
const LANGUAGES = ["zh-TW", "en"] as const;

describe("三顆", () => {
  it("[04-02-S208] 三向決策的字面: exactly three, in a group named after the output type", () => {
    show();

    expect(group()).toHaveAccessibleName("單一標籤，審核決策");
    expect(
      within(group())
        .getAllByRole("button")
        .map(({ textContent }) => textContent),
    ).toEqual(["通過", "修正", "無法裁決"]);
  });

  it("[04-02-S209] 沒有退回", () => {
    show();

    expect(document.body).not.toHaveTextContent(/退回|重新標記/);
  });

  it("[04-02-S210] 決策可以取消", async () => {
    const { now } = show();
    await press("通過");
    expect(pressed()).toEqual(["通過"]);
    await press("通過");

    expect(pressed()).toEqual([]);
    expect(now().decision).toBeNull();
  });

  it("選了沒有讀螢幕讀得出來, and it is seen by more than the colour", async () => {
    show();
    const modify = within(group()).getByRole("button", { name: "修正" });
    expect(modify).toHaveAttribute("aria-pressed", "false");
    expect(modify).toHaveAttribute("data-variant", "neutral-outline");
    await press("修正");

    expect(modify).toHaveAttribute("aria-pressed", "true");
    expect(modify).toHaveAttribute("data-variant", "warning-soft");
    expect(modify).toHaveClass("outline-2");
    expect(modify).toHaveFocus();
  });

  it("the three share one line at every width, and none is under 44px", () => {
    show();

    const [first] = within(group()).getAllByRole("button");
    expect(first?.parentElement).toHaveClass("flex");
    expect(first?.parentElement).not.toHaveClass("flex-wrap");
    for (const each of within(group()).getAllByRole("button")) {
      expect(each).toHaveClass("min-h-11", "whitespace-normal");
    }
  });
});

describe.each(LANGUAGES)("[04-02-S211] 理由欄只在兩種決策出現 (%s)", (language) => {
  const words = WORDS[language];

  it("(1) a dry run, accepted: neither the field nor the sentence", async () => {
    await changeInterfaceLanguage(language);
    show();
    await press(words.accept);

    expect(box()).toBeNull();
    expect(screen.queryByText(words.told)).toBeNull();
  });

  it.each(["modify", "bypass"] as const)(
    "(2)(3) a dry run, %s: the field and the sentence come together, and the focus stays",
    async (made) => {
      await changeInterfaceLanguage(language);
      show();
      await press(words[made]);

      expect(screen.getByRole("textbox", { name: words.reason })).toHaveAccessibleDescription(
        words.told,
      );
      expect(screen.getByRole("button", { name: words[made] })).toHaveFocus();
    },
  );

  it("(4) an official run: the field without the sentence", async () => {
    await changeInterfaceLanguage(language);
    show({}, false);
    await press(words.modify);

    expect(screen.getByRole("textbox", { name: words.reason })).toBeVisible();
    expect(screen.queryByText(words.told)).toBeNull();
    expect(screen.queryByTestId("ws-reason-visible")).toBeNull();
  });

  it("(5) decided already and empty: one field, and nothing asks for it", async () => {
    await changeInterfaceLanguage(language);
    show({ decision: "modify" });

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(box()).not.toBeRequired();
    expect(box()).not.toHaveAttribute("aria-invalid");
  });
});

describe("理由", () => {
  it("the words stay while the field is away", async () => {
    show({ decision: "bypass" });
    await userEvent.type(screen.getByRole("textbox"), "語氣不明");
    await press("通過");
    expect(box()).toBeNull();
    await press("修正");

    expect(box()).toHaveValue("語氣不明");
  });

  it.each(LANGUAGES)("[04-02-S420] 審核理由最多 500 字 (%s)", async (language) => {
    await changeInterfaceLanguage(language);
    const full = "字".repeat(499) + "😀";
    const { now } = show({ decision: "bypass", reason: "字".repeat(499) });
    const field = screen.getByRole("textbox");
    expect(screen.queryByText(WORDS[language].limit)).toBeNull();

    await userEvent.type(field, "😀");
    expect(now().reason).toBe(full);
    expect(screen.getByText(WORDS[language].limit)).toBeVisible();
    await userEvent.type(field, "多");
    expect(now().reason).toBe(full);
    await userEvent.click(field);
    await userEvent.paste("貼上的字");
    expect(now().reason).toBe(full);

    // What an input method shows meanwhile is not cut; what it chooses is.
    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: `${full}ㄅㄆ` } });
    expect(field).toHaveValue(`${full}ㄅㄆ`);
    fireEvent.compositionEnd(field);
    expect(now().reason).toBe(full);
    expect(field).toHaveValue(full);
  });
});
