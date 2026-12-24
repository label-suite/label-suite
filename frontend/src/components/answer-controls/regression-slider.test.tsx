/** The slider row draws the value it is given, reports a change and keeps none itself (design D4). */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { RegressionSlider } from "./regression-slider";

const slider = () => screen.getByRole("slider", { name: "score" });
const box = () => screen.getByRole("spinbutton", { name: "score 數值輸入" });

function draw(value: number | null, onChange = vi.fn<(value: number) => void>()) {
  const row = (shown: number | null) => (
    <RegressionSlider
      name="score"
      min={1}
      max={5}
      step={1}
      color="red"
      value={shown}
      onChange={onChange}
    />
  );
  const { rerender } = render(row(value));
  return {
    onChange,
    show: (next: number | null) => {
      rerender(row(next));
    },
  };
}

describe("RegressionSlider: its value comes from outside", () => {
  it("draws the value, and the middle for none", () => {
    const { show } = draw(2);
    expect(slider()).toHaveValue("2");
    expect(box()).toHaveValue(2);

    show(null);
    expect(slider()).toHaveValue("3");
    expect(box()).toHaveValue(3);
  });

  it("reports a drag and a key, and stays where it was until it is given the value", () => {
    const { onChange, show } = draw(2);

    fireEvent.change(slider(), { target: { value: "4" } });
    fireEvent.keyDown(slider(), { key: "ArrowRight" });

    expect(onChange.mock.calls).toEqual([[4], [3]]);
    expect(screen.getByRole("status")).toHaveTextContent("2");
    show(4);
    expect(screen.getByRole("status")).toHaveTextContent("4");
  });

  it("keeps what is being typed, and drops it for a value that comes from outside", async () => {
    const user = userEvent.setup();
    const { onChange, show } = draw(2);

    await user.clear(box());
    await user.type(box(), "9");
    expect(box()).toHaveValue(9);
    expect(onChange).not.toHaveBeenCalled();

    show(4);
    expect(box()).toHaveValue(4);
  });
});
