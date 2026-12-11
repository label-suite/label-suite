/**
 * The select chip group (design/system chip.md; task-new-basics design D8,
 * ui-design §共用層異動, §響應式與 a11y「三組選擇」; spec component-gallery
 * 「Chip 的選擇方式集合」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Chip, ChipGroup, chipSelectionValues } from "./chip";

const OPTIONS = [
  ["alpha", "甲"],
  ["beta", "乙"],
  ["gamma", "丙"],
] as const;

/** Props of {@link SingleGroup}. */
interface SingleGroupProps {
  /** The value selected at first; null for none. */
  initial?: string | null;
}

/** A controlled single-selection group titled 「單選組」, followed by a button. */
function SingleGroup({ initial = null }: SingleGroupProps) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <>
      <span id="single-title">單選組</span>
      <ChipGroup
        selection="single"
        aria-labelledby="single-title"
        value={value}
        onValueChange={setValue}
      >
        {OPTIONS.map(([key, name]) => (
          <Chip key={key} value={key}>
            {name}
          </Chip>
        ))}
      </ChipGroup>
      <button type="button">之後</button>
    </>
  );
}

/** A controlled multiple-selection group titled 「多選組」. */
function MultipleGroup() {
  const [value, setValue] = useState<string[]>([]);
  return (
    <>
      <span id="multiple-title">多選組</span>
      <ChipGroup
        selection="multiple"
        aria-labelledby="multiple-title"
        value={value}
        onValueChange={setValue}
      >
        {OPTIONS.map(([key, name]) => (
          <Chip key={key} value={key}>
            {name}
          </Chip>
        ))}
      </ChipGroup>
    </>
  );
}

describe("Chip", () => {
  it("Chip 的選擇方式集合: single is a radiogroup with one Tab stop, multiple a group of checkboxes", async () => {
    const user = userEvent.setup();
    expect(chipSelectionValues).toEqual(["single", "multiple"]);
    render(
      <>
        <SingleGroup />
        <MultipleGroup />
      </>,
    );

    const single = screen.getByRole("radiogroup", { name: "單選組" });
    const radios = within(single).getAllByRole("radio");
    expect(radios).toHaveLength(3);
    await user.tab();
    expect(radios[0]).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "之後" })).toHaveFocus();

    const multiple = screen.getByRole("group", { name: "多選組" });
    const boxes = within(multiple).getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    for (const box of boxes) {
      expect(box).toHaveAttribute("aria-checked", "false");
      expect(box).not.toHaveAttribute("aria-pressed");
    }
    await user.click(within(multiple).getByRole("checkbox", { name: "乙" }));
    expect(within(multiple).getByRole("checkbox", { name: "乙" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("moves to and selects the next chip with the right arrow, and Tab leaves the group", async () => {
    const user = userEvent.setup();
    render(<SingleGroup initial="alpha" />);

    await user.tab();
    expect(screen.getByRole("radio", { name: "甲" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");

    const beta = screen.getByRole("radio", { name: "乙" });
    expect(beta).toHaveFocus();
    expect(beta).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "甲" })).toHaveAttribute("aria-checked", "false");

    await user.tab();
    expect(screen.getByRole("button", { name: "之後" })).toHaveFocus();
  });

  it("keeps the selected radio selected when it is pressed again", async () => {
    const user = userEvent.setup();
    render(<SingleGroup initial="beta" />);

    await user.click(screen.getByRole("radio", { name: "乙" }));

    expect(screen.getByRole("radio", { name: "乙" })).toHaveAttribute("aria-checked", "true");
  });

  it("toggles a checkbox chip's aria-checked with Space", async () => {
    const user = userEvent.setup();
    render(<MultipleGroup />);
    const gamma = screen.getByRole("checkbox", { name: "丙" });

    gamma.focus();
    await user.keyboard(" ");
    expect(gamma).toHaveAttribute("aria-checked", "true");
    await user.keyboard(" ");
    expect(gamma).toHaveAttribute("aria-checked", "false");
  });

  it("draws a visible focus outline: outline-none's none style is overridden on focus", () => {
    render(<SingleGroup initial="alpha" />);

    const chip = screen.getByRole("radio", { name: "甲" });
    // Tailwind v4's outline-none sets the outline style to none, which a width
    // and colour alone do not undo.
    expect(chip.className).toMatch(/focus-visible:outline-solid/);
    expect(chip.className).toMatch(/focus-visible:outline-ring/);
  });

  it("shows selection with a check box or dot, not by colour alone", () => {
    render(
      <>
        <SingleGroup initial="alpha" />
        <MultipleGroup />
      </>,
    );

    const radio = screen.getByRole("radio", { name: "甲" });
    const box = screen.getByRole("checkbox", { name: "甲" });
    const dot = radio.querySelector('[data-slot="chip-mark"]');
    const check = box.querySelector('[data-slot="chip-mark"]');
    expect(dot).toHaveAttribute("data-shape", "dot");
    expect(dot).toHaveAttribute("aria-hidden", "true");
    expect(check).toHaveAttribute("data-shape", "check");
    expect(radio).toHaveAttribute("data-state", "on");
  });
});
