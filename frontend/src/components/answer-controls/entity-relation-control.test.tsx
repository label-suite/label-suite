/** Entities and relations over one text: both are given and each reports its own changes. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { dragSelect } from "./answer-controls.test-helper";
import { EntityRelationControl, type EntityRelationControlProps } from "./entity-relation-control";
import type { Triple } from "./relation-triples";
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
