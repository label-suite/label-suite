/**
 * The unified preview of entity recognition and relation identification
 * (spec task-label-config 「整合預覽」「整合預覽的無法判定」「預覽依固定先後排列」;
 * ui-design §整合預覽; design D8).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";
import { plainClasses } from "@/test/plain-classes";

import { chosenOf, previewPrefillOf, previewRecord } from "../label-config.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";
import {
  dragAcross,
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
const KEYS = ["entity_recognition", "relation_identification"];
const ENTITY_TICK = "實體辨識：無法判定 (Bypass)";
const RELATION_TICK = "關係識別：無法判定 (Bypass)";

function renderUnified(keys: string[] = KEYS) {
  return render(
    <LabelPreviewPanel
      chosen={chosenOf(keys)}
      record={RECORD}
      inputFieldCount={1}
      locale="zh-TW"
    />,
  );
}

function previewKinds(): (string | null)[] {
  return Array.from(document.querySelectorAll("[data-preview]"), (node) =>
    node.getAttribute("data-preview"),
  );
}

function source(): HTMLElement {
  return screen.getByText((_, node) => node?.tagName === "P" && node.textContent === TEXT);
}

/**
 * Marks 吸菸 and 肺癌 as `target` and builds 吸菸 → 導致 → 肺癌 from the same
 * drags. `target` stays active after a mark (S90), so it is pressed again to
 * turn it off before the relation trigger is dragged.
 */
async function buildOneTriple() {
  const user = userEvent.setup();
  const press = (name: string) => user.click(screen.getByRole("button", { name }));
  dragSelect(source(), 0, 2);
  await press("target");
  await press("E1/Arg1");
  await press("target");
  dragSelect(source(), 2, 4);
  await press("Relation");
  dragSelect(source(), 4, 6);
  await press("target");
  await press("E2/Arg2");
  await press("新增");
}

/** The classes that draw a box: fill, border, radius and padding. */
const BOX = /^(?:bg|border|rounded|p[xy]?)(?:-|$)/;

function areaOf(tick: HTMLElement): HTMLElement | null {
  return document.getElementById(tick.getAttribute("aria-controls") ?? "");
}

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

describe("EntityRelationPreview", () => {
  it("[03-02-S96] merges both into one block: entities first, the relation built from the same drag", async () => {
    renderUnified();
    const block = screen.getByRole("region", { name: "整合預覽" });

    await buildOneTriple();

    expect(previewKinds()).toEqual(["entity_relation"]);
    expect(
      within(block)
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual(["整合預覽", "實體類型", "已標記實體", "關係類型", "已建立的三元組"]);
    expect(within(block).getAllByTestId("sequence-span").length).toBeGreaterThan(0);
    const row = within(block).getByTestId("relation-triple-row");
    expect(row).toHaveTextContent("吸菸 (0,2)導致 (2,4)肺癌 (4,6)");
    expect(row).toHaveAttribute("data-e1", "0,2");
    expect(row).toHaveAttribute("data-e2", "4,6");
  });

  it("refuses an unmarked selection as E1, keeping the slot empty", async () => {
    renderUnified();

    dragSelect(source(), 2, 4);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "該選取不是已標記的實體，請先在上方標記實體",
    );
    expect(screen.getByText("E1：—")).toBeInTheDocument();
  });

  it("takes any selection as the relation trigger, marked or not", async () => {
    const user = userEvent.setup();
    renderUnified();
    dragSelect(source(), 0, 2);
    await user.click(screen.getByRole("button", { name: "target" }));
    await user.click(screen.getByRole("button", { name: "E1/Arg1" }));
    await user.click(screen.getByRole("button", { name: "target" }));

    dragSelect(source(), 2, 4);
    await user.click(screen.getByRole("button", { name: "Relation" }));

    expect(screen.getByText("Rel：導致 (2,4)")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("words the unmarked refusal in English", async () => {
    await i18n.changeLanguage("en");
    renderUnified();

    dragSelect(source(), 2, 4);
    await userEvent.setup().click(screen.getByRole("button", { name: "E1/Arg1" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That selection isn't a marked entity. Mark the entity above first.",
    );
  });

  it("整合模式從沒有預標記也能開始標: starts with no entity and no triple", () => {
    renderUnified();

    expect(screen.queryByTestId("sequence-span")).toBeNull();
    expect(screen.getByText("（尚無三元組，請從上方新增）")).toBeInTheDocument();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("[03-02-S172] titles the block 整合預覽, with no 實體辨識 or 關係識別 card title", () => {
    renderUnified();

    expect(
      screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent),
    ).toEqual(["整合預覽"]);
    expect(screen.queryByRole("region", { name: "實體辨識" })).toBeNull();
    expect(screen.queryByRole("region", { name: "關係識別" })).toBeNull();
  });

  it("整合預覽有白底內框: a card with a border, 8px round, 16px inside, around the title to the ticks", () => {
    renderUnified();
    const frame = screen.getByRole("region", { name: "整合預覽" });

    expect(plainClasses(frame, BOX)).toEqual([
      "bg-card",
      "border",
      "border-border",
      "p-(--space-md)",
      "rounded-(--radius-md)",
    ]);
    expect(frame).toContainElement(screen.getByRole("heading", { name: "整合預覽" }));
    for (const tick of screen.getAllByTestId("bypass-toggle")) expect(frame).toContainElement(tick);
  });

  it("keeps the frame whole when 「無法判定」 fades what is in it", async () => {
    renderUnified();
    const tick = screen.getByRole("button", { name: ENTITY_TICK });

    await userEvent.setup().click(tick);

    const frame = screen.getByRole("region", { name: "整合預覽" });
    expect(areaOf(tick)).toHaveClass("opacity-50");
    expect(frame).not.toBe(areaOf(tick));
    expect(plainClasses(frame, /^opacity-/)).toEqual([]);
  });

  it.each([["sequence_tagging"], ["entity_recognition"], ["relation_identification"]])(
    "其他預覽沒有白底內框: %s alone draws no frame",
    (key) => {
      renderUnified([key]);

      expect(previewKinds()).toHaveLength(1);
      const root = document.querySelector("[data-preview]");
      if (root === null) throw new Error("expected a preview");
      expect(plainClasses(root, BOX)).toEqual([]);
    },
  );

  it("leaves the other types' previews outside the frame", () => {
    renderUnified([...KEYS, "free_text"]);

    const frame = screen.getByRole("region", { name: "整合預覽" });
    expect(frame.querySelector("[data-preview]")).toBeNull();
    expect(frame.parentElement?.closest("[data-preview]")).toBeNull();
    expect(previewKinds()).toEqual(["entity_relation", "free_text"]);
  });

  it("[03-02-S127] ends with two ticks named by their types", () => {
    renderUnified();

    const ticks = screen.getAllByTestId("bypass-toggle").map((tick) => tick.textContent);
    expect(ticks).toEqual([ENTITY_TICK, RELATION_TICK]);
  });

  it("[03-02-S128] ticking entity recognition clears and disables the whole block, both ticks still usable", async () => {
    const user = userEvent.setup();
    renderUnified();
    await buildOneTriple();

    const tick = screen.getByRole("button", { name: ENTITY_TICK });
    await user.click(tick);

    const area = areaOf(tick);
    expect(area).toHaveAttribute("inert");
    expect(area).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByTestId("sequence-span")).toBeNull();
    expect(screen.queryByTestId("relation-triple-row")).toBeNull();
    expect(screen.getByRole("button", { name: "target", hidden: true }).closest("[inert]")).toBe(
      area,
    );
    expect(
      screen.getByRole("button", { name: "E1/Arg1", hidden: true }).closest("[inert]"),
    ).not.toBeNull();
    expect(tick.closest("[inert]")).toBeNull();
    expect(screen.getByRole("button", { name: RELATION_TICK }).closest("[inert]")).toBeNull();
  });

  it("[03-02-S129] ticking relation identification clears only the relation part; the entities stay", async () => {
    const user = userEvent.setup();
    renderUnified();
    await buildOneTriple();
    const marks = screen.getAllByTestId("sequence-span").length;

    const tick = screen.getByRole("button", { name: RELATION_TICK });
    await user.click(tick);

    const area = areaOf(tick);
    expect(area).toHaveAttribute("inert");
    expect(screen.queryByTestId("relation-triple-row")).toBeNull();
    expect(screen.getByRole("button", { name: "E1/Arg1", hidden: true }).closest("[inert]")).toBe(
      area,
    );
    expect(screen.getAllByTestId("sequence-span")).toHaveLength(marks);
    expect(screen.getByRole("button", { name: "target" }).closest("[inert]")).toBeNull();
  });

  it("unticking starts the block over with the prefilled triples", async () => {
    const user = userEvent.setup();
    render(
      <LabelPreviewPanel
        chosen={chosenOf(KEYS)}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
        prefill={previewPrefillOf({
          relation_identification: {
            value: {
              shape: "triples",
              value: [
                {
                  e1: { segment: null, start: 0, end: 2, text: "吸菸" },
                  rel: { text: "導致", position: null },
                  e2: { segment: null, start: 4, end: 6, text: "肺癌" },
                  relationType: null,
                },
              ],
            },
          },
        })}
      />,
    );
    const tick = screen.getByRole("button", { name: RELATION_TICK });

    await user.click(tick);
    expect(screen.queryByTestId("relation-triple-row")).toBeNull();
    await user.click(tick);

    expect(screen.getByTestId("relation-triple-row")).toHaveTextContent("吸菸 (0,2)導致肺癌 (4,6)");
  });

  it("shows only the ticks whose switch is on", () => {
    const values = chosenOf(KEYS).map((type) => [type.key, type.settings] as const);
    const settings = Object.fromEntries(values);
    render(
      <LabelPreviewPanel
        chosen={chosenOf(KEYS, {
          ...settings,
          relation_identification: { ...settings.relation_identification, allow_bypass: false },
        })}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
      />,
    );

    expect(screen.getAllByTestId("bypass-toggle").map((tick) => tick.textContent)).toEqual([
      ENTITY_TICK,
    ]);
  });

  it("整合預覽佔實體辨識的位置: the unified block, then free text without its input card", () => {
    renderUnified(["free_text", "relation_identification", "entity_recognition"]);

    expect(previewKinds()).toEqual(["entity_relation", "free_text"]);
    expect(screen.queryByTestId("free-text-input-content")).toBeNull();
    expect(screen.getByText("請閱讀以下內容")).toBeInTheDocument();
  });
});

describe("EntityRelationPreview: an item pair", () => {
  function renderPair(prefill?: ReturnType<typeof previewPrefillOf>) {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(KEYS)}
        record={PAIR_RECORD}
        inputFieldCount={2}
        locale="zh-TW"
        prefill={prefill}
      />,
    );
    const user = userEvent.setup();
    return { press: (name: string) => user.click(screen.getByRole("button", { name })) };
  }

  it("項目對的整合預覽共用一組兩塊文字: both in the frame, one set of chips and one selection", () => {
    renderPair();
    const frame = screen.getByRole("region", { name: "整合預覽" });

    expect(itemTitles()).toEqual(["premise", "hypothesis"]);
    for (const block of screen.getAllByTestId("preview-segment"))
      expect(frame).toContainElement(block);
    expect(within(frame).getAllByRole("heading", { name: "實體類型" })).toHaveLength(1);
    expect(within(frame).getAllByRole("button", { name: "target" })).toHaveLength(1);
    expect(within(frame).getAllByText(/^目前選取：/)).toHaveLength(1);
  });

  it("跨塊拖曳不影響之前的反白: the highlight, the selection and E1 all stay", async () => {
    const { press } = renderPair();
    dragSelect(pairText(0), 0, 3);
    await press("target");
    await press("E1/Arg1");
    await press("target");
    dragSelect(pairText(0), 3, 5);
    const slots = () => [screen.getByText(/^E1：/), screen.getByText(/^目前選取：/)];
    const before = slots().map((node) => node.textContent);
    expect(before).toEqual([
      expect.stringMatching(/^E1：王小明/),
      expect.stringMatching(/^目前選取：睡著/),
    ]);

    dragAcross(pairText(0), 1, pairText(1), 4);

    expect(slots().map((node) => node.textContent)).toEqual(before);
    expect(screen.getByTestId("sequence-span-pending")).toHaveTextContent("睡著");
    expect(within(pairText(1)).queryByTestId("sequence-span")).toBeNull();
  });

  it("[03-02-S216] joins an entity of each text, every element with its own text and place", async () => {
    const { press } = renderPair();
    dragSelect(pairText(0), 0, 3);
    await press("target");
    await press("E1/Arg1");
    await press("target");
    dragSelect(pairText(1), 4, 6);
    await press("Relation");
    dragSelect(pairText(1), 6, 8);
    await press("target");
    await press("E2/Arg2");

    expect(screen.getByText("目前選取：台北 hypothesis (6,8)")).toBeInTheDocument();
    expect(screen.getByText("E2：台北 hypothesis (6,8)")).toBeInTheDocument();
    await press("新增");
    expect(tripleEnds()).toEqual([
      "王小明 premise (0,3)",
      "住在 hypothesis (4,6)",
      "台北 hypothesis (6,8)",
    ]);
  });

  it("整合預覽不拿另一段的同名實體", async () => {
    const { press } = renderPair();
    dragSelect(pairText(0), 1, 3);
    await press("target");
    await press("target");

    dragSelect(pairText(1), 0, 2);
    await press("E1/Arg1");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "該選取不是已標記的實體，請先在上方標記實體",
    );
    expect(screen.getByText("E1：—")).toBeInTheDocument();
  });

  it("names the texts of both columns' pre-annotations past their ends", () => {
    const rejected = (column: string, segment: number) => [
      { column, segment, start: 6, end: 20, reason: "outOfRange" as const },
    ];
    renderPair(
      previewPrefillOf({
        entity_recognition: { rejected: rejected("spans", 0) },
        relation_identification: { rejected: rejected("relations", 1) },
      }),
    );

    expect(
      screen.getAllByTestId("sequence-span-prefill-error").map((line) => line.textContent),
    ).toEqual([
      "「premise」的預標記 offset (6, 20) 超出文本範圍，已略過該筆。",
      "「hypothesis」的預標記 offset (6, 20) 超出文本範圍，已略過該筆。",
    ]);
  });
});

describe("EntityRelationPreview: the same entity twice", () => {
  const entityRows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);

  it("完全相同的實體再圈一次不新增: in either order of type and drag", async () => {
    const user = userEvent.setup();
    renderUnified();
    const aspect = screen.getByRole("button", { name: "aspect" });

    await user.click(aspect);
    dragSelect(source(), 0, 2);
    dragSelect(source(), 0, 2);
    expect(entityRows()).toEqual(["aspect吸菸(0, 2)刪除"]);
    expect(aspect).toHaveAttribute("aria-pressed", "true");
    await user.click(aspect);
    dragSelect(source(), 0, 2);
    await user.click(aspect);

    expect(entityRows()).toEqual(["aspect吸菸(0, 2)刪除"]);
    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("adds the same offsets once in each text of an item pair", async () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(KEYS)}
        record={PAIR_RECORD}
        inputFieldCount={2}
        locale="zh-TW"
      />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "aspect" }));

    for (const index of [0, 1, 0, 1]) dragSelect(pairText(index), 0, 2);

    expect(entityRows()).toEqual(["aspect王小premise(0, 2)刪除", "aspect小明hypothesis(0, 2)刪除"]);
  });

  it("puts its title 10px above the text and draws every title alike, 12px between the parts", async () => {
    renderUnified();
    await buildOneTriple();

    const title = screen.getByRole("heading", { level: 4, name: "整合預覽" });
    expectPreviewTitle(title);
    expect(gapAround(title)).toEqual(["gap-2.5"]);
    for (const name of ["實體類型", "已標記實體"]) {
      const small = screen.getByRole("heading", { level: 5, name });
      expectPreviewTitle(small);
      expect(gapAround(small)).toEqual(["gap-1.5"]);
      expect(gapAround(small.parentElement)).toEqual(["gap-3"]);
    }
    for (const name of ["關係類型", /已建立的三元組/]) {
      expectPreviewTitle(screen.getByRole("heading", { level: 5, name }));
    }
  });

  it("keeps its 「無法判定」 row at the distances of every other preview: 12px, then 10px", () => {
    renderUnified();

    const [tick] = screen.getAllByTestId("bypass-toggle");
    const row = tick?.parentElement ?? null;
    expect(gapAround(row)).toEqual(["gap-3"]);
    expect(row).toHaveClass("border-t", "border-dashed", "pt-2.5", "gap-(--space-sm)");
  });
});
