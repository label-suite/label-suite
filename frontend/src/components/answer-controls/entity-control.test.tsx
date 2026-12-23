/** The entities are given and reported, whichever comes first, the type or the drag. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { dragSelect } from "./answer-controls.test-helper";
import { EntityControl } from "./entity-control";
import type { LabelledSpan } from "./span-rules";

const ORG: LabelledSpan = { segment: null, start: 0, end: 3, label: "ORG" };

it("draws the entities it is given and reports a new one and a deletion", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn<(entities: LabelledSpan[]) => void>();
  render(
    <EntityControl
      items={[{ segment: null, name: null, source: { kind: "text", text: "台積電在新竹" } }]}
      labels={[{ name: "ORG", color: null }]}
      entities={[ORG]}
      onChange={onChange}
      snap="character"
      locale="zh-TW"
    />,
  );

  expect(screen.getByTestId("sequence-span")).toHaveTextContent("台積電");
  await user.click(screen.getByRole("button", { name: "ORG" }));
  dragSelect(screen.getByTestId("sequence-source-text"), 4, 6);
  expect(onChange).toHaveBeenLastCalledWith([
    ORG,
    { segment: null, start: 4, end: 6, label: "ORG" },
  ]);
  expect(screen.getAllByTestId("sequence-span")).toHaveLength(1);

  await user.click(screen.getByRole("button", { name: "刪除" }));
  expect(onChange).toHaveBeenLastCalledWith([]);
});
