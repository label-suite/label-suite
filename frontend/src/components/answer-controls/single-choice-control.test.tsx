/** The single choice draws the label it is given and reports a press, keeping none itself. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { SingleChoiceControl } from "./single-choice-control";

const OPTIONS = [
  { name: "正向", color: "#10B981" },
  { name: "負向", color: null },
];

it("draws the chosen label, reports another one, and none for the chosen one", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn<(value: string | null) => void>();
  render(<SingleChoiceControl label="情緒" options={OPTIONS} value="正向" onChange={onChange} />);
  const group = screen.getByRole("group", { name: "情緒" });
  const chip = (name: string) => screen.getByRole("button", { name });

  expect(group).toContainElement(chip("正向"));
  expect(chip("正向")).toHaveAttribute("aria-pressed", "true");
  await user.click(chip("負向"));
  await user.click(chip("正向"));

  expect(onChange.mock.calls).toEqual([["負向"], [null]]);
  expect(chip("負向")).toHaveAttribute("aria-pressed", "false");
});

it("[04-02-S81] 單選是互斥的: the second one replaces the first; pressing it again leaves none", async () => {
  function Answer() {
    const [value, setValue] = useState<string | null>(null);
    return <SingleChoiceControl label="情緒" options={OPTIONS} value={value} onChange={setValue} />;
  }
  const user = userEvent.setup();
  render(<Answer />);
  const pressed = () =>
    screen.queryAllByRole("button", { pressed: true }).map((chip) => chip.textContent);

  await user.click(screen.getByRole("button", { name: "正向" }));
  await user.click(screen.getByRole("button", { name: "負向" }));
  expect(pressed()).toEqual(["負向"]);
  await user.click(screen.getByRole("button", { name: "負向" }));
  expect(pressed()).toEqual([]);
});
