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

describe("the triples of a dialogue", () => {
  const e1: TextSlot = { text: "Note 10 plus", segment: 0, start: 3, end: 15 };
  const rel: TextSlot = { text: "比", segment: 1, start: 0, end: 1 };
  const NUMBERS = ["0", "甲", "2"];

  function Builder({
    triples = [],
    selection = null,
  }: {
    triples?: Triple[];
    selection?: TextSlot | null;
  }) {
    return (
      <RelationBuilder
        name="關係"
        types={[]}
        triples={triples}
        onTriples={vi.fn()}
        itemNames={[null, null, null]}
        turnNumbers={NUMBERS}
        selection={selection}
        resolve={(slot) => slot}
        refusal="不是實體"
      />
    );
  }

  it("writes the number of its own turn with each part, and what is known without a place", () => {
    render(
      <Builder
        triples={[
          {
            e1: placed(e1),
            rel: placed(rel),
            e2: { text: "S10", position: null, utterance: 3 },
            type: null,
          },
          { e1: placed(e1), rel: { text: "比", position: null }, e2: placed(e1), type: null },
        ]}
      />,
    );
    const ends = (index: number) => {
      const row = screen.getAllByTestId("relation-triple-row")[index];
      if (row === undefined) throw new Error("no triple");
      return within(row)
        .getAllByTestId("relation-triple-end")
        .map((end) => end.textContent);
    };
    expect(ends(0)).toEqual(["Note 10 plus (#0:3,15)", "比 (#甲:0,1)", "S10 (#2)"]);
    expect(ends(1)[1]).toBe("比");
  });

  it("writes it in the slots and the current selection", async () => {
    const user = userEvent.setup();
    render(<Builder selection={e1} />);
    expect(screen.getByText(/^目前選取：/)).toHaveTextContent("目前選取：Note 10 plus (#0:3,15)");
    await user.click(screen.getByRole("button", { name: "E1/Arg1" }));
    expect(screen.getByText(/^E1：/)).toHaveTextContent("E1：Note 10 plus (#0:3,15)");
    expect(screen.getByText("Rel：—")).toBeInTheDocument();
  });

  it("without building, only its list: a triple can still be deleted, and nothing asks to add one", async () => {
    const { onTriples, user } = draw({
      builds: false,
      triples: [TRIPLE, { ...TRIPLE, type: "x" }],
    });
    expect(screen.queryByRole("button", { name: "E1/Arg1" })).toBeNull();
    expect(screen.queryByRole("button", { name: "新增" })).toBeNull();
    const [first] = rows();
    if (first === undefined) throw new Error("no row");
    await user.click(within(first).getByRole("button", { name: "刪除" }));

    expect(onTriples).toHaveBeenCalledExactlyOnceWith([{ ...TRIPLE, type: "x" }]);
  });

  it("without building and without a triple, nothing is there", () => {
    draw({ builds: false, triples: [] });

    expect(document.body.textContent).toBe("");
  });
});
