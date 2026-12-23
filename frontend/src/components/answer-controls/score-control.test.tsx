/** The scores draw what they are given, one row for each dimension, and report which one changed. */
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ScoreControl } from "./score-control";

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
