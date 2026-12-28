/** The single-choice filter button (list-controls design D2, D3; specs/list-controls). */
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { between, expectOpen, focusOn, neighbour, renderBetween } from "./keyboard.test-helper";
import { SingleFilter, type SingleFilterProps } from "./single-filter";

const ZH = [
  { value: "draft", label: "草稿" },
  { value: "trial", label: "試標中" },
  { value: "iaa", label: "等待 IAA 確認" },
];
const EN = [
  { value: "draft", label: "Draft" },
  { value: "trial", label: "Dry Run in Progress" },
  { value: "iaa", label: "Waiting for IAA" },
];

/** A list that takes over what the control tells it. */
function List({ value: initial, onChange, ...rest }: SingleFilterProps<string>) {
  const [value, setValue] = useState(initial);
  return (
    <SingleFilter
      {...rest}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

/** Renders the status filter, `value` chosen, between two buttons. */
function setup(value: string | null, props: Partial<SingleFilterProps<string>> = {}) {
  const onChange = vi.fn<(value: string | null) => void>();
  const user = userEvent.setup();
  const view = renderBetween(
    <List label="狀態" options={ZH} value={value} onChange={onChange} {...props} />,
  );
  return { onChange, user, view };
}

/** The filter button, whatever it says. */
function trigger(): HTMLElement {
  return screen.getByRole("button", { name: /^(狀態|Status)/ });
}

function option(name: string): HTMLElement {
  return screen.getByRole("option", { name });
}

describe("what the button says", () => {
  it.each([
    ["zh-TW", "狀態", ZH],
    ["en", "Status", EN],
  ] as const)("沒選時寫欄位名稱: %s", async (language, label, options) => {
    await changeInterfaceLanguage(language);
    const { user } = setup(null, { label, options });

    expect(trigger()).toHaveTextContent(new RegExp(`^${label}$`));
    expect(trigger()).toHaveAccessibleName(label);
    expect(screen.getAllByRole("button")).toHaveLength(3);
    await user.click(trigger());
    expect(screen.getAllByRole("option").map((each) => each.textContent)).toEqual(
      options.map((each) => each.label),
    );
  });

  it.each([
    ["zh-TW", "狀態", ZH, "試標中", "狀態：試標中", "清除狀態篩選"],
    [
      "en",
      "Status",
      EN,
      "Dry Run in Progress",
      "Status: Dry Run in Progress",
      "Clear Status filter",
    ],
  ] as const)("聽得到欄位與值: %s", async (language, label, options, text, name, clear) => {
    await changeInterfaceLanguage(language);
    setup("trial", { label, options });

    expect(trigger()).toHaveTextContent(new RegExp(`^${text}$`));
    expect(trigger()).toHaveAccessibleName(name);
    expect(screen.getByRole("button", { name: clear })).toBeInTheDocument();
  });

  it("欄位名稱是英數時留一格 in the name of the clear button", () => {
    setup("trial", { label: "IAA 狀態" });
    expect(screen.getByRole("button", { name: "清除 IAA 狀態篩選" })).toBeInTheDocument();
  });

  it("選到的值不在選項裡: it stays chosen under the column's name until the option is there", async () => {
    const { user, view } = setup("archived");

    expect(trigger()).toHaveTextContent(/^狀態$/);
    expect(trigger()).toHaveAccessibleName("狀態");
    expect(trigger()).toHaveAttribute("data-set", "true");
    expect(screen.getByRole("button", { name: "清除狀態篩選" })).toBeInTheDocument();
    await user.click(trigger());
    expect(option("草稿")).toHaveFocus();
    await user.keyboard("{Escape}");

    const more = [...ZH, { value: "archived", label: "已封存" }];
    view.rerender(
      between(<List label="狀態" options={more} value="archived" onChange={vi.fn()} />),
    );
    expect(trigger()).toHaveTextContent(/^已封存$/);
  });

  it("找不到的值不顯示原文, and nothing is stored or asked for", async () => {
    const stored = window.localStorage.length + window.sessionStorage.length;
    const { user } = setup("GOLD-CANARY-1369", { label: "標記員" });
    await user.click(screen.getByRole("button", { name: "標記員" }));

    expect(document.documentElement.outerHTML).not.toContain("GOLD-CANARY-1369");
    expect(window.localStorage.length + window.sessionStorage.length).toBe(stored);
  });
});

describe("choosing and clearing", () => {
  it("has the focus after a press that closes the panel again: Safari gives a pressed button none", () => {
    setup(null);
    // A click alone moves no focus, as in Safari.
    fireEvent.click(trigger());
    expectOpen(trigger(), true);
    expect(trigger()).not.toHaveFocus();

    fireEvent.click(trigger());

    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
  });

  it("點選項就套用並收合, and the chosen one only closes", async () => {
    const { user, onChange } = setup(null);
    await user.click(trigger());
    await user.click(option("試標中"));

    expect(onChange.mock.calls).toEqual([["trial"]]);
    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();

    await user.click(trigger());
    await user.click(option("試標中"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expectOpen(trigger(), false);
  });

  it.each([false, true])("用 × 清掉, the panel being open: %s", async (open) => {
    const { user, onChange } = setup("trial");
    if (open) await user.click(trigger());
    await user.click(screen.getByRole("button", { name: "清除狀態篩選" }));

    expect(onChange.mock.calls).toEqual([[null]]);
    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveTextContent(/^狀態$/);
    expect(screen.queryByRole("button", { name: "清除狀態篩選" })).toBeNull();
  });

  it("按鈕照列表給的值: a list that keeps its value keeps the words", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const address = window.location.href;
    renderBetween(<SingleFilter label="狀態" options={ZH} value="trial" onChange={onChange} />);
    await user.click(trigger());
    await user.click(option("草稿"));

    expect(onChange.mock.calls).toEqual([["draft"]]);
    expect(trigger()).toHaveTextContent(/^試標中$/);
    expect(window.location.href).toBe(address);
  });

  it.each([null, "trial"])("還沒有選項, the value being %s", async (value) => {
    const { user, onChange } = setup(value, { options: [] });

    expect(trigger()).toHaveAttribute("aria-disabled", "true");
    await user.click(trigger());
    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
    await user.keyboard("{Enter} ");
    expectOpen(trigger(), false);

    if (value === null) return;
    await user.click(screen.getByRole("button", { name: "清除狀態篩選" }));
    expect(onChange.mock.calls).toEqual([[null]]);
  });

  it("closes and gives the focus back when the options go away while it is open", async () => {
    const { user, view } = setup(null);
    await user.click(trigger());
    view.rerender(between(<List label="狀態" options={[]} value={null} onChange={vi.fn()} />));

    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
    view.rerender(between(<List label="狀態" options={ZH} value={null} onChange={vi.fn()} />));
    expectOpen(trigger(), false);
  });
});

describe("鍵盤操作單選", () => {
  it.each<[string, string, string, boolean, string | null, string]>([
    ["trial", "狀態", "{Enter}", true, null, "試標中"],
    ["", "狀態", "{Enter}", true, null, "草稿"],
    ["trial", "狀態", " ", true, null, "試標中"],
    ["", "狀態", " ", true, null, "草稿"],
    ["trial", "試標中", "{ArrowDown}", true, null, "等待 IAA 確認"],
    ["trial", "試標中", "{ArrowUp}", true, null, "草稿"],
    ["trial", "等待 IAA 確認", "{ArrowDown}", true, null, "草稿"],
    ["trial", "草稿", "{ArrowUp}", true, null, "等待 IAA 確認"],
    ["trial", "草稿", "{Enter}", false, "draft", "狀態"],
    ["trial", "草稿", " ", false, "draft", "狀態"],
    ["trial", "試標中", "{Enter}", false, null, "狀態"],
    ["trial", "草稿", "{Escape}", false, null, "狀態"],
    ["trial", "草稿", "{Tab}", false, null, "清除狀態篩選"],
    ["", "草稿", "{Tab}", false, null, "after"],
    ["trial", "草稿", "{Shift>}{Tab}{/Shift}", false, null, "before"],
  ])("chosen %j, from %s, %s", async (value, from, key, open, told, to) => {
    const { user, onChange } = setup(value === "" ? null : value);
    focusOn(trigger());
    if (from !== "狀態") {
      await user.keyboard("{Enter}");
      focusOn(option(from));
    }

    await user.keyboard(key);

    expectOpen(trigger(), open);
    expect(onChange.mock.calls).toEqual(told === null ? [] : [[told]]);
    if (to === "狀態") expect(trigger()).toHaveFocus();
    else if (to === "before" || to === "after") expect(neighbour(to)).toHaveFocus();
    else if (open) expect(option(to)).toHaveFocus();
    else expect(screen.getByRole("button", { name: to })).toHaveFocus();
  });
});

describe("每一種按鈕與面板念成什麼: single choice", () => {
  it.each([
    ["zh-TW", "狀態", ZH],
    ["en", "Status", EN],
  ] as const)("a listbox by the column's name, in %s", async (language, label, options) => {
    await changeInterfaceLanguage(language);
    const { user } = setup("trial", { label, options });
    expect(trigger()).toHaveAttribute("aria-haspopup", "listbox");
    expectOpen(trigger(), false);

    await user.click(trigger());
    expectOpen(trigger(), true);
    const panel = screen.getByRole("listbox", { name: label });
    expect(
      within(panel)
        .getAllByRole("option")
        .map((each) => each.getAttribute("aria-selected")),
    ).toEqual(["false", "true", "false"]);
  });

  it.each(["Escape", "Tab", "elsewhere", "button"])("is closed again by %s", async (by) => {
    const { user, onChange } = setup("trial");
    await user.click(trigger());
    if (by === "elsewhere") await user.click(neighbour("after"));
    else if (by === "button") await user.click(trigger());
    else await user.keyboard(`{${by}}`);

    expectOpen(trigger(), false);
    expect(onChange).not.toHaveBeenCalled();
    if (by === "elsewhere") expect(neighbour("after")).toHaveFocus();
  });
});
