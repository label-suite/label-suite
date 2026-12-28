/** Relations over entities that are given, read-only: only the triples are reported. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { dragSelect, tripleEnds } from "./answer-controls.test-helper";
import { RelationControl } from "./relation-control";
import { placed, type TextSlot, type Triple } from "./relation-triples";

const slot = (text: string, start: number): TextSlot => ({
  segment: null,
  start,
  end: start + text.length,
  text,
});
const SMOKING = slot("吸菸", 0);
const CANCER = slot("肺癌", 4);

it("draws the triples it is given and reports a new one between two of the entities", async () => {
  const user = userEvent.setup();
  const onTriples = vi.fn<(triples: Triple[]) => void>();
  const given: Triple = {
    e1: placed(CANCER),
    rel: { text: "因為", position: null },
    e2: placed(SMOKING),
    type: null,
  };
  render(
    <RelationControl
      name="關係"
      items={[{ segment: null, name: null, source: { kind: "text", text: "吸菸導致肺癌" } }]}
      entities={[SMOKING, CANCER]}
      types={[]}
      triples={[given]}
      onTriples={onTriples}
      notice={<p>先看這裡</p>}
    />,
  );
  const text = screen.getByText(
    (_, node) => node?.tagName === "P" && node.textContent === "吸菸導致肺癌",
  );
  const press = (name: string) => user.click(screen.getByRole("button", { name }));

  expect(screen.getByText("先看這裡")).toBeInTheDocument();
  expect(tripleEnds()).toEqual(["肺癌 (4,6)", "因為", "吸菸 (0,2)"]);
  dragSelect(text, 0, 2);
  await press("E1/Arg1");
  dragSelect(text, 2, 4);
  await press("Relation");
  await press("E2/Arg2");
  expect(screen.getByRole("alert")).toHaveTextContent("該選取不是資料中的既有實體");
  dragSelect(text, 4, 6);
  await press("E2/Arg2");
  await press("新增");

  expect(onTriples).toHaveBeenCalledExactlyOnceWith([
    given,
    {
      e1: placed(SMOKING),
      rel: { text: "導致", position: { segment: null, start: 2, end: 4 } },
      e2: placed(CANCER),
      type: null,
    },
  ]);
  expect(screen.getAllByTestId("relation-triple-row")).toHaveLength(1);
});

it("draws the ends of a triple without a place as text alone, and no rule when asked", () => {
  const { container } = render(
    <RelationControl
      name="關係"
      items={[{ segment: null, name: null, source: { kind: "text", text: "吸菸導致肺癌" } }]}
      entities={[]}
      types={[]}
      triples={[
        {
          e1: { text: "左心耳", position: null },
          rel: { text: "位於", position: null },
          e2: { text: "心臟", position: null },
          type: null,
        },
      ]}
      onTriples={() => undefined}
      headingLevel={3}
      ruled={false}
    />,
  );

  expect(tripleEnds()).toEqual(["左心耳", "位於", "心臟"]);
  expect(container.querySelector("[data-slot=separator]")).toBeNull();
  expect(screen.getAllByRole("heading").map((title) => title.tagName)).toEqual(["H3", "H3"]);
});

it("lists the entities it is told to, takes one that is only listed where he selects its words, and offers no 「刪除」", async () => {
  const user = userEvent.setup();
  const onTriples = vi.fn<(triples: Triple[]) => void>();
  const list = [
    { ...SMOKING, label: "" },
    { label: "疾病", text: "肺癌" },
    { label: "", text: "心臟" },
  ];
  render(
    <RelationControl
      name="關係"
      items={[{ segment: null, name: null, source: { kind: "text", text: "吸菸導致肺癌" } }]}
      entities={[SMOKING]}
      listed={list}
      types={[]}
      triples={[]}
      onTriples={onTriples}
    />,
  );
  const text = screen.getByText(
    (_, node) => node?.tagName === "P" && node.textContent === "吸菸導致肺癌",
  );
  const heading = screen.getByRole("heading", { name: "已標記實體" });
  const rows = within(heading.parentElement ?? document.body).getAllByRole("listitem");

  expect(rows.map((row) => row.textContent)).toEqual(["吸菸(0, 2)", "疾病肺癌", "心臟"]);
  expect(screen.queryByRole("button", { name: "刪除" })).toBeNull();
  expect(within(text).getAllByTestId("sequence-span")).toHaveLength(1);

  dragSelect(text, 4, 6);
  await user.click(screen.getByRole("button", { name: "E1/Arg1" }));
  dragSelect(text, 2, 4);
  await user.click(screen.getByRole("button", { name: "Relation" }));
  dragSelect(text, 0, 2);
  await user.click(screen.getByRole("button", { name: "E2/Arg2" }));
  await user.click(screen.getByRole("button", { name: "新增" }));

  expect(onTriples.mock.calls[0]?.[0][0]?.e1).toEqual(placed(CANCER));
});
