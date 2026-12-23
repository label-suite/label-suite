/** The scores draw what they are given, one row for each dimension, and report which one changed. */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { ScoreControl, type ScoreControlProps } from "./score-control";

const DIMENSIONS = [
  { name: "valence", min: 1, max: 9, step: 1 },
  { name: "arousal", min: 0, max: 1, step: 0.1 },
  { name: "broken", min: 5, max: 1, step: 1 },
];

it("draws each value, reports the dimension that changed, and has no slider for a bad range", () => {
  const onChange = vi.fn<(index: number, value: number) => void>();
  render(<ScoreControl dimensions={DIMENSIONS} values={[4, null, null]} onChange={onChange} />);
  const slider = (name: string) => screen.getByRole("slider", { name });

  expect(slider("valence")).toHaveValue("4");
  expect(slider("arousal")).toHaveValue("0.5");
  expect(screen.getByText("broken")).toBeInTheDocument();
  expect(screen.queryByRole("slider", { name: "broken" })).toBeNull();
  fireEvent.change(slider("arousal"), { target: { value: "0.7" } });

  expect(onChange.mock.calls).toEqual([[1, 0.7]]);
  expect(slider("arousal")).toHaveValue("0.5");
});

const UNSCORED = "尚未評分";

/** The scores over values of their own, as the workspace keeps them. */
function Answer({
  dimensions = [{ name: "score", min: 1, max: 5, step: 1 }],
  onValues,
  ...given
}: Partial<ScoreControlProps> & { onValues?: (values: readonly (number | null)[]) => void }) {
  const [values, setValues] = useState<readonly (number | null)[]>(dimensions.map(() => null));
  return (
    <ScoreControl
      dimensions={dimensions}
      values={values}
      onChange={(index, value) => {
        const next = values.map((each, i) => (i === index ? value : each));
        setValues(next);
        onValues?.(next);
      }}
      unscored={UNSCORED}
      {...given}
    />
  );
}

const slider = (name = "score") => screen.getByRole<HTMLInputElement>("slider", { name });
const box = (name = "score") =>
  screen.getByRole<HTMLInputElement>("spinbutton", { name: `${name} 數值輸入` });
/** What the three places show: the slider, the label over it and the number box. */
const shown = () => [slider().value, screen.getByRole("status").textContent, box().value];

describe("a score that knows whether it was given (04-02)", () => {
  it.each([
    ["[04-02-S87] 手動鍵入非級距小數要接受", "3.4", "3.4"],
    ["[04-02-S88] 手動鍵入超出範圍會校正: above", "9", "5"],
    ["手動鍵入超出範圍會校正: below", "0", "1"],
  ])("%s", async (_, typed, value) => {
    const user = userEvent.setup();
    const onValues = vi.fn();
    render(<Answer onValues={onValues} />);
    await user.clear(box());
    await user.type(box(), typed);
    await user.tab();

    expect(shown()).toEqual([value, value, value]);
    expect(onValues).toHaveBeenLastCalledWith([Number(value)]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(UNSCORED)).toBeNull();
  });

  it("takes a range whatever its step is", () => {
    render(<Answer dimensions={[{ name: "score", min: 1, max: 6, step: 7 }]} />);
    fireEvent.change(slider(), { target: { value: "6" } });
    expect(shown()).toEqual(["6", "6", "6"]);
  });

  it("[04-02-S90] 評分標籤不用佔位符號: the middle as a number, with the note that both inputs name", () => {
    render(<Answer />);

    expect(shown()).toEqual(["3", "3", "3"]);
    const note = screen.getByText(UNSCORED);
    for (const input of [slider(), box()]) expect(input).toHaveAccessibleDescription(UNSCORED);
    expect(note).toHaveClass("text-(length:--text-label)", "text-muted-foreground");
  });

  it("[04-02-S91] 勾了無法判定才顯示未評分", () => {
    render(<Answer cleared />);

    expect(screen.getByRole("status")).toHaveTextContent(/^—$/);
    expect(box()).toHaveValue(null);
    expect(screen.queryByText(UNSCORED)).toBeNull();
  });

  it("[04-02-S92] 中點不算作答: going into the number box and out of it gives no score", async () => {
    const user = userEvent.setup();
    const onValues = vi.fn();
    render(<Answer onValues={onValues} />);
    await user.click(box());
    await user.keyboard("{Enter}");
    await user.tab();

    expect(onValues).not.toHaveBeenCalled();
    expect(screen.getByText(UNSCORED)).toBeInTheDocument();
  });

  it("[04-02-S316] 親自輸入中點也算作答: typing the 3 that stands there gives a 3", async () => {
    const user = userEvent.setup();
    const onValues = vi.fn();
    render(<Answer onValues={onValues} />);
    await user.tripleClick(box());
    await user.keyboard("3");

    expect(onValues).toHaveBeenLastCalledWith([3]);
    expect(screen.queryByText(UNSCORED)).toBeNull();
    expect(shown()).toEqual(["3", "3", "3"]);
  });

  it("counts the same number typed over it, which changes nothing in the box", () => {
    const onValues = vi.fn();
    render(<Answer onValues={onValues} />);
    fireEvent.input(box(), { target: { value: "3" } });

    expect(onValues).toHaveBeenLastCalledWith([3]);
  });
});

const THREE = ["流暢", "Faithful", "語氣"].map((name) => ({ name, min: 1, max: 9, step: 1 }));

it("[04-02-S93] 多維度各自獨立: only the second changes and loses its note", () => {
  const onValues = vi.fn();
  render(<Answer dimensions={THREE} onValues={onValues} />);
  fireEvent.change(slider("Faithful"), { target: { value: "7" } });

  expect(onValues.mock.calls).toEqual([[[null, 7, null]]]);
  expect(screen.getAllByText(UNSCORED)).toHaveLength(2);
  expect(slider("Faithful")).not.toHaveAccessibleDescription();
  expect(slider("語氣")).toHaveAccessibleDescription(UNSCORED);
});

it("[04-02-S94] 多維度不只靠顏色區分: each has a colour of its own and its name as written", () => {
  const { container } = render(<Answer dimensions={THREE} />);

  for (const { name } of THREE) expect(screen.getByText(name)).toBeInTheDocument();
  const colors = [...container.querySelectorAll<HTMLElement>("[style*='--dimension-color']")].map(
    (row) => row.style.getPropertyValue("--dimension-color"),
  );
  expect(new Set(colors).size).toBe(3);
});

it("says what is wrong with a dimension's prefill under it, and both inputs name it", () => {
  const wrong = "預填的分數 12 不在 1–9 內，請重新評分";
  render(<Answer dimensions={THREE} errors={[null, wrong, null]} />);

  expect(screen.getByRole("alert")).toHaveTextContent(wrong);
  for (const input of [slider("Faithful"), box("Faithful")])
    expect(input).toHaveAccessibleDescription(`${UNSCORED} ${wrong}`);
  expect(slider("流暢")).toHaveAccessibleDescription(UNSCORED);
});

it("without the note, the middle is only drawn", () => {
  render(<Answer unscored={undefined} />);
  expect(screen.getByRole("status")).toHaveTextContent("3");
  expect(slider()).not.toHaveAttribute("aria-describedby");
});
