/** One item in dispute as it is ruled on (spec 04-02 §仲裁版面 第 4–7、17–19 條; ui-design §響應式與 a11y). */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import type { RulingChoice } from "@/lib/final-answer";

import { ReasonAudienceNote } from "./reason-audience-note";
import { RulingItem, type RulingItemProps } from "./ruling-item";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const GIVEN: RulingItemProps = {
  name: "實體辨識 · 心房",
  index: 0,
  annotator: "心房",
  reviewer: "不標這一項",
  reviewerReason: "CANARY-不是實體",
  choice: null,
  reason: "",
  conflict: null,
  onChoose: () => undefined,
  onReason: () => undefined,
};

function Item(props: Partial<RulingItemProps>) {
  const [choice, setChoice] = useState<RulingChoice | null>(props.choice ?? null);
  const [reason, setReason] = useState(props.reason ?? "");
  return (
    <RulingItem
      {...{ ...GIVEN, ...props, choice, reason }}
      onChoose={setChoice}
      onReason={setReason}
    />
  );
}
const group = () => screen.getByRole("group", { name: "實體辨識 · 心房" });
const pressed = () =>
  within(group())
    .queryAllByRole("button", { pressed: true })
    .map(({ textContent }) => textContent);

describe("三個選項", () => {
  it("are one group with the item's name, and one of them at most is pressed", async () => {
    render(<Item />);
    const names = within(group())
      .getAllByRole("button")
      .map(({ textContent }) => textContent);
    expect(names).toEqual(["A · 標記員：心房", "B · 審核員：不標這一項", "兩者皆非"]);
    expect(pressed()).toEqual([]);

    await userEvent.click(within(group()).getByRole("button", { name: /^A/ }));
    expect(pressed()).toEqual(["A · 標記員：心房"]);
    await userEvent.click(within(group()).getByRole("button", { name: "兩者皆非" }));
    expect(pressed()).toEqual(["兩者皆非"]);
  });

  it("can be chosen with the keys alone", async () => {
    render(<Item />);
    await userEvent.tab();
    expect(screen.getByRole("textbox")).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard(" ");

    expect(pressed()).toEqual(["B · 審核員：不標這一項"]);
  });

  it("while it is being sent nothing changes, and the focus stays", async () => {
    const onChoose = vi.fn();
    const onReason = vi.fn();
    render(<RulingItem {...{ ...GIVEN, onChoose, onReason }} choice="annotator" readOnly />);
    await userEvent.click(within(group()).getByRole("button", { name: "兩者皆非" }));
    await userEvent.type(screen.getByRole("textbox"), "x");

    expect(onChoose).not.toHaveBeenCalled();
    expect(onReason).not.toHaveBeenCalled();
    expect(pressed()).toEqual(["A · 標記員：心房"]);
  });
});

describe("審核員的理由", () => {
  it.each([
    ["CANARY-不是實體", "審核員理由：CANARY-不是實體"],
    ["", "審核員理由：未填寫理由"],
    [null, null],
  ])("%j is written as %j", (reviewerReason, words) => {
    render(<Item reviewerReason={reviewerReason} />);

    const line = screen.queryByTestId("ws-arbitration-reviewer-reason");
    if (words === null) expect(line).toBeNull();
    else expect(line).toHaveTextContent(words);
  });
});

describe("合不起來的說明", () => {
  const conflict = "這幾項合起來不符合作答規則";
  it("is an alert that describes the group and each choice", () => {
    render(<Item conflict={conflict} choice="annotator" />);

    expect(screen.getByRole("alert")).toHaveTextContent(conflict);
    expect(group()).toHaveAccessibleDescription(conflict);
    for (const button of within(group()).getAllByRole("button"))
      expect(button).toHaveAccessibleDescription(conflict);
  });

  it("without one nothing is described", () => {
    render(<Item />);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(group()).not.toHaveAttribute("aria-describedby");
  });
});

describe("裁定理由", () => {
  it.each([
    ["zh-TW", "裁定理由（選填）", "已達字數上限 500 字"],
    ["en", "Reason for this decision (optional)", "You have reached the 500-character limit"],
  ] as const)("holds 500 characters and says so (%s)", async (language, hint, limit) => {
    await changeInterfaceLanguage(language);
    render(<Item reason={"字".repeat(499)} />);
    const box = screen.getByRole("textbox", { name: `實體辨識 · 心房 ${hint}` });
    expect(box).toHaveAttribute("placeholder", hint);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(box, { target: { value: "字".repeat(501) } });

    expect(box).toHaveValue("字".repeat(500));
    expect(screen.getByRole("status")).toHaveTextContent(limit);
  });

  it("is described by who will read it, where that is said", () => {
    render(
      <>
        <ReasonAudienceNote id="who" />
        <Item audienceId="who" />
      </>,
    );

    expect(screen.getByTestId("ws-arbitration-reason-visible")).toHaveTextContent(
      "這一回合結束後，標記員看得到你的姓名和這段理由。請不要寫出其他標記員的答案。",
    );
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription(/看得到你的姓名/);
  });
});
