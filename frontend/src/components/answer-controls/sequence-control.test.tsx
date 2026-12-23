/** The sequence marks are given and reported; the selection waiting for a type is kept here. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { dragSelect } from "./answer-controls.test-helper";
import { SequenceControl } from "./sequence-control";
import type { LabelledSpan } from "./span-rules";

const PER: LabelledSpan = { segment: null, start: 0, end: 3, label: "PER" };

it("draws the marks it is given, reports a new one and a deletion, and refuses an overlap", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn<(marks: LabelledSpan[]) => void>();
  render(
    <SequenceControl
      items={[{ segment: null, name: null, source: { kind: "text", text: "王小明在台北" } }]}
      labels={[
        { name: "PER", color: null },
        { name: "LOC", color: null },
      ]}
      marks={[PER]}
      onChange={onChange}
      snap="character"
      locale="zh-TW"
      notes={<p>沒帶入的</p>}
    />,
  );
  const text = screen.getByTestId("sequence-source-text");
  const type = (name: string) => screen.getByRole("button", { name });

  expect(screen.getByTestId("sequence-span")).toHaveTextContent("王小明");
  expect(screen.getByText("沒帶入的")).toBeInTheDocument();
  dragSelect(text, 4, 6);
  await user.click(type("LOC"));
  expect(onChange).toHaveBeenLastCalledWith([
    PER,
    { segment: null, start: 4, end: 6, label: "LOC" },
  ]);
  expect(screen.getAllByTestId("sequence-span")).toHaveLength(1);

  dragSelect(text, 2, 5);
  await user.click(type("LOC"));
  expect(screen.getByRole("alert")).toHaveTextContent("PER「王小明」");
  expect(onChange).toHaveBeenCalledOnce();

  await user.click(type("刪除"));
  expect(onChange).toHaveBeenLastCalledWith([]);
});
