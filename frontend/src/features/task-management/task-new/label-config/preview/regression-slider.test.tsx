/**
 * Where the preview slider stops (spec task-label-config 「維度預覽的滑桿與數字欄位」;
 * ui-design §預覽滑桿的停點): the minimum, each step after it, and always the
 * maximum, for a drag and for the keyboard alike.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { RegressionSlider } from "./trial-controls.test-helper";

function renderSlider(min: number, max: number, step: number, initial = min) {
  render(
    <RegressionSlider name="score" min={min} max={max} step={step} color="red" initial={initial} />,
  );
  return userEvent.setup();
}

const slider = () => screen.getByRole("slider", { name: "score" });
const box = () => screen.getByRole("spinbutton", { name: "score 數值輸入" });
const bubble = () => screen.getByRole("status").textContent;

/** The value after each press of `key`, `times` times. */
async function walk(user: ReturnType<typeof userEvent.setup>, key: string, times: number) {
  slider().focus();
  const seen: (string | null)[] = [];
  for (let i = 0; i < times; i += 1) {
    await user.keyboard(`{${key}}`);
    seen.push(bubble());
  }
  return seen;
}

describe("RegressionSlider stops", () => {
  it.each([
    ["間距除不盡範圍時最後一格停在最大值", 1, 6, 2, ["3", "5", "6", "6"]],
    ["間距剛好等於範圍時只有兩格", 1, 6, 5, ["6", "6"]],
    ["間距剛好整除時最大值不重複", 1, 7, 2, ["3", "5", "7", "7"]],
    ["a fraction leaves no noise", 0, 0.4, 0.1, ["0.1", "0.2", "0.3", "0.4"]],
  ])("%s, on the keyboard", async (_name, min, max, step, stops) => {
    const user = renderSlider(min, max, step);

    expect(await walk(user, "ArrowRight", stops.length)).toEqual(stops);
    expect(box()).toHaveValue(max);
  });

  it("lands a drag on the nearest stop, the maximum too", () => {
    renderSlider(1, 6, 2);
    // A native step of 2 from 1 would never reach 6.
    expect(slider()).toHaveAttribute("step", "any");

    fireEvent.pointerDown(slider());
    expect(slider()).toHaveAttribute("step", "any");
    const seen = [1.8, 2.4, 4.6, 5.7].map((value) => {
      fireEvent.change(slider(), { target: { value: String(value) } });
      return [bubble(), (box() as HTMLInputElement).value];
    });

    expect(seen).toEqual([
      ["1", "1"],
      ["3", "3"],
      ["5", "5"],
      ["6", "6"],
    ]);
  });

  it("目前值不在停點上時箭頭移到相鄰的停點: 2.5 goes to 1 or 3", async () => {
    const user = renderSlider(1, 6, 2);
    await user.clear(box());
    await user.type(box(), "2.5{Enter}");
    expect(bubble()).toBe("2.5");
    expect(await walk(user, "ArrowLeft", 1)).toEqual(["1"]);

    await user.clear(box());
    await user.type(box(), "2.5{Enter}");
    expect(await walk(user, "ArrowRight", 1)).toEqual(["3"]);
  });

  it("goes to the ends on Home and End, and back by the same stops", async () => {
    const user = renderSlider(1, 6, 2);

    expect(await walk(user, "End", 1)).toEqual(["6"]);
    expect(await walk(user, "ArrowDown", 3)).toEqual(["5", "3", "1"]);
    expect(await walk(user, "ArrowUp", 1)).toEqual(["3"]);
    expect(await walk(user, "Home", 1)).toEqual(["1"]);
  });
});
