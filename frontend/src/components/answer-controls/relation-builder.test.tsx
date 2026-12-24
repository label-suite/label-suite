/** The relation builder draws the triples it is given and reports every change of them. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { RelationBuilder, type RelationBuilderProps } from "./relation-builder";
import { placed, type TextSlot, type Triple } from "./relation-triples";

const slot = (text: string, start: number): TextSlot => ({
  segment: null,
  start,
  end: start + text.length,
  text,
});
const TRIPLE: Triple = {
  e1: placed(slot("吸菸", 0)),
  rel: { text: "導致", position: null },
  e2: placed(slot("肺癌", 4)),
  type: null,
};

function draw(props: Partial<RelationBuilderProps> = {}) {
  const onTriples = vi.fn<(triples: Triple[]) => void>();
  render(
    <RelationBuilder
      name="關係"
      types={["causes"]}
      triples={[TRIPLE]}
      onTriples={onTriples}
      itemNames={[null]}
      selection={slot("吸菸", 0)}
      resolve={(selection) => selection}
      refusal="不是實體"
      {...props}
    />,
  );
  return { onTriples, user: userEvent.setup() };
}

const rows = () => screen.queryAllByTestId("relation-triple-row");

describe("RelationBuilder: its triples come from outside", () => {
  it("reports a new triple after those given, and draws it only once it is given", async () => {
    const { onTriples, user } = draw();

    for (const step of ["E1/Arg1", "Relation", "E2/Arg2", "新增"])
      await user.click(screen.getByRole("button", { name: step }));

    const end = slot("吸菸", 0);
    expect(onTriples).toHaveBeenCalledExactlyOnceWith([
      TRIPLE,
      {
        e1: placed(end),
        rel: { text: "吸菸", position: { segment: null, start: 0, end: 2 } },
        e2: placed(end),
        type: null,
      },
    ]);
    expect(rows()).toHaveLength(1);
  });

  it("reports a chosen type and a deletion", async () => {
    const { onTriples, user } = draw();
    const [row] = rows();
    if (row === undefined) throw new Error("no row");

    await user.click(within(row).getByRole("button", { name: "類型" }));
    await user.click(screen.getByRole("button", { name: "causes" }));
    expect(onTriples).toHaveBeenLastCalledWith([{ ...TRIPLE, type: "causes" }]);
    await user.keyboard("{Escape}");
    await user.click(within(row).getByRole("button", { name: "刪除" }));
    expect(onTriples).toHaveBeenLastCalledWith([]);
    expect(rows()).toHaveLength(1);
  });
});
