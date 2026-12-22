/**
 * Relation identification used alone (spec task-label-config 「關係識別預覽的建構器」
 * 「單獨使用關係識別時實體唯讀」): the existing entities are the two ends of the
 * relation column's triples in the preview record, highlighted read-only.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";
import { plainClasses } from "@/test/plain-classes";

import type { PrefillTriple, PrefillValue } from "../../dataset/prefill-scan";
import { OPTIONS_EN } from "../../task-new-fixtures.test-helper";
import {
  chosenOf,
  defaultValues,
  previewPrefillOf,
  previewRecord,
} from "../label-config.test-helper";
import { StepTwoHost } from "../step-two-card-host.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";
import { RelationPreview } from "./relation-preview";
import {
  dragSelect,
  expectPreviewTitle,
  gapAround,
  itemTitles,
  PAIR_RECORD,
  pairText,
  tripleEnds,
} from "./span-previews.test-helper";

const TEXT = "吸菸導致肺癌";
const RECORD = previewRecord({ text: TEXT }, { text: "input" });
const TRIPLE: PrefillTriple = {
  e1: { segment: null, start: 0, end: 2, text: "吸菸" },
  rel: { text: "導致", position: null },
  e2: { segment: null, start: 4, end: 6, text: "肺癌" },
  relationType: null,
};
const SERVICE = "這家餐廳的服務很好";
const SERVICE_TRIPLE: PrefillTriple = {
  e1: { segment: null, start: 5, end: 7, text: "服務" },
  rel: { text: "is", position: null },
  e2: { segment: null, start: 7, end: 9, text: "很好" },
  relationType: null,
};

const triples = (...items: PrefillTriple[]): PrefillValue => ({ shape: "triples", value: items });

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

function relation(types: string[], value: PrefillValue | null = triples(TRIPLE), record = RECORD) {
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
      record={record}
      inputFieldCount={1}
      itemNames={[]}
      locale="zh-TW"
      prefill={{ value, rejected: [], problems: [], column: null }}
    />
  );
}

function sourceText(text: string): HTMLElement {
  return screen.getByText((_, node) => node?.tagName === "P" && node.textContent === text);
}

function highlighted(): string[] {
  return screen.getAllByTestId("sequence-span").map((node) => node.textContent);
}

const NOTICE =
  "關係識別需要資料集裡已有實體才能建立關係。若要自己標出實體，請回到第一步同時選擇「實體辨識」。";

describe("RelationPreview", () => {
  it("[03-02-S94] highlights the triples' ends read-only, with no entity chips, list or controls", () => {
    render(
      relation([], triples(SERVICE_TRIPLE), previewRecord({ text: SERVICE }, { text: "input" })),
    );

    expect(highlighted()).toEqual(["服務", "很好"]);
    expect(screen.queryByText("實體類型")).toBeNull();
    expect(screen.queryByText("已標記實體")).toBeNull();
    const buttons = screen
      .getAllByRole("button")
      .filter((button) => button.closest("[data-testid='relation-triple-row']") === null)
      .map((button) => button.textContent);
    expect(buttons).toEqual(["E1/Arg1", "Relation", "E2/Arg2", "退回", "新增"]);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it("[03-02-S95] refuses a selection that is not an existing entity", async () => {
    render(
      relation([], triples(SERVICE_TRIPLE), previewRecord({ text: SERVICE }, { text: "input" })),
    );

    dragSelect(sourceText(SERVICE), 2, 4);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "該選取不是資料中的既有實體，請選取已高亮的實體",
    );
    expect(screen.getByText("E1：—")).toBeInTheDocument();
  });

  it("takes a highlighted entity as E1", async () => {
    render(
      relation([], triples(SERVICE_TRIPLE), previewRecord({ text: SERVICE }, { text: "input" })),
    );

    dragSelect(sourceText(SERVICE), 5, 7);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByText("E1：服務 (5,7)")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("兩種三元組寫法都帶得進來: the prefilled triple is listed with both ends highlighted", () => {
    render(
      relation([], triples(SERVICE_TRIPLE), previewRecord({ text: SERVICE }, { text: "input" })),
    );

    const row = screen.getByTestId("relation-triple-row");
    expect(row).toHaveTextContent("服務 (5,7)is很好 (7,9)");
    expect(row).toHaveAttribute("data-e1", "5,7");
    expect(row).toHaveAttribute("data-e2", "7,9");
  });

  it("[03-02-S101] has no type badge or 類型 button while the semantic types are empty", () => {
    render(relation([]));

    const row = screen.getByTestId("relation-triple-row");
    expect(row).toHaveTextContent("吸菸 (0,2)導致肺癌 (4,6)");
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

  it("三元組的「刪除」鈕與清單的相同: error-outline in 2xs, last in the row and centred beside 類型", () => {
    render(relation(["causes"]));
    const row = within(screen.getByTestId("relation-triple-row"));
    const remove = row.getByRole("button", { name: "刪除" });

    expect(remove).toHaveAttribute("data-variant", "error-outline");
    expect(remove).toHaveAttribute("data-size", "2xs");
    const actions = remove.parentElement;
    if (actions === null) throw new Error("expected the actions' container");
    expect(within(actions).getAllByRole("button")).toEqual([
      row.getByRole("button", { name: "類型" }),
      remove,
    ]);
    expect(plainClasses(actions, /^items-/)).toEqual(["items-center"]);
    expect(actions).toHaveClass("ml-auto", "flex", "gap-2.5");
  });

  it("樣式修正不改行為: 類型 is outlined in the primary colour, as tall as 刪除, in the same row box", () => {
    render(relation(["causes"]));
    const row = screen.getByTestId("relation-triple-row");
    const type = within(row).getByRole("button", { name: "類型" });

    expect(type).toHaveAttribute("data-variant", "primary-outline");
    expect(type).toHaveAttribute("data-size", "2xs");
    expect(plainClasses(row, /^(?:bg|border|rounded|p[xy]?)(?:-|$)/)).toEqual([
      "bg-card",
      "border",
      "border-border",
      "px-(--space-sm)",
      "py-1",
      "rounded-(--radius-md)",
    ]);
  });

  it("shows the prefilled semantic type as the triple's badge", () => {
    render(relation(["causes"], triples({ ...TRIPLE, relationType: "causes" })));

    expect(screen.getByTestId("relation-triple-row")).toHaveTextContent("類型：causes");
  });

  it("退回取消上一步: undo clears Rel, keeps E1, and Add stays disabled", async () => {
    const user = userEvent.setup();
    render(relation([]));

    dragSelect(sourceText(TEXT), 0, 2);
    await user.click(screen.getByRole("button", { name: "E1/Arg1" }));
    dragSelect(sourceText(TEXT), 2, 4);
    await user.click(screen.getByRole("button", { name: "Relation" }));
    await user.click(screen.getByRole("button", { name: "退回" }));

    expect(screen.getByText("E1：吸菸 (0,2)")).toBeInTheDocument();
    expect(screen.getByText("Rel：—")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新增" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Relation" })).toBeEnabled();
  });

  it("adds a triple once E1, Relation and E2 are filled", async () => {
    const user = userEvent.setup();
    render(relation([]));

    for (const [start, end, step] of [
      [4, 6, "E1/Arg1"],
      [2, 4, "Relation"],
      [0, 2, "E2/Arg2"],
    ] as const) {
      dragSelect(sourceText(TEXT), start, end);
      await user.click(screen.getByRole("button", { name: step }));
    }
    await user.click(screen.getByRole("button", { name: "新增" }));

    const rows = screen.getAllByTestId("relation-triple-row");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveAttribute("data-e1", "4,6");
  });

  it("asks for a selection before a step is filled", async () => {
    render(relation([]));

    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByRole("alert")).toHaveTextContent("請先在文字中選取");
  });

  it("沒有實體來源時是空的建構器: no entity, no triple and no demo entity", () => {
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
    expect(screen.queryByRole("button", { name: "刪除" })).toBeNull();
    expect(screen.getByRole("button", { name: "E1/Arg1" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Relation" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "E2/Arg2" })).toBeDisabled();
    expect(screen.getByText("E1：—")).toHaveAttribute("data-current", "true");
  });

  it("[03-02-S182] tells why there are no entities above the text, with no button, and does not block 下一步", () => {
    render(<StepTwoHost keys={["relation_identification"]} />);

    const notice = screen.getByRole("note");
    expect(notice).toHaveTextContent(NOTICE);
    expect(within(notice).queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("sequence-span")).toBeNull();
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
  });

  it("[03-02-S182] (English) words the notice in English", async () => {
    await i18n.changeLanguage("en");
    const chosen = chosenOf(
      ["relation_identification"],
      defaultValues(["relation_identification"], OPTIONS_EN),
      OPTIONS_EN,
    );
    const [type] = chosen;
    if (type === undefined) throw new Error("expected relation identification");
    render(
      <RelationPreview
        type={type}
        chosen={chosen}
        record={RECORD}
        inputFieldCount={1}
        itemNames={[]}
        locale="en"
      />,
    );

    expect(screen.getByRole("note")).toHaveTextContent(
      "Relation Identification needs entities already in the dataset. To mark entities yourself, go back to Step 1 and also select Entity Recognition.",
    );
  });

  it("第一筆沒有三元組而後面的紀錄有時仍提示: the notice shows, nothing is highlighted, the types stay", () => {
    render(relation(["causes"], triples()));

    expect(screen.getByRole("note")).toHaveTextContent(NOTICE);
    expect(screen.queryByTestId("sequence-span")).toBeNull();
  });

  it("[03-02-S174] has only the 關係識別 card title, no inner 關係識別預覽 title", () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["relation_identification"])}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
      />,
    );

    const block = screen.getByRole("region", { name: "關係識別" });
    expect(
      within(block)
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual(["關係識別", "關係類型", "已建立的三元組"]);
    expect(screen.queryByText(/關係識別預覽/)).toBeNull();
  });

  it("[03-02-S99] choosing relation identification alone adds no entity recognition", () => {
    render(<StepTwoHost keys={["relation_identification"]} />);

    expect(screen.queryByRole("region", { name: "實體辨識" })).toBeNull();
    expect(screen.queryByText("整合預覽")).toBeNull();
    expect(screen.queryByText(/依賴：/)).toBeNull();
    expect(screen.getByRole("region", { name: "關係識別" })).toBeInTheDocument();
  });

  it("shows the notice instead of the text when the source was omitted", () => {
    render(relation([], null, { ...RECORD, firstRecord: { columns: ["text"], view: null } }));

    expect(screen.getByText("這一欄內容太大，無法預覽")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "E1/Arg1" })).toBeEnabled();
  });
});

describe("RelationPreview: an item pair", () => {
  const pairTriple: PrefillTriple = {
    e1: { segment: 0, start: 0, end: 2, text: "王小" },
    rel: { text: "is", position: null },
    e2: { segment: 1, start: 0, end: 2, text: "小明" },
    relationType: null,
  };
  function renderPair(entry: Parameters<typeof previewPrefillOf>[0][string]) {
    return render(
      <LabelPreviewPanel
        chosen={chosenOf(["relation_identification"])}
        record={PAIR_RECORD}
        inputFieldCount={2}
        locale="zh-TW"
        prefill={previewPrefillOf({ relation_identification: entry })}
      />,
    );
  }

  it("兩段同起訖的既有實體都有高亮: one in each text", () => {
    renderPair({ value: triples(pairTriple) });

    expect(itemTitles()).toEqual(["premise", "hypothesis"]);
    expect(within(pairText(0)).getByTestId("sequence-span")).toHaveTextContent("王小");
    expect(within(pairText(1)).getByTestId("sequence-span")).toHaveTextContent("小明");
  });

  it("uses the equal range of either text as an argument, each with its own name", async () => {
    const user = userEvent.setup();
    renderPair({ value: triples(pairTriple) });

    dragSelect(pairText(1), 0, 2);
    await user.click(screen.getByRole("button", { name: "E1/Arg1" }));
    dragSelect(pairText(1), 4, 6);
    await user.click(screen.getByRole("button", { name: "Relation" }));
    dragSelect(pairText(0), 0, 2);
    await user.click(screen.getByRole("button", { name: "E2/Arg2" }));

    expect(screen.getByText("E1：小明 hypothesis (0,2)")).toBeInTheDocument();
    expect(screen.getByText("Rel：住在 hypothesis (4,6)")).toBeInTheDocument();
    expect(screen.getByText("E2：王小 premise (0,2)")).toBeInTheDocument();
    expect(screen.getByText("目前選取：王小 premise (0,2)")).toBeInTheDocument();
  });

  it("單獨使用關係識別時不拿另一段的同名實體", async () => {
    renderPair({
      value: triples({
        ...pairTriple,
        e1: { segment: 0, start: 1, end: 3, text: "小明" },
        e2: { segment: 0, start: 3, end: 5, text: "睡著" },
      }),
    });

    dragSelect(pairText(1), 0, 2);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "該選取不是資料中的既有實體，請選取已高亮的實體",
    );
    expect(screen.getByText("E1：—")).toBeInTheDocument();
  });

  it("沒有資料集時兩塊用關係識別自己的範例句", () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["relation_identification"])}
        record={null}
        inputFieldCount={2}
        locale="zh-TW"
      />,
    );

    for (const index of [0, 1])
      expect(pairText(index).textContent).toBe("這是一段範例文本，請依目前設定完成標記。");
  });

  it("names the text of a pre-annotation past its end", () => {
    renderPair({
      rejected: [{ column: "relations", segment: 0, start: 6, end: 8, reason: "outOfRange" }],
    });

    expect(screen.getByTestId("sequence-span-prefill-error")).toHaveTextContent(
      "「premise」的預標記 offset (6, 8) 超出文本範圍，已略過該筆。",
    );
  });
});

describe("RelationPreview: where each element is", () => {
  it("單一項目的三元組列與三格顯示位置, without a name", async () => {
    const user = userEvent.setup();
    render(relation([]));
    for (const [start, end, step] of [
      [0, 2, "E1/Arg1"],
      [2, 4, "Relation"],
      [4, 6, "E2/Arg2"],
    ] as const) {
      dragSelect(sourceText(TEXT), start, end);
      await user.click(screen.getByRole("button", { name: step }));
    }

    for (const slot of [
      "E1：吸菸 (0,2)",
      "Rel：導致 (2,4)",
      "E2：肺癌 (4,6)",
      "目前選取：肺癌 (4,6)",
    ])
      expect(screen.getByText(slot)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "新增" }));
    expect(tripleEnds(1)).toEqual(["吸菸 (0,2)", "導致 (2,4)", "肺癌 (4,6)"]);
  });

  it("還沒選取時三格沒有位置", () => {
    render(relation([]));

    for (const slot of ["E1：—", "Rel：—", "E2：—", "目前選取：（無）"])
      expect(screen.getByText(slot)).toBeInTheDocument();
  });

  it("關係沒有位置時只顯示文字: no empty brackets", () => {
    render(relation([]));

    expect(tripleEnds()).toEqual(["吸菸 (0,2)", "導致", "肺癌 (4,6)"]);
  });

  it("關係帶位置時顯示位置", () => {
    const position = { segment: null, start: 2, end: 4 };
    render(relation([], triples({ ...TRIPLE, rel: { text: "導致", position } })));

    expect(tripleEnds()).toEqual(["吸菸 (0,2)", "導致 (2,4)", "肺癌 (4,6)"]);
  });

  it("wraps a long text, keeps a position whole and cuts a name at 96px", () => {
    const long = "n".repeat(100);
    const position = { segment: 1, start: 4, end: 6 };
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["relation_identification"])}
        record={PAIR_RECORD}
        inputFieldCount={2}
        locale="zh-TW"
        itemNames={[long, long]}
        prefill={previewPrefillOf({
          relation_identification: {
            value: triples({
              ...TRIPLE,
              e1: { ...TRIPLE.e1, segment: 0 },
              rel: { text: "住在", position },
              e2: { ...TRIPLE.e2, segment: 1 },
            }),
          },
        })}
      />,
    );
    const row = screen.getByTestId("relation-triple-row");

    expect(row).toHaveClass("flex-wrap");
    const ends = within(row).getAllByTestId("relation-triple-end");
    for (const end of ends) expect(end).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
    // The relation in the middle is a badge, bolder than the two texts.
    expect(ends.map((end) => plainClasses(end, /^font-/))).toEqual([
      ["font-semibold"],
      ["font-bold"],
      ["font-semibold"],
    ]);
    for (const name of within(row).getAllByText(long))
      expect(name).toHaveClass("truncate", "max-w-24", "font-normal");
    expect(within(row).getByText("(0,2)")).toHaveClass("whitespace-nowrap");
  });

  it("titles the relation part in dark bold text, its help 6px below, the parts of the preview 12px apart", () => {
    render(relation([]));

    const title = screen.getByRole("heading", { level: 5, name: "關係類型" });
    expectPreviewTitle(title);
    expect(gapAround(title)).toEqual(["gap-1.5"]);
    expect(title.nextElementSibling?.tagName).toBe("P");
    expectPreviewTitle(screen.getByRole("heading", { level: 5, name: /已建立的三元組/ }));
    expect(gapAround(document.querySelector("[data-slot='separator']"))).toEqual(["gap-3"]);
  });

  it("draws the three slots as pills: the filled one tinted, the empty ones clear, the next one's border primary", async () => {
    render(
      relation([], triples(SERVICE_TRIPLE), previewRecord({ text: SERVICE }, { text: "input" })),
    );
    const slots = () => [/^E1：/, /^Rel：/, /^E2：/].map((name) => screen.getByText(name));
    const look = (slot: HTMLElement) => ({
      border: plainClasses(slot, /^border-(?!\[)/),
      background: plainClasses(slot, /^bg-/),
      text: plainClasses(slot, /^text-/),
    });
    const EMPTY = { background: [], text: ["text-muted-foreground"] };

    expect(slots().map(look)).toEqual([
      { ...EMPTY, border: ["border-ring"] },
      { ...EMPTY, border: ["border-border"] },
      { ...EMPTY, border: ["border-border"] },
    ]);

    dragSelect(sourceText(SERVICE), 5, 7);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(slots().map(look)).toEqual([
      { background: ["bg-accent"], text: ["text-accent-foreground"], border: ["border-border"] },
      { ...EMPTY, border: ["border-ring"] },
      { ...EMPTY, border: ["border-border"] },
    ]);
    for (const slot of slots()) {
      expect(slot).toHaveClass(
        "rounded-full",
        "border-[1.5px]",
        "px-2",
        "py-0.5",
        "font-semibold",
        "leading-(--leading-body-zh)",
      );
    }
    const row = slots()[0]?.parentElement;
    expect(row).toHaveClass("flex-wrap", "gap-1.5", "text-(length:--text-label)");
  });

  it("gives the five step buttons one look, 退回 included, and disables them as before", async () => {
    render(
      relation([], triples(SERVICE_TRIPLE), previewRecord({ text: SERVICE }, { text: "input" })),
    );
    const steps = () =>
      ["E1/Arg1", "Relation", "E2/Arg2", "退回", "新增"].map((name) =>
        screen.getByRole<HTMLButtonElement>("button", { name }),
      );
    const enabled = () =>
      steps()
        .filter((step) => !step.disabled)
        .map((step) => step.textContent);

    expect(enabled()).toEqual(["E1/Arg1"]);
    dragSelect(sourceText(SERVICE), 5, 7);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));
    expect(enabled()).toEqual(["Relation", "退回"]);

    for (const step of steps()) {
      expect(step).toHaveAttribute("data-variant", "primary-solid");
      expect(step).toHaveAttribute("data-size", "step");
    }
    expect(steps()[0]?.parentElement).toHaveClass("flex-wrap", "gap-(--space-sm)");
  });

  it("draws the relation as a bordered pill and the type as a small green badge, rows 6px apart", () => {
    render(relation(["causes"], triples({ ...TRIPLE, relationType: "causes" })));
    const row = screen.getByTestId("relation-triple-row");
    const [, badge] = within(row).getAllByTestId("relation-triple-end");
    if (badge === undefined) throw new Error("no relation");

    expect(badge).toHaveClass("bg-accent", "text-accent-foreground", "leading-(--leading-body-zh)");
    expect(plainClasses(badge, /^(?:border|rounded|p[xy]?)(?:-|$)/)).toEqual([
      "border",
      "border-ring/30",
      "px-1.75",
      "py-px",
      "rounded-full",
    ]);
    const type = within(row).getByText("類型：causes");
    expect(type).toHaveClass("bg-success-bg", "text-success", "font-bold", "ml-(--space-xs)");
    expect(plainClasses(type, /^(?:border|rounded|p[xy]?)(?:-|$)/)).toEqual([
      "border",
      "border-success-border",
      "px-1.75",
      "py-px",
      "rounded-(--radius-sm)",
    ]);
    expect(gapAround(row)).toEqual(["gap-1.5"]);
  });

  it("writes the help in label text and the empty list's line in meta text, 8px inside", () => {
    render(relation([], null));

    const help = screen.getByText(/^在上方文字中反白選取後/);
    expect(help).toHaveClass("leading-(--leading-body-zh)");
    expect(plainClasses(help, /^text-/)).toEqual([
      "text-(length:--text-label)",
      "text-muted-foreground",
    ]);
    const none = screen.getByText("（尚無三元組，請從上方新增）");
    expect(plainClasses(none, /^p[xy]?-/)).toEqual(["p-(--space-sm)"]);
    expect(plainClasses(none, /^text-/)).toEqual([
      "text-(length:--text-meta)",
      "text-muted-foreground",
    ]);
  });
});
