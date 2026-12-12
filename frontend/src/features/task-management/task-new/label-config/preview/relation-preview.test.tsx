/**
 * The relation identification builder (spec task-label-config 「關係識別預覽的建構器」).
 * The entities come in as props (Q17): these tests pass two fixed entities and
 * one triple; the product screen passes none.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { chosenOf, defaultValues, previewRecord } from "../label-config.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";
import { RelationPreview, type Triple } from "./relation-preview";
import { dragSelect } from "./span-previews.test-helper";

const TEXT = "吸菸導致肺癌";
const RECORD = previewRecord({ text: TEXT }, { text: "input" });
const ENTITIES = [
  { start: 0, end: 2 },
  { start: 4, end: 6 },
];
const TRIPLE: Triple = {
  e1: { start: 0, end: 2, text: "吸菸" },
  rel: { start: 2, end: 4, text: "導致" },
  e2: { start: 4, end: 6, text: "肺癌" },
  type: null,
};

function relation(types: string[]) {
  const values = defaultValues(["relation_identification"]);
  const chosen = chosenOf(["relation_identification"], {
    relation_identification: { ...values.relation_identification, relation_types: types },
  });
  const [type] = chosen;
  if (type === undefined) throw new Error("expected relation identification");
  return (
    <RelationPreview
      type={type}
      chosen={chosen}
      record={RECORD}
      locale="zh-TW"
      entities={ENTITIES}
      initialTriples={[TRIPLE]}
    />
  );
}

describe("RelationPreview", () => {
  it("[03-02-S101] has no type badge or 類型 button while the semantic types are empty", () => {
    render(relation([]));

    const row = screen.getByTestId("relation-triple-row");
    expect(row).toHaveTextContent("吸菸導致肺癌");
    expect(within(row).queryByRole("button", { name: "類型" })).toBeNull();
    expect(within(row).queryByText(/類型：/)).toBeNull();
  });

  it("[03-02-S102] shows the 類型 button once a type is added, its menu listing only the current types", async () => {
    const user = userEvent.setup();
    const { rerender } = render(relation([]));

    rerender(relation(["causes"]));
    await user.click(
      within(screen.getByTestId("relation-triple-row")).getByRole("button", { name: "類型" }),
    );

    const menu = screen.getByRole("dialog", { name: "類型" });
    expect(
      within(menu)
        .getAllByRole("button")
        .map((option) => option.textContent),
    ).toEqual(["causes"]);
    await user.click(within(menu).getByRole("button", { name: "causes" }));
    expect(screen.getByTestId("relation-triple-row")).toHaveTextContent("類型：causes");
  });

  it("退回取消上一步: undo clears Rel, keeps E1, and Add stays disabled", async () => {
    const user = userEvent.setup();
    render(relation([]));
    const text = () =>
      screen.getByText((_, node) => node?.tagName === "P" && node.textContent === TEXT);

    dragSelect(text(), 0, 2);
    await user.click(screen.getByRole("button", { name: "E1/Arg1" }));
    dragSelect(text(), 2, 4);
    await user.click(screen.getByRole("button", { name: "Relation" }));
    await user.click(screen.getByRole("button", { name: "退回" }));

    expect(screen.getByText("E1：吸菸")).toBeInTheDocument();
    expect(screen.getByText("Rel：—")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新增" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Relation" })).toBeEnabled();
  });

  it("adds a triple once E1, Relation and E2 are filled", async () => {
    const user = userEvent.setup();
    render(relation([]));
    const text = () =>
      screen.getByText((_, node) => node?.tagName === "P" && node.textContent === TEXT);

    for (const [start, end, step] of [
      [0, 2, "E1/Arg1"],
      [2, 4, "Relation"],
      [4, 6, "E2/Arg2"],
    ] as const) {
      dragSelect(text(), start, end);
      await user.click(screen.getByRole("button", { name: step }));
    }
    await user.click(screen.getByRole("button", { name: "新增" }));

    expect(screen.getAllByTestId("relation-triple-row")).toHaveLength(2);
  });

  it("asks for a selection before a step is filled", async () => {
    render(relation([]));

    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByRole("alert")).toHaveTextContent("請先在文字中選取");
  });

  it("沒有實體來源時是空的建構器: the product screen shows no entity and no triple", () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["relation_identification"])}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
      />,
    );

    expect(screen.queryByTestId("sequence-span")).toBeNull();
    expect(screen.getByText("（尚無三元組，請從上方新增）")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "E1/Arg1" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Relation" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "E2/Arg2" })).toBeDisabled();
    expect(screen.getByText("E1：—")).toHaveAttribute("data-current", "true");
  });

  it("deletes a triple from the list", async () => {
    render(relation([]));

    await userEvent
      .setup()
      .click(
        within(screen.getByTestId("relation-triple-row")).getByRole("button", { name: "刪除" }),
      );

    expect(screen.queryByTestId("relation-triple-row")).toBeNull();
    expect(screen.getByText("（尚無三元組，請從上方新增）")).toBeInTheDocument();
  });

  it("shows the notice instead of the text when the source was omitted", () => {
    const values = defaultValues(["relation_identification"]);
    const chosen = chosenOf(["relation_identification"], values);
    const [type] = chosen;
    if (type === undefined) throw new Error("expected relation identification");
    render(
      <RelationPreview
        type={type}
        chosen={chosen}
        record={{ ...RECORD, firstRecord: { columns: ["text"], view: null } }}
        locale="zh-TW"
      />,
    );

    expect(screen.getByText("這一欄內容太大，無法預覽")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "E1/Arg1" })).toBeEnabled();
  });
});
