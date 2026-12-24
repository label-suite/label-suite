/** The controls that mark a text, over a dialogue (dialogue-answering tasks 6.8). */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  dragAcross,
  dragSelect,
  longPress,
  tripleClick,
  tripleEnds,
} from "./answer-controls.test-helper";
import { dialogueOf, turnText, WORDS } from "./dialogue-sources.test-helper";
import { EntityControl } from "./entity-control";
import { EntityRelationControl } from "./entity-relation-control";
import { RelationControl } from "./relation-control";
import { placed, type TextSlot, type Triple } from "./relation-triples";
import { SequenceControl } from "./sequence-control";
import type { LabelledSpan, ListedSpan } from "./span-rules";

const TEXTS = ["台積電董事長", "魏哲家在台北", "台積電出席"];
const HELP = "按住 Shift 選取";
const MARKING = {
  items: dialogueOf(TEXTS, { 0: { number: "7" }, 2: { number: "7" } }),
  labels: [
    { name: "ORG", color: null },
    { name: "PER", color: null },
  ],
  snap: "character",
  locale: "zh-TW",
  dialogue: WORDS,
  keyboardSelect: HELP,
  touchSettle: true,
  refuseOverlap: true,
  overlapMessage: () => "新圈選的範圍與既有標記相交",
  onAnnounce: () => undefined,
};
const at = (segment: number, start: number, end: number, label = "ORG"): LabelledSpan => ({
  segment,
  start,
  end,
  label,
});
const UNPLACED: ListedSpan = { label: "PER", text: "張忠謀", utterance: 2 };
const NOWHERE: ListedSpan = { label: "PER", text: "劉德音" };

interface Given {
  start?: ListedSpan[];
  drawn?: readonly LabelledSpan[];
  triples?: Triple[];
  readOnly?: boolean;
}

function Entities({ start = [], drawn, readOnly }: Given) {
  const [entities, setEntities] = useState(start);
  return (
    <EntityControl
      {...MARKING}
      entities={entities}
      onChange={setEntities}
      drawn={drawn}
      readOnly={readOnly}
    />
  );
}
function Sequence({ start = [], readOnly }: Given) {
  const [marks, setMarks] = useState(start);
  return <SequenceControl {...MARKING} marks={marks} onChange={setMarks} readOnly={readOnly} />;
}
function Unified({ start = [], triples: first = [], readOnly }: Given) {
  const [entities, setEntities] = useState(start);
  const [triples, setTriples] = useState(first);
  const tick = { on: false, version: 0, onToggle: () => undefined };
  return (
    <EntityRelationControl
      {...MARKING}
      entities={entities}
      onEntities={setEntities}
      types={[]}
      triples={triples}
      onTriples={setTriples}
      cascadeMessage={(count) => `連帶 ${String(count)} 筆`}
      entity={{ name: "實體", allowsBypass: false, tick: { ...tick, id: "entity" } }}
      relation={{ name: "關係", allowsBypass: false, tick: { ...tick, id: "relation" } }}
      framed={false}
      readOnly={readOnly}
    />
  );
}
const slot = (segment: number, start: number, end: number): TextSlot => ({
  segment,
  start,
  end,
  text: TEXTS[segment]?.slice(start, end) ?? "",
});
function Relations({ triples: first = [], readOnly }: Given) {
  const [triples, setTriples] = useState(first);
  return (
    <RelationControl
      {...MARKING}
      name="關係"
      entities={[slot(0, 0, 3), slot(2, 0, 3)]}
      types={[]}
      triples={triples}
      onTriples={setTriples}
      readOnly={readOnly}
    />
  );
}

afterEach(() => {
  window.getSelection()?.removeAllRanges();
});
const button = (name: string) => screen.getByRole("button", { name });
/** The rows of the marked list, which come after the turns. */
const listed = () =>
  screen
    .getAllByRole("listitem")
    .filter((row) => row.dataset.testid === undefined)
    .map((row) => row.textContent.replace("刪除", ""));
const spans = () => screen.queryAllByTestId("sequence-span").map((each) => each.textContent);

describe("對話串內的座標", () => {
  it.each<[string, ReactElement]>([
    ["sequence tagging", <Sequence key="s" />],
    ["entities", <Entities key="e" />],
    ["entities with relations", <Unified key="u" />],
  ])("marks in the turn, by its place in that turn: %s", async (_, control) => {
    const user = userEvent.setup();
    render(control);
    dragSelect(turnText(2), 0, 3);
    await user.click(button("ORG"));
    expect(listed()).toEqual(["ORG台積電(#7: 0, 3)"]);
    expect(within(turnText(2)).getByTestId("sequence-span")).toHaveTextContent("台積電");
    expect(spans()).toHaveLength(1);
  });

  it("takes the same place in another turn for another mark", async () => {
    const user = userEvent.setup();
    render(<Sequence start={[at(1, 0, 2)]} />);
    dragSelect(turnText(2), 0, 2);
    await user.click(button("ORG"));
    expect(listed()).toEqual(["ORG魏哲(#1: 0, 2)", "ORG台積(#7: 0, 2)"]);
  });

  it("連點三下選整則發言: exactly one entity, with the type chosen before", async () => {
    const user = userEvent.setup();
    render(<Entities />);
    await user.click(button("ORG"));
    tripleClick(turnText(1), 0, 3);
    expect(listed()).toEqual(["ORG魏哲家在台北(#1: 0, 6)"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("what is refused in a dialogue", () => {
  it("says it in the dialogue, one sentence at a time, and keeps the selection when it crosses", async () => {
    const user = userEvent.setup();
    render(<Sequence start={[at(1, 0, 2)]} />);
    dragSelect(turnText(0), 0, 3);
    dragAcross(turnText(1), 1, turnText(2), 2);
    expect(screen.getByRole("alert")).toHaveTextContent(WORDS.crossTurn);
    await user.click(button("ORG"));
    expect(listed()).toEqual(["ORG魏哲(#1: 0, 2)", "ORG台積電(#7: 0, 3)"]);
    expect(screen.queryByRole("alert")).toBeNull();

    dragSelect(turnText(1), 1, 3);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("新圈選的範圍與既有標記相交");
    expect(screen.getByTestId("dialogue-selection-tray")).toContainElement(alert);
    expect(listed()).toHaveLength(2);
  });
});

describe("marks without a place", () => {
  it("lists them in the answer's order, draws none of them, and deletes one", async () => {
    const user = userEvent.setup();
    render(<Entities start={[UNPLACED, at(0, 0, 3), NOWHERE]} />);
    expect(listed()).toEqual(["PER張忠謀(#1)", "ORG台積電(#7: 0, 3)", "PER劉德音"]);
    expect(spans()).toEqual(["台積電"]);
    const [first] = screen.getAllByRole("button", { name: "刪除" });
    if (first === undefined) throw new Error("no row");
    await user.click(first);
    expect(listed()).toEqual(["ORG台積電(#7: 0, 3)", "PER劉德音"]);
  });

  it("draws only the marks it is told to, and lists all", () => {
    const [long, short] = [at(0, 0, 5), at(0, 3, 6)];
    render(<Entities start={[long, short]} drawn={[long]} />);
    expect(spans()).toEqual(["台積電董事"]);
    expect(listed()).toHaveLength(2);
  });

  it("does not let one be an end of a relation, though the words are the same", async () => {
    const user = userEvent.setup();
    render(<Unified start={[{ label: "PER", text: "魏哲家", utterance: 2 }]} />);
    dragSelect(turnText(1), 0, 3);
    await user.click(button("E1/Arg1"));
    expect(screen.getByText("該選取不是已標記的實體，請先在上方標記實體")).toBeVisible();
    expect(screen.getByText("E1：—")).toBeInTheDocument();
  });
});

describe("relations over a dialogue", () => {
  it("三元組的三個部分各記所屬發言", async () => {
    const user = userEvent.setup();
    render(<Unified start={[at(0, 0, 3), at(2, 0, 3)]} />);
    for (const [turn, start, end, step] of [
      [0, 0, 3, "E1/Arg1"],
      [1, 3, 4, "Relation"],
      [2, 0, 3, "E2/Arg2"],
    ] as const) {
      dragSelect(turnText(turn), start, end);
      await user.click(button(step));
    }
    await user.click(button("新增"));
    expect(tripleEnds()).toEqual(["台積電 (#7:0,3)", "在 (#1:3,4)", "台積電 (#7:0,3)"]);
  });

  it("對話串上刪除實體只帶走同一則的三元組", async () => {
    const user = userEvent.setup();
    const triple = (segment: number): Triple => ({
      e1: placed(slot(segment, 0, 3)),
      rel: placed(slot(1, 3, 4)),
      e2: placed(slot(segment, 0, 3)),
      type: null,
    });
    render(<Unified start={[at(0, 0, 3), at(2, 0, 3)]} triples={[triple(0), triple(2)]} />);
    const [first] = screen.getAllByRole("button", { name: "刪除" });
    if (first === undefined) throw new Error("no row");
    await user.click(first);
    expect(screen.getAllByTestId("relation-triple-row")).toHaveLength(1);
    expect(screen.getByText("連帶 1 筆")).toBeVisible();
    expect(spans()).toEqual(["台積電"]);
    expect(within(turnText(2)).getByTestId("sequence-span")).toBeInTheDocument();
  });

  it("takes entities that came with the item, and does not write the selection twice in plain text", async () => {
    const user = userEvent.setup();
    render(<Relations />);
    await user.click(button("純文字"));
    dragSelect(turnText(2), 0, 3);
    expect(screen.getByText(/^目前選取：/)).toHaveTextContent("目前選取：台積電 (#7:0,3)");
    expect(screen.queryByText("已選取「台積電」")).toBeNull();
    await user.click(button("E1/Arg1"));
    expect(screen.getByText(/^E1：/)).toHaveTextContent("E1：台積電 (#7:0,3)");
  });
});

describe("only to be looked at", () => {
  it.each<[string, ReactElement]>([
    ["sequence tagging", <Sequence key="s" readOnly start={[at(0, 0, 3), UNPLACED]} />],
    ["entities", <Entities key="e" readOnly start={[at(0, 0, 3), UNPLACED]} />],
    ["entities with relations", <Unified key="u" readOnly start={[at(0, 0, 3), UNPLACED]} />],
    ["relations", <Relations key="r" readOnly />],
  ])(
    "%s: no cursor, no sentence and nothing to delete, and both ways to show it",
    async (_, control) => {
      const user = userEvent.setup();
      render(control);
      expect(spans().length).toBeGreaterThan(0);
      expect(screen.queryByRole("textbox")).toBeNull();
      dragAcross(turnText(0), 0, turnText(1), 2);
      longPress(turnText(0), 0, 2);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByTestId("dialogue-selection-tray")).toBeNull();
      expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual([
        "顯示已標實體",
        "純文字",
      ]);
      await user.click(button("純文字"));
      expect(spans()).toEqual([]);
    },
  );
});
