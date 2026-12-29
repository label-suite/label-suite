/**
 * The list, tag, dimension and switch editors (ui-design §設定面板).
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { renderSettings } from "../label-config.test-helper";
import type { OutputSettingsValue } from "../output-config";

/** The remove buttons use `ghost-error` and leave its colours alone (#1177). */
function expectRemoveButton(button: HTMLElement | undefined): void {
  if (button === undefined) throw new Error("no remove button");
  expect(button).toHaveAttribute("data-variant", "ghost-error");
  expect(button).toHaveClass("size-8", "p-0");
  // The one text colour is the variant's.
  expect(plainClasses(button, /^text-(?!\()/)).toEqual(["text-muted-foreground"]);
  expect(button).toHaveClass("hover:text-error", "hover:bg-error-bg");
}

describe("label list", () => {
  it.each(["single_label", "sequence_tagging", "entity_recognition"])(
    "draws the remove button of %s red under the pointer",
    (key) => {
      renderSettings({ keys: [key] });

      expectRemoveButton(screen.getAllByRole("button", { name: "移除" })[0]);
    },
  );

  it("adds an unnamed row in the next palette colour and removes a row", async () => {
    const user = userEvent.setup();
    let latest: Record<string, OutputSettingsValue> = {};
    renderSettings({ keys: ["single_label"], onValues: (values) => (latest = values) });

    await user.click(screen.getByRole("button", { name: "新增標籤" }));
    expect(screen.getByRole("textbox", { name: "標籤選項 4" })).toHaveValue("");
    expect(latest.single_label?.label_options).toEqual([
      { name: "positive", color: "#10B981" },
      { name: "neutral", color: "#F59E0B" },
      { name: "negative", color: "#EC4899" },
      { name: "", color: "#EC4899" },
    ]);

    await user.click(screen.getAllByRole("button", { name: "移除" })[0] ?? document.body);
    expect(screen.getAllByRole("textbox").map((box) => (box as HTMLInputElement).value)).toEqual([
      "neutral",
      "negative",
      "",
    ]);
  });
});

describe("tag list (語意類型標籤列)", () => {
  async function typeTag(keys: string) {
    const user = userEvent.setup();
    renderSettings({ keys: ["relation_identification"] });
    const input = screen.getByRole("textbox", { name: "語意類型標籤" });
    await user.type(input, keys);
    return { user, input };
  }

  it("adds a tag on Enter and keeps focus in the input", async () => {
    const { input } = await typeTag("causes{Enter}");

    expect(screen.getByText("causes")).toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
  });

  it("adds a tag on a comma", async () => {
    await typeTag("treats,");

    expect(screen.getByText("treats")).toBeInTheDocument();
  });

  it("does not add a repeated tag or a blank one", async () => {
    const { user, input } = await typeTag("causes{Enter}causes{Enter}");
    await user.type(input, "   {Enter}");

    expect(screen.getAllByText("causes")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^移除/ })).toHaveLength(1);
  });

  it("adds nothing while an input method is composing", async () => {
    renderSettings({ keys: ["relation_identification"] });
    const input = screen.getByRole("textbox", { name: "語意類型標籤" });
    const user = userEvent.setup();
    await user.type(input, "因果");

    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }),
    );

    expect(screen.queryByRole("button", { name: /^移除/ })).toBeNull();
    expect(input).toHaveValue("因果");
  });

  it("removes a tag with its button", async () => {
    const { user } = await typeTag("causes{Enter}");

    await user.click(screen.getByRole("button", { name: "移除 causes" }));

    expect(screen.queryByText("causes")).toBeNull();
  });
});

describe("dimensions", () => {
  it("draws a dimension card's remove button red under the pointer", () => {
    renderSettings({ keys: ["multi_dimension"] });

    const [remove] = screen.getAllByRole("button", { name: "移除維度" });
    expectRemoveButton(remove);
    expect(remove).toHaveClass("absolute");
  });

  it("新增維度和卡片同寬: as wide as the cards, its icon and words at the left", () => {
    renderSettings({ keys: ["multi_dimension"] });

    const add = screen.getByRole("button", { name: /新增維度/ });
    expect(add).toHaveClass("w-full", "justify-start", "border-dashed");
    expect(add).not.toHaveClass("self-start");
    expect(add).not.toHaveClass("justify-center");
  });

  it("removes and adds dimension cards", async () => {
    const user = userEvent.setup();
    renderSettings({ keys: ["multi_dimension"] });

    await user.click(screen.getAllByRole("button", { name: "移除維度" })[0] ?? document.body);
    expect(screen.getAllByTestId("regression-dimension-settings-card")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /新增維度/ }));
    const cards = screen.getAllByTestId("regression-dimension-settings-card");
    expect(cards).toHaveLength(2);
    expect(
      within(cards[1] ?? document.body).getByRole("textbox", { name: "維度名稱" }),
    ).toHaveValue("");
  });

  it("stores an emptied bound as null", async () => {
    const user = userEvent.setup();
    let latest: Record<string, OutputSettingsValue> = {};
    renderSettings({ keys: ["single_dimension"], onValues: (values) => (latest = values) });

    await user.clear(screen.getByRole("spinbutton", { name: "最小值" }));

    expect(latest.single_dimension?.min).toBeNull();
  });
});

describe("a field's own message", () => {
  const messages = () => screen.getAllByTestId("settings-field-error").map((el) => el.textContent);
  const REQUIRED = "請完成所有必填欄位";

  it("names the hint and the message on a field that has a hint, in that order", () => {
    renderSettings({
      keys: ["sequence_tagging"],
      initial: {
        sequence_tagging: {
          entities: [{ name: "PER", color: "#EC4899" }],
          snap_unit: "",
          allow_bypass: true,
        },
      },
    });
    const snap = screen.getByRole("combobox", { name: /選取吸附/ });

    expect(snap).toHaveAttribute("aria-invalid", "true");
    expect(snap).toHaveAccessibleDescription(/^.+ 請完成所有必填欄位$/);
    expect(messages()).toEqual([REQUIRED]);
  });

  it("puts a blank row's message under that row and an empty list's under the list", async () => {
    const user = userEvent.setup();
    renderSettings({ keys: ["single_label"] });
    const name = screen.getByRole("textbox", { name: "標籤選項 2" });
    await user.clear(name);

    expect(messages()).toEqual([REQUIRED]);
    expect(
      within(screen.getAllByRole("listitem")[1] ?? document.body).getByText(REQUIRED),
    ).toBeInTheDocument();
    expect(name).toHaveAccessibleDescription(REQUIRED);

    for (let left = 3; left > 0; left -= 1)
      await user.click(screen.getAllByRole("button", { name: "移除" })[0] ?? document.body);

    expect(messages()).toEqual([REQUIRED]);
    expect(screen.getByRole("list", { name: /標籤選項/ })).toHaveAccessibleDescription(REQUIRED);
    expect(screen.getByRole("button", { name: "新增標籤" })).toHaveAccessibleDescription(REQUIRED);
  });

  it("says a number, an instruction and a switch are wrong where they are", async () => {
    const user = userEvent.setup();
    renderSettings({
      keys: ["free_text"],
      initial: {
        free_text: {
          input_instruction: "字",
          output_instruction: " ",
          max_length: 512,
          allow_bypass: "no",
        },
      },
    });
    const longest = screen.getByRole("spinbutton", { name: "最大字數" });
    await user.clear(longest);
    await user.type(longest, "0");

    expect(messages()).toEqual([REQUIRED, REQUIRED, REQUIRED]);
    for (const field of [
      longest,
      screen.getByRole("textbox", { name: "作答區說明" }),
      screen.getByRole("switch"),
    ])
      expect(field).toHaveAccessibleDescription(new RegExp(`${REQUIRED}$`));
  });

  it("gives an empty label tree the tree's own sentence only", async () => {
    const user = userEvent.setup();
    renderSettings({
      keys: ["multi_label"],
      initial: {
        multi_label: {
          label_options: [{ id: "a", name: "a", color: "#10B981", children: [] }],
          max_selections: 0,
          allow_bypass: true,
        },
      },
    });
    await user.click(screen.getByRole("button", { name: /^刪除/ }));

    expect(screen.getByTestId("taxonomy-tree-error")).toHaveTextContent("請至少新增一個標籤。");
    expect(screen.queryByTestId("settings-field-error")).toBeNull();
  });
});

describe("toggle card", () => {
  it("switches on with the whole card and says so", async () => {
    const user = userEvent.setup();
    renderSettings({ keys: ["entity_recognition"] });
    const overlap = screen.getByRole("switch", { name: "允許重疊標記" });

    await user.click(screen.getByText("允許重疊標記"));

    expect(overlap).toBeChecked();
    expect(overlap).toHaveAccessibleDescription("已啟用");
    // The prototype's .schema-toggle-card.is-on: a primary 38% border (primary-border in dark).
    const card = overlap.closest("label");
    expect(card?.className).toMatch(/(?:^|\s)border-ring\/38(?:\s|$)/);
    expect(card?.className).toMatch(/(?:^|\s)dark:border-primary-border(?:\s|$)/);
  });
});
