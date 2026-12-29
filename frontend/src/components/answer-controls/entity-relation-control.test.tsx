/** Entities and relations over one text: both are given and each reports its own changes. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { dragSelect } from "./answer-controls.test-helper";
import { EntityRelationControl, type EntityRelationControlProps } from "./entity-relation-control";
import { placed, type Triple } from "./relation-triples";
import type { LabelledSpan } from "./span-rules";

const entity = (start: number, end: number): LabelledSpan => ({
  segment: null,
  start,
  end,
  label: "X",
});

function draw(
  given: Partial<Pick<EntityRelationControlProps, "framed" | "headingLevel">> = {},
  ticked: "entity" | "relation" | null = null,
) {
  const onEntities = vi.fn<(entities: LabelledSpan[]) => void>();
  const onTriples = vi.fn<(triples: Triple[]) => void>();
  const tick = (id: string) => ({
    on: id === ticked,
    version: 0,
    id,
    onToggle: vi.fn<() => void>(),
  });
  const ticks = { entity: tick("entity"), relation: tick("relation") };
  const { container, unmount } = render(
    <EntityRelationControl
      {...given}
      items={[{ segment: null, name: null, source: { kind: "text", text: "吸菸導致肺癌" } }]}
      labels={[{ name: "X", color: null }]}
      entities={[entity(0, 2), entity(4, 6)]}
      onEntities={onEntities}
      triples={[]}
      onTriples={onTriples}
      types={[]}
      snap="character"
      locale="zh-TW"
      entity={{ name: "實體", tick: ticks.entity, allowsBypass: true }}
      relation={{ name: "關係", tick: ticks.relation, allowsBypass: false }}
    />,
  );
  return { container, unmount, onEntities, onTriples, ticks, user: userEvent.setup() };
}

describe("EntityRelationControl", () => {
  it("uses one drag for an entity and for a triple, and reports each apart", async () => {
    const { onEntities, onTriples, user } = draw();
    const text = screen.getByTestId("sequence-source-text");
    const press = (name: string) => user.click(screen.getByRole("button", { name }));

    dragSelect(text, 0, 2);
    await press("E1/Arg1");
    dragSelect(text, 2, 4);
    await press("Relation");
    await press("X");
    expect(onEntities).toHaveBeenCalledExactlyOnceWith([entity(0, 2), entity(4, 6), entity(2, 4)]);
    dragSelect(text, 4, 6);
    await press("E2/Arg2");
    await press("新增");

    expect(onTriples).toHaveBeenCalledOnce();
    expect(onTriples.mock.calls[0]?.[0]).toMatchObject([
      { e1: { text: "吸菸" }, rel: { text: "導致" }, e2: { text: "肺癌" } },
    ]);
    expect(screen.queryByTestId("relation-triple-row")).toBeNull();
  });

  it("draws a tick for each type that allows it, and reports its press", async () => {
    const { ticks, user } = draw();

    await user.click(screen.getByRole("button", { name: "實體：無法判定 (Bypass)" }));

    expect(ticks.entity.onToggle).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "關係：無法判定 (Bypass)" })).toBeNull();
  });

  it.each([
    [{}, 1, ["H4", "H5", "H5", "H5", "H5"]],
    [{ framed: false, headingLevel: 3 } as const, 0, ["H2", "H3", "H3", "H3", "H3"]],
  ])("with %j it draws %i rule and its headings are %j", (given, rules, levels) => {
    const { container } = draw(given);

    expect(container.querySelectorAll("[data-slot=separator]")).toHaveLength(rules);
    expect(container.querySelectorAll(".border-dashed.border-t")).toHaveLength(rules);
    expect(screen.getByRole("region", { name: "整合預覽" }).classList.contains("border")).toBe(
      rules === 1,
    );
    expect(screen.getAllByRole("heading").map((title) => title.tagName)).toEqual(levels);
  });

  it("整合時兩個勾選: the entity's turns the whole block off, the relation's only its part", () => {
    const off = (node: HTMLElement) => node.closest("[inert]") !== null;
    const { unmount } = draw({}, "relation");
    expect(off(screen.getByTestId("sequence-source-text"))).toBe(false);
    expect(off(screen.getByText("E1/Arg1"))).toBe(true);
    unmount();

    draw({}, "entity");
    expect(off(screen.getByText("E1/Arg1"))).toBe(true);
    expect(off(screen.getByTestId("sequence-source-text"))).toBe(true);
    expect(off(screen.getByRole("button", { name: "實體：無法判定 (Bypass)" }))).toBe(false);
  });
});

const TEXT = "吸菸導致肺癌";
const part = (start: number, end: number) =>
  placed({ segment: null, start, end, text: TEXT.slice(start, end) });
const triple = (type: string): Triple => ({
  e1: part(0, 2),
  rel: part(2, 4),
  e2: part(4, 6),
  type,
});
const TRIPLES = [triple("a"), triple("b"), triple("c")];
const LINKED = "關係一併記為無法判定，清除了";

/**
 * The block as a page with an answer uses it: it clears what a tick clears and
 * says how many triples went. What a tick taken back starts from is the page's.
 */
function Page({ triples: first = [] as Triple[] }) {
  const [entities, setEntities] = useState([entity(0, 2), entity(4, 6)]);
  const [triples, setTriples] = useState(first);
  const [off, setOff] = useState({ entity: false, relation: false });
  const [cleared, setCleared] = useState(0);
  const tick = (id: "entity" | "relation", onToggle: () => void) => ({
    on: off[id],
    version: off[id] ? 1 : 0,
    id,
    onToggle,
  });
  return (
    <EntityRelationControl
      items={[{ segment: null, name: null, source: { kind: "text", text: TEXT } }]}
      labels={[{ name: "X", color: null }]}
      entities={entities}
      onEntities={setEntities}
      triples={triples}
      onTriples={setTriples}
      types={["a", "b", "c"]}
      snap="character"
      locale="zh-TW"
      linkedNote={off.entity ? `${LINKED} ${String(cleared)} 筆` : undefined}
      entity={{
        name: "實體",
        allowsBypass: true,
        tick: tick("entity", () => {
          const on = !off.entity;
          setOff({ entity: on, relation: false });
          setCleared(on ? triples.length : 0);
          setEntities(on ? [] : [entity(0, 2)]);
          setTriples(on ? [] : first);
        }),
      }}
      relation={{
        name: "關係",
        allowsBypass: true,
        tick: tick("relation", () => {
          setOff({ ...off, relation: !off.relation });
          setTriples(off.relation ? first : []);
        }),
      }}
    />
  );
}

const chip = (name: string) => screen.getByRole("button", { name: `${name}：無法判定 (Bypass)` });
const isOff = (node: HTMLElement) => node.closest("[inert]") !== null;
const rows = () => screen.queryAllByTestId("relation-triple-row");
const note = () => screen.queryByText(new RegExp(LINKED));

describe("entities and relations of one answer", () => {
  it("[04-02-S116] 整合模式共用文本: one text, and both lists in one block", () => {
    render(<Page triples={TRIPLES} />);
    const block = within(screen.getByRole("region", { name: "整合預覽" }));

    expect(block.getAllByTestId("sequence-source-text")).toHaveLength(1);
    expect(block.getByRole("heading", { name: "已標記實體" })).toBeInTheDocument();
    expect(block.getByRole("heading", { name: "已建立的三元組" })).toBeInTheDocument();
    expect(note()).toBeNull();
  });

  it("[04-02-S117] 整合模式的實體可編輯: an entity just marked can be an end", async () => {
    const user = userEvent.setup();
    render(<Page />);
    dragSelect(screen.getByTestId("sequence-source-text"), 2, 4);
    await user.click(screen.getByRole("button", { name: "X" }));
    dragSelect(screen.getByTestId("sequence-source-text"), 2, 4);
    await user.click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByText(/^E1：/)).toHaveTextContent("E1：導致 (2,4)");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("[04-02-S143] 整合模式勾實體的無法判定: all of it is off, and it says so of the relations", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(chip("實體"));

    expect(isOff(screen.getByTestId("sequence-source-text"))).toBe(true);
    expect(isOff(screen.getByText("E1/Arg1"))).toBe(true);
    expect(screen.queryByText("已標記實體")).toBeNull();
    // It stands above the relations, not faded and not hidden from a screen reader.
    const said = screen.getByTestId("bypass-linked-note");
    expect(said).toHaveTextContent(LINKED);
    expect(isOff(said)).toBe(false);
    expect(said.closest(".opacity-50")).toBeNull();
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(
      screen.getByTestId("sequence-source-text").compareDocumentPosition(said) & after,
    ).toBeTruthy();
    expect(said.compareDocumentPosition(screen.getByText("關係類型")) & after).toBeTruthy();
  });

  it("shows the relations' tick as ticked meanwhile, and does not let go of it", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(chip("實體"));

    expect(chip("關係")).toHaveAttribute("aria-pressed", "true");
    expect(chip("關係")).toHaveAttribute("aria-disabled", "true");
    expect(chip("關係")).toHaveAccessibleDescription(new RegExp(LINKED));
    chip("關係").focus();
    await user.keyboard("{Enter}");
    await user.click(chip("關係"));

    expect(chip("關係")).toHaveFocus();
    expect(chip("關係")).toHaveAttribute("aria-pressed", "true");
    expect(chip("實體")).not.toHaveAttribute("aria-disabled");
    expect(note()).not.toBeNull();
  });

  it("[04-02-S144] 整合模式勾關係的無法判定: only the relations are off, the entities stay", async () => {
    const user = userEvent.setup();
    render(<Page triples={TRIPLES} />);
    await user.click(chip("關係"));

    expect(rows()).toHaveLength(0);
    expect(isOff(screen.getByText("E1/Arg1"))).toBe(true);
    expect(isOff(screen.getByTestId("sequence-source-text"))).toBe(false);
    expect(screen.getAllByRole("button", { name: "刪除" })).toHaveLength(2);
    expect(chip("實體")).toHaveAttribute("aria-pressed", "false");
    expect(note()).toBeNull();
  });

  it("[04-02-S325] 勾實體的無法判定會說明清除了三元組", async () => {
    const user = userEvent.setup();
    render(<Page triples={TRIPLES} />);
    expect(rows()).toHaveLength(3);
    await user.click(chip("實體"));

    expect(rows()).toHaveLength(0);
    expect(screen.getByTestId("bypass-linked-note")).toHaveTextContent(`${LINKED} 3 筆`);
  });

  it.each([[["實體"]], [["關係", "實體"]]])(
    "[04-02-S328] 取消實體的無法判定時關係一起恢復: after %j",
    async (ticked) => {
      const user = userEvent.setup();
      render(<Page triples={TRIPLES} />);
      for (const name of ticked) await user.click(chip(name));
      await user.click(chip("實體"));

      expect(note()).toBeNull();
      for (const name of ["實體", "關係"]) {
        expect(chip(name)).toHaveAttribute("aria-pressed", "false");
        expect(chip(name)).not.toHaveAttribute("aria-disabled");
      }
      expect(isOff(screen.getByTestId("sequence-source-text"))).toBe(false);
      expect(isOff(screen.getByText("E1/Arg1"))).toBe(false);
      expect(rows()).toHaveLength(3);
      await user.click(chip("關係"));
      expect(chip("關係")).toHaveAttribute("aria-pressed", "true");
    },
  );
});
