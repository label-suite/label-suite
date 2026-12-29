/** The entities are given and reported, whichever comes first, the type or the drag. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { dragSelect } from "./answer-controls.test-helper";
import { EntityControl, type EntityControlProps } from "./entity-control";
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

const TEXT = "台積電董事長魏哲家出席";

/** The control over entities of its own, starting with 「台積電」. */
function Answer({
  start = [ORG],
  ...given
}: Partial<EntityControlProps> & { start?: LabelledSpan[] }) {
  const [entities, setEntities] = useState(start);
  return (
    <EntityControl
      items={[{ segment: null, name: null, source: { kind: "text", text: TEXT } }]}
      labels={[
        { name: "ORG", color: null },
        { name: "PER", color: null },
      ]}
      entities={entities}
      onChange={setEntities}
      snap="character"
      locale="zh-TW"
      {...given}
    />
  );
}

const source = () => screen.getByTestId("sequence-source-text");
const chip = (name: string) => screen.getByRole("button", { name });
/** The list's rows as `label text`. */
const rows = () =>
  screen.queryAllByRole("listitem").map((row) => row.textContent.replace(/\(.*$/, "").trim());
const overlapMessage = (marks: readonly { label: string; text: string }[]) =>
  `相交：${marks.map(({ label, text }) => `${label}「${text}」`).join("、")}`;

describe("entities in the workspace (04-02)", () => {
  it("[04-02-S105] 沒圈選就點類型只是先選類型", async () => {
    const user = userEvent.setup();
    render(<Answer refuseOverlap overlapMessage={overlapMessage} />);
    await user.click(chip("PER"));
    expect(chip("PER")).toHaveAttribute("aria-pressed", "true");
    await user.click(chip("PER"));
    expect(chip("PER")).toHaveAttribute("aria-pressed", "false");

    expect(rows()).toEqual(["ORG台積電"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses a crossing drag at once in the page's words, with a long text cut", async () => {
    const user = userEvent.setup();
    const long = "長".repeat(31);
    render(
      <Answer
        refuseOverlap
        overlapMessage={overlapMessage}
        items={[{ segment: null, name: null, source: { kind: "text", text: `${long}尾巴` } }]}
        start={[{ ...ORG, end: 31 }]}
      />,
    );
    dragSelect(source(), 30, 33);

    expect(screen.getByRole("alert")).toHaveTextContent(`相交：ORG「${"長".repeat(30)}…」`);
    expect(
      screen.getAllByTestId("sequence-span-selection-error").map((span) => span.textContent),
    ).toEqual(["長", "尾巴"]);
    await user.click(chip("PER"));
    expect(rows()).toHaveLength(1);
  });

  it("[04-02-S319] 不允許重疊時實體相鄰可以", async () => {
    const user = userEvent.setup();
    render(<Answer refuseOverlap overlapMessage={overlapMessage} />);
    dragSelect(source(), 3, 6);
    await user.click(chip("PER"));

    expect(rows()).toEqual(["ORG台積電", "PER董事長"]);
  });

  it("[04-02-S320] 允許重疊時實體可以相交: both are drawn, the short one on top, the same one once", async () => {
    const user = userEvent.setup();
    render(<Answer refuseOverlap={false} />);
    dragSelect(source(), 0, 6);
    await user.click(chip("PER"));
    expect(rows()).toEqual(["ORG台積電", "PER台積電董事長"]);
    expect(screen.getAllByTestId("sequence-span").map((span) => span.dataset.label)).toEqual([
      "ORG",
      "PER",
    ]);

    dragSelect(source(), 0, 6);
    expect(rows()).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("without a rule about crossing, the last entity is on top as before", async () => {
    const user = userEvent.setup();
    render(<Answer />);
    dragSelect(source(), 0, 6);
    await user.click(chip("PER"));
    expect(screen.getAllByTestId("sequence-span").map((span) => span.dataset.label)).toEqual([
      "PER",
      "PER",
    ]);
  });
});
