/** The filter button of several people (list-controls design D2, D3; specs/list-controls). */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { between, expectOpen, focusOn, neighbour, renderBetween } from "./keyboard.test-helper";
import { PeopleFilter, type PeopleFilterProps } from "./people-filter";

const PEOPLE = [
  { value: "ding", label: "丁語彤" },
  { value: "lin", label: "林佳蓉" },
  { value: "wang", label: "王柏翰" },
];

/** A list that takes over what the control tells it. */
function List({ value: initial, onChange, ...rest }: PeopleFilterProps<string>) {
  const [value, setValue] = useState(initial);
  return (
    <PeopleFilter
      {...rest}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

function setup(value: readonly string[], props: Partial<PeopleFilterProps<string>> = {}) {
  const onChange = vi.fn<(value: readonly string[]) => void>();
  const user = userEvent.setup();
  const view = renderBetween(
    <List label="標記員" options={PEOPLE} value={value} onChange={onChange} {...props} />,
  );
  return { onChange, user, view };
}

function trigger(): HTMLElement {
  return screen.getByRole("button", { name: /^(標記員|Annotator)/ });
}

function person(name: string): HTMLElement {
  return screen.getByRole("checkbox", { name });
}

describe("what the button says", () => {
  it.each([
    ["zh-TW", [], "標記員", "標記員"],
    ["zh-TW", ["lin"], "林佳蓉", "標記員：林佳蓉"],
    ["zh-TW", ["wang", "ding"], "丁語彤 等 2 人", "標記員：丁語彤 等 2 人"],
    ["zh-TW", ["ding", "lin", "wang"], "丁語彤 等 3 人", "標記員：丁語彤 等 3 人"],
    ["en", ["lin"], "林佳蓉", "Annotator: 林佳蓉"],
    ["en", ["wang", "ding"], "丁語彤 and 1 more", "Annotator: 丁語彤 and 1 more"],
    ["en", ["ding", "lin", "wang"], "丁語彤 and 2 more", "Annotator: 丁語彤 and 2 more"],
  ] as const)("多選時寫第一個值與人數: %s, %j", async (language, value, text, name) => {
    await changeInterfaceLanguage(language);
    setup(value, { label: language === "en" ? "Annotator" : "標記員" });

    expect(trigger().textContent).toBe(text);
    expect(trigger()).toHaveAccessibleName(name);
  });

  it("多選只認得其中一位: it names the first it knows and counts them all", () => {
    setup(["CANARY-gone", "lin", "wang"]);

    expect(trigger().textContent).toBe("林佳蓉 等 3 人");
    expect(document.documentElement.outerHTML).not.toContain("CANARY-gone");
  });

  it("writes the column's name and stays chosen when it knows nobody", () => {
    setup(["CANARY-a", "CANARY-b"]);

    expect(trigger().textContent).toBe("標記員");
    expect(trigger()).toHaveAttribute("data-set", "true");
  });
});

describe("choosing and clearing", () => {
  it("多選勾選時不收合, and tells the list in the order of the options", async () => {
    const { user, onChange } = setup(["wang"]);
    await user.click(trigger());
    focusOn(person("丁語彤"));
    await user.keyboard(" ");

    expect(onChange.mock.calls).toEqual([[["ding", "wang"]]]);
    expectOpen(trigger(), true);
    expect(person("丁語彤")).toBeChecked();
    expect(person("王柏翰")).toBeChecked();
    expect(person("丁語彤")).toHaveFocus();

    await user.click(person("丁語彤"));
    await user.click(person("王柏翰"));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expectOpen(trigger(), true);
    expect(trigger().textContent).toBe("標記員");
  });

  it("keeps somebody it does not know chosen when another one is ticked", async () => {
    const { user, onChange } = setup(["gone"]);
    await user.click(trigger());
    await user.click(person("林佳蓉"));

    expect(onChange.mock.calls).toEqual([[["lin", "gone"]]]);
  });

  it("用 × 清掉: everybody at once", async () => {
    const { user, onChange } = setup(["ding", "wang"]);
    await user.click(screen.getByRole("button", { name: "清除標記員篩選" }));

    expect(onChange.mock.calls).toEqual([[[]]]);
    expect(trigger()).toHaveFocus();
  });

  it("puts the focus on the first option when the one that had it is gone", async () => {
    const { user, view } = setup([]);
    await user.click(trigger());
    focusOn(person("林佳蓉"));
    const list = (options: typeof PEOPLE) =>
      between(<List label="標記員" options={options} value={[]} onChange={vi.fn()} />);

    view.rerender(list(PEOPLE.filter(({ value }) => value !== "ding")));
    expect(person("林佳蓉")).toHaveFocus();
    view.rerender(list(PEOPLE.filter(({ value }) => value !== "lin")));
    expect(person("丁語彤")).toHaveFocus();
    expectOpen(trigger(), true);
  });
});

describe("鍵盤操作多選", () => {
  it.each<[string[], string, string, boolean, string[] | null, string]>([
    [["lin"], "button", "{Enter}", true, null, "林佳蓉"],
    [[], "button", "{Enter}", true, null, "丁語彤"],
    [["lin"], "button", " ", true, null, "林佳蓉"],
    [[], "button", " ", true, null, "丁語彤"],
    [["lin"], "林佳蓉", "{ArrowDown}", true, null, "王柏翰"],
    [["lin"], "林佳蓉", "{ArrowUp}", true, null, "丁語彤"],
    [["lin"], "王柏翰", "{ArrowDown}", true, null, "丁語彤"],
    [["lin"], "丁語彤", "{ArrowUp}", true, null, "王柏翰"],
    [["lin"], "丁語彤", "{Enter}", true, ["ding", "lin"], "丁語彤"],
    [["lin"], "丁語彤", " ", true, ["ding", "lin"], "丁語彤"],
    [["lin"], "林佳蓉", " ", true, [], "林佳蓉"],
    [["lin"], "丁語彤", "{Escape}", false, null, "button"],
    [["lin"], "丁語彤", "{Tab}", false, null, "×"],
    [[], "丁語彤", "{Tab}", false, null, "after"],
    [["lin"], "丁語彤", "{Shift>}{Tab}{/Shift}", false, null, "before"],
  ])("chosen %j, from %s, %s", async (value, from, key, open, told, to) => {
    const { user, onChange } = setup(value);
    focusOn(trigger());
    if (from !== "button") {
      await user.keyboard("{Enter}");
      focusOn(person(from));
    }

    await user.keyboard(key);

    expectOpen(trigger(), open);
    expect(onChange.mock.calls).toEqual(told === null ? [] : [[told]]);
    if (to === "button") expect(trigger()).toHaveFocus();
    else if (to === "×") {
      expect(screen.getByRole("button", { name: "清除標記員篩選" })).toHaveFocus();
    } else if (to === "before" || to === "after") expect(neighbour(to)).toHaveFocus();
    else expect(person(to)).toHaveFocus();
  });
});

describe("每一種按鈕與面板念成什麼: several choices", () => {
  it.each([
    ["zh-TW", "標記員"],
    ["en", "Annotator"],
  ] as const)("a group by the column's name, in %s", async (language, label) => {
    await changeInterfaceLanguage(language);
    const { user } = setup(["lin"], { label });
    expect(trigger()).not.toHaveAttribute("aria-haspopup");
    expectOpen(trigger(), false);

    await user.click(trigger());
    expectOpen(trigger(), true);
    expect(
      within(screen.getByRole("group", { name: label }))
        .getAllByRole("checkbox")
        .map((each) => each.getAttribute("aria-checked")),
    ).toEqual(["false", "true", "false"]);
  });

  it.each(["Escape", "Tab", "elsewhere", "button"])("is closed again by %s", async (by) => {
    const { user, onChange } = setup(["lin"]);
    await user.click(trigger());
    if (by === "elsewhere") await user.click(neighbour("after"));
    else if (by === "button") await user.click(trigger());
    else await user.keyboard(`{${by}}`);

    expectOpen(trigger(), false);
    expect(onChange).not.toHaveBeenCalled();
  });
});
