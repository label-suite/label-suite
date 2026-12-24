/**
 * The annotation card (spec 04-02 §中欄主體, §作答區塊由任務設定驅動,
 * §「無法判定」; annotation-answering ui-design §標記卡): one block for each
 * output type in the settings' order, with nothing between them but room.
 */
import { act, cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { checkSentAnswer } from "../submission/check-sent-answer";
import { sentAnswer } from "../submission/sent-answer";
import { answerItem, type OutputType } from "./answer-blocks";
import { SENTENCE, renderCard } from "./answer-harness.test-helper";
import {
  EIGHT,
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORE,
  SEQUENCE,
  SINGLE,
  dialogue,
  evidence,
  input,
} from "./answering-fixtures.test-helper";
import type { OutputAnswer } from "./use-item-answer";

const card = () => screen.getByTestId("ws-annotation-card");
const blockNames = () =>
  within(card())
    .getAllByRole("region")
    .filter((region) => region.parentElement?.closest("section") === null)
    .map(
      (region) =>
        region.getAttribute("aria-label") ?? within(region).getAllByRole("heading")[0]?.textContent,
    );
const block = (name: string) => within(card()).getByRole("region", { name });
const press = (name: string, inside: HTMLElement = card()) =>
  userEvent.click(within(inside).getByRole("button", { name }));
const reasonLabel = "無法判定的理由";
const reason = (inside: HTMLElement = card()) =>
  within(inside).getByRole("textbox", { name: reasonLabel });
/** What is wrong with the answer when it is submitted. */
const checked = (outputs: readonly OutputType[], answer: (key: string) => OutputAnswer) => {
  const item = answerItem([input("text", SENTENCE)], []);
  const sent = sentAnswer(
    outputs.map(({ key }) => answer(key)),
    outputs,
    item,
  );
  return checkSentAnswer(sent, outputs, item, "submission");
};
const headings = () =>
  within(card())
    .queryAllByRole("heading")
    .map((heading) => `${heading.tagName} ${heading.textContent}`);

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("區塊", () => {
  it("[04-02-S71] 區塊依設定順序排: the settings' order, the two in one where the first stands", () => {
    renderCard([SINGLE, RELATION, ENTITY, SEQUENCE]);

    expect(blockNames()).toEqual(["單一標籤", "整合預覽", "序列標註"]);
    expect(card().querySelector("hr, [role=separator], [data-slot=separator]")).toBeNull();
    expect(card().innerHTML).not.toMatch(/\bborder-t\b/);
    const unified = block("整合預覽");
    expect(unified.className).not.toMatch(/\b(border|bg-card|p-)/);
  });

  it("[04-02-S72] 區塊互不干擾: working in the second leaves the first and the third alone", async () => {
    const { answer } = renderCard([SINGLE, ENTITY, SCORE]);
    await press("positive");
    dragSelect(within(block("實體辨識")).getByTestId("sequence-source-text"), 0, 3);
    await press("ORG", block("實體辨識"));
    await press("刪除", block("實體辨識"));

    expect(within(block("單一標籤")).getByRole("button", { name: "positive" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(answer(SINGLE.key).value).toEqual({ kind: "choice", label: "positive" });
    expect(answer(ENTITY.key).value).toEqual({ kind: "spans", spans: [] });
    expect(answer(SCORE.key).value).toEqual({ kind: "scores", values: [null] });
  });

  it("[04-02-S145] 沒有預填就全部空白: nothing is chosen, written or scored in the eight", () => {
    const { answer } = renderCard([...EIGHT]);

    for (const pressed of within(card()).queryAllByRole("button", { pressed: true }))
      expect(pressed).not.toBeInTheDocument();
    expect(within(card()).getByRole("textbox", { name: "請輸入回答" })).toHaveValue("");
    expect(screen.queryAllByTestId("sequence-span")).toHaveLength(0);
    expect(screen.queryAllByTestId("relation-triple-row")).toHaveLength(0);
    expect(screen.queryAllByTestId("taxonomy-selected-path")).toHaveLength(0);
    expect(within(card()).getAllByText("尚未評分")).toHaveLength(3);
    for (const { key } of EIGHT) expect(answer(key).bypassed).toBe(false);
  });

  it("多一種輸出類型不必改程式: a made-up one with a known interaction is answered like any other", async () => {
    const made: OutputType = { ...SINGLE, key: "made_up_type", name: "虛構的類型" };
    const { answer } = renderCard([SCORE, made], {
      prefills: [{ outputType: "made_up_type", value: { shape: "label", value: "negative" } }],
    });

    expect(blockNames()).toEqual(["單維度", "虛構的類型"]);
    expect(answer("made_up_type").value).toEqual({ kind: "choice", label: "negative" });
    await press("positive", block("虛構的類型"));
    expect(answer("made_up_type").value).toEqual({ kind: "choice", label: "positive" });
  });

  it("標題的層級: a block's name is an h2, what is inside it an h3, and two have no name to see", () => {
    renderCard([SINGLE, ENTITY, SEQUENCE, FREE_TEXT]);

    expect(headings()).toEqual([
      "H2 單一標籤",
      "H2 實體辨識",
      "H3 實體類型",
      "H3 原始文本",
      "H3 標籤類型",
      "H3 請閱讀以下內容",
      "H3 請輸入回答",
    ]);
    expect(blockNames()).toEqual(["單一標籤", "實體辨識", "序列標註", "自由文字"]);
  });
});

describe("整合預覽", () => {
  it("[04-02-S37] 四個區塊標題是中文, and English ones in English", async () => {
    renderCard([ENTITY, RELATION], {
      prefills: [
        {
          outputType: ENTITY.key,
          value: {
            shape: "spans",
            value: [{ segment: null, start: 0, end: 3, label: "ORG", text: null, utterance: null }],
          },
        },
      ],
    });

    expect(headings()).toEqual([
      "H2 整合預覽",
      "H3 實體類型",
      "H3 已標記實體",
      "H3 關係類型",
      "H3 已建立的三元組",
    ]);

    cleanup();
    await changeInterfaceLanguage("en");
    // The platform gives the output types' names in the interface language.
    renderCard([
      { ...ENTITY, name: "Entity Recognition" },
      { ...RELATION, name: "Relation Identification" },
    ]);
    expect(headings()[1]).toBe("H3 Entity Type");
    for (const heading of headings()) expect(heading).not.toMatch(/[㐀-鿿]/);
  });

  it("keeps the entities and the triples as two answers", async () => {
    const { answer } = renderCard([ENTITY, RELATION]);
    const text = within(card()).getByTestId("sequence-source-text");
    dragSelect(text, 0, 3);
    await press("ORG");

    expect(answer(ENTITY.key).value).toMatchObject({ spans: [{ start: 0, end: 3, label: "ORG" }] });
    expect(answer(RELATION.key).value).toEqual({ kind: "triples", triples: [] });
  });
});

describe("自由文本", () => {
  it("[04-02-S77] 自由文本的背景參考在它自己的預覽裡: background, question, answer box", () => {
    renderCard([FREE_TEXT], {
      fields: [input("text", SENTENCE), evidence("source", "CANARY-背景")],
    });

    const own = block("自由文字");
    expect(own.textContent).toMatch(/背景參考 \(Evidence\).*CANARY-背景.*台積電董事長/s);
    expect(headings()[0]).toBe("H3 背景參考 (Evidence)");
    const question = within(own).getAllByText(SENTENCE)[0];
    const box = within(own).getByRole("textbox", { name: "請輸入回答" });
    expect(question?.compareDocumentPosition(box)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("takes no more than the limit, says so, and writes large numbers with a comma", async () => {
    const limited = { ...FREE_TEXT, settings: { ...FREE_TEXT.settings, max_length: 1000 } };
    const { answer } = renderCard([limited], {
      prefills: [{ outputType: limited.key, value: { shape: "label", value: "字".repeat(999) } }],
    });
    const box = within(card()).getByRole("textbox", { name: "請輸入回答" });

    expect(card()).toHaveTextContent("999 / 1,000");
    await userEvent.type(box, "😀呀");
    expect(card()).toHaveTextContent("1,000 / 1,000");
    expect(answer(limited.key).value).toEqual({ kind: "text", text: `${"字".repeat(999)}😀` });
    expect(screen.getByText("已達字數上限 1,000 字")).toBeVisible();
  });

  it("writes only the count when there is no limit", () => {
    const open = { ...FREE_TEXT, settings: { ...FREE_TEXT.settings, max_length: undefined } };
    renderCard([open], {
      prefills: [{ outputType: FREE_TEXT.key, value: { shape: "label", value: "很好😀" } }],
    });

    expect(within(card()).getByText("3")).toBeVisible();
    expect(card()).not.toHaveTextContent("3 /");
  });

  it("does not repeat the question when entities are marked in it", () => {
    renderCard([ENTITY, FREE_TEXT], { fields: [input("text", SENTENCE)] });

    expect(within(card()).getAllByText(SENTENCE)).toHaveLength(1);
  });

  it("shows a pair under its names, and all of a long text", () => {
    const long = `${"題".repeat(1999)}終`;
    renderCard([FREE_TEXT], {
      fields: [input("a", long), input("b", "CANARY-b")],
      itemNames: ["前提", ""],
    });

    expect(within(card()).getByRole("group", { name: "前提" }).textContent).toContain(long);
    expect(within(card()).getByRole("group", { name: "b" })).toHaveTextContent("CANARY-b");
  });
});

describe("題目與背景參考全文呈現", () => {
  it("shows the whole text in the control that marks it", () => {
    const long = `${"題".repeat(1999)}終`;
    renderCard([SEQUENCE], { fields: [input("text", long)] });

    expect(within(card()).getByTestId("sequence-source-text").textContent).toBe(long);
    expect(card()).not.toHaveTextContent(/…|展開/);
  });
});

describe("只有關係識別", () => {
  const noEntities = "這筆資料沒有可以連的實體，請勾選「無法判定 (Bypass)」。";

  it("shows the entities of the prefilled triples, once for a place, and nothing to edit them", () => {
    const part = (text: string, start: number, end: number) => ({
      text,
      position: { segment: null, start, end },
      utterance: null,
    });
    renderCard([RELATION], {
      prefills: [
        {
          outputType: RELATION.key,
          value: {
            shape: "triples",
            value: [
              {
                first: part("台積電", 0, 3),
                relation: { text: "董事長", position: null, utterance: null },
                second: part("魏哲家", 6, 9),
                relationType: null,
              },
              {
                first: part("台積電", 0, 3),
                relation: { text: "出席", position: null, utterance: null },
                second: part("論壇", 13, 15),
                relationType: "causes",
              },
            ],
          },
        },
      ],
    });

    expect(screen.getAllByTestId("sequence-span").map((mark) => mark.textContent)).toEqual([
      "台積電",
      "魏哲家",
      "論壇",
    ]);
    expect(screen.queryByText("實體類型")).toBeNull();
    expect(screen.queryByText("已標記實體")).toBeNull();
    expect(screen.queryByText(noEntities)).toBeNull();
  });

  it("keeps the entities when a triple is deleted", async () => {
    const at = (start: number, end: number) => ({
      text: "x",
      position: { segment: null, start, end },
      utterance: null,
    });
    renderCard([RELATION], {
      prefills: [
        {
          outputType: RELATION.key,
          value: {
            shape: "triples",
            value: [
              {
                first: at(0, 3),
                relation: { text: "r", position: null, utterance: null },
                second: at(6, 9),
                relationType: null,
              },
            ],
          },
        },
      ],
    });
    await press("刪除");

    expect(screen.queryAllByTestId("relation-triple-row")).toHaveLength(0);
    const places = screen
      .getAllByTestId("sequence-span")
      .map((mark) => mark.getAttribute("data-start"));
    expect(new Set(places)).toEqual(new Set(["0", "6"]));
  });

  it("says above the text that there is nothing to connect, and keeps the builder", async () => {
    renderCard([RELATION]);

    const note = screen.getByText(noEntities);
    expect(note.closest("[role=note]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "E1/Arg1" })).toBeInTheDocument();
    await changeInterfaceLanguage("en");
    expect(
      await screen.findByText(
        'This item has no entities to connect. Select "Unable to determine (Bypass)".',
      ),
    ).toBeVisible();
  });
});

describe("無法判定", () => {
  const tick = "無法判定 (Bypass)";

  it("哪些任務有這個選項: by what the platform allows, not by the settings", () => {
    renderCard([
      { ...SINGLE, allowsBypass: false, settings: { ...SINGLE.settings, allow_bypass: true } },
      { ...SEQUENCE, allowsBypass: true, settings: { ...SEQUENCE.settings, allow_bypass: false } },
    ]);

    expect(within(block("單一標籤")).queryByRole("button", { name: tick })).toBeNull();
    expect(within(block("序列標註")).getByRole("button", { name: tick })).toBeVisible();
  });

  it("勾了只清空那一塊: and taking it back starts that one over from the prefill", async () => {
    const { answer } = renderCard([SINGLE, MULTI], {
      prefills: [{ outputType: SINGLE.key, value: { shape: "label", value: "positive" } }],
    });
    await press("negative");
    await press(tick, block("單一標籤"));

    expect(answer(SINGLE.key)).toMatchObject({ bypassed: true, value: { label: null } });
    const area = within(block("單一標籤")).getByRole("group", { hidden: true });
    expect(area.closest("[inert]")).not.toBeNull();
    expect(within(block("單一標籤")).getByRole("button", { name: tick })).toHaveFocus();
    expect(answer(MULTI.key).bypassed).toBe(false);

    await press(tick, block("單一標籤"));
    expect(answer(SINGLE.key)).toMatchObject({ bypassed: false, value: { label: "positive" } });
    expect(within(block("單一標籤")).getByRole("button", { name: tick })).toHaveFocus();
  });

  it("leaves the question of a free text readable", async () => {
    renderCard([FREE_TEXT]);
    await press(tick);

    expect(within(card()).getByRole("textbox", { name: "請輸入回答" })).toBeDisabled();
    expect(within(card()).getByText(SENTENCE).closest("[inert]")).toBeNull();
  });

  describe("整合時兩個勾選", () => {
    const at = (text: string, start: number, end: number) => ({
      text,
      position: { segment: null, start, end },
      utterance: null,
    });
    const both = {
      prefills: [
        {
          outputType: ENTITY.key,
          value: {
            shape: "spans" as const,
            value: [{ segment: null, start: 0, end: 3, label: "ORG", text: null, utterance: null }],
          },
        },
        {
          outputType: RELATION.key,
          value: {
            shape: "triples" as const,
            value: [
              {
                first: at("台積電", 0, 3),
                relation: { text: "r", position: null, utterance: null },
                second: at("魏哲家", 6, 9),
                relationType: null,
              },
            ],
          },
        },
      ],
    };
    const entityTick = `實體辨識：${tick}`;
    const relationTick = `關係識別：${tick}`;

    /** The two answers, short enough to compare at a glance. */
    function open() {
      const { answer } = renderCard([ENTITY, RELATION], both);
      return () => {
        const [entities, relations] = [answer(ENTITY.key), answer(RELATION.key)];
        return {
          spans: entities.value.kind === "spans" ? entities.value.spans.length : null,
          triples: relations.value.kind === "triples" ? relations.value.triples.length : null,
          ticked: [entities.bypassed, relations.bypassed],
        };
      };
    }

    it("the entities' one empties both answers, and gives each back its own prefill", async () => {
      const state = open();
      // One triple less than the prefill, so starting over can be told from staying.
      const row = screen.getByTestId("relation-triple-row");
      await userEvent.click(within(row).getByRole("button", { name: "刪除" }));
      expect(state()).toEqual({ spans: 1, triples: 0, ticked: [false, false] });
      await press(entityTick);
      await press(entityTick);
      expect(state()).toEqual({ spans: 1, triples: 1, ticked: [false, false] });

      await press(entityTick);

      expect(state()).toEqual({ spans: 0, triples: 0, ticked: [true, false] });
      expect(screen.queryAllByTestId("relation-triple-row")).toHaveLength(0);
      expect(within(card()).getByTestId("sequence-source-text").closest("[inert]")).not.toBeNull();
    });

    it("the relations' one empties only the triples", async () => {
      const state = open();
      await press(relationTick);

      expect(state()).toEqual({ spans: 1, triples: 0, ticked: [false, true] });
      expect(within(card()).getByTestId("sequence-source-text").closest("[inert]")).toBeNull();
      await press(relationTick);
      expect(state()).toEqual({ spans: 1, triples: 1, ticked: [false, false] });
    });

    it("先勾關係再勾實體: the relations' own tick and reason go with the entities' one", async () => {
      const state = open();
      await press(relationTick);
      await userEvent.type(reason(), "關係的理由");
      await press(entityTick);
      expect(state()).toEqual({ spans: 0, triples: 0, ticked: [true, false] });
      expect(reason()).toHaveValue("");
      await press(relationTick);
      expect(state()).toEqual({ spans: 0, triples: 0, ticked: [true, false] });
      await press(entityTick);

      expect(state()).toEqual({ spans: 1, triples: 1, ticked: [false, false] });
      expect(screen.queryByRole("textbox", { name: reasonLabel })).toBeNull();
    });

    it("連帶的那一行: says that the relations go with the entities, and how many triples went", async () => {
      renderCard([ENTITY, RELATION], both);
      const cleared = "關係識別一併記為無法判定，共用實體辨識的理由；已建立的 1 筆三元組已清除。";
      const linked = "關係識別一併記為無法判定，共用實體辨識的理由。";
      await press(entityTick);
      expect(screen.getByText(cleared)).toBeVisible();
      const locked = within(card()).getByRole("button", { name: relationTick });
      expect(locked).toHaveAttribute("aria-pressed", "true");
      expect(locked).toHaveAttribute("aria-disabled", "true");
      expect(within(card()).getAllByRole("textbox", { name: reasonLabel })).toHaveLength(1);
      await act(() => changeInterfaceLanguage("en"));
      expect(
        screen.getByText(
          "關係識別 is marked undecidable too and shares the reason given for 實體辨識. Triples cleared: 1.",
        ),
      ).toBeVisible();
      await act(() => changeInterfaceLanguage("zh-TW"));
      await press(entityTick);
      expect(screen.queryByText(cleared)).toBeNull();

      // Nothing is left to be cleared once the relations were bypassed alone.
      await press(relationTick);
      expect(screen.queryByText(linked)).toBeNull();
      await press(entityTick);
      expect(screen.getByText(linked)).toBeVisible();
    });

    it("存過再打開: says only that they go together, for the number is not stored", () => {
      const off = { value: null, bypassed: true, bypassReason: "沒有人名" };
      const { answer } = renderCard([ENTITY, RELATION], {
        ...both,
        stored: [ENTITY, RELATION].map(({ key }) => ({ ...off, outputType: key })),
      });

      expect(screen.getByText("關係識別一併記為無法判定，共用實體辨識的理由。")).toBeVisible();
      expect(reason()).toHaveValue("沒有人名");
      expect(answer(RELATION.key)).toMatchObject({ withheld: true, bypassed: false });
    });

    it("asks for one reason, in the block of the two", async () => {
      const { answer } = renderCard([ENTITY, RELATION], both);
      await press(relationTick);
      await userEvent.type(reason(), "沒有關係");

      expect(answer(RELATION.key).bypassReason).toBe("沒有關係");
      expect(answer(ENTITY.key).bypassReason).toBe("");
    });
  });
});

describe("無法判定的理由", () => {
  const tick = "無法判定 (Bypass)";
  const help = "理由會隨標記送出寫入歷程，審核員可見";
  const prefilled = {
    prefills: [
      { outputType: SINGLE.key, value: { shape: "label" as const, value: "positive" } },
      { outputType: SCORE.key, value: { shape: "number" as const, value: 4 } },
    ],
  };

  it("[04-02-S138] 勾無法判定只影響本區塊: and asks for the reason under its tick", async () => {
    const { answer } = renderCard([SINGLE, SCORE], prefilled);
    const own = block("單維度");
    expect(screen.queryByRole("textbox", { name: reasonLabel })).toBeNull();
    await press("negative");
    await press(tick, own);

    expect(answer(SCORE.key)).toMatchObject({ bypassed: true, value: { values: [null] } });
    expect(answer(SINGLE.key)).toMatchObject({ bypassed: false, value: { label: "negative" } });
    expect(reason(own)).toHaveAccessibleDescription(help);
    expect(within(own).getByRole("button", { name: tick })).toHaveFocus();
    await userEvent.tab();
    expect(reason(own)).toHaveFocus();
    await userEvent.keyboard("看不出來");
    expect(answer(SCORE.key).bypassReason).toBe("看不出來");
  });

  it.each([
    ["(1) 還沒存過草稿", false],
    ["(2) 存過勾著的草稿", true],
  ])("[04-02-S139] 取消後重新初始化 %s", async (_name, isStored) => {
    const none = { value: null, bypassed: false, bypassReason: "" };
    const { answer } = renderCard([SINGLE, SCORE], {
      ...prefilled,
      stored: isStored
        ? [
            { ...none, outputType: SINGLE.key },
            { ...none, outputType: SCORE.key, bypassed: true, bypassReason: "看不出來" },
          ]
        : undefined,
    });
    const own = block("單維度");
    if (!isStored) {
      await press(tick, own);
      await userEvent.type(reason(own), "看不出來");
    }
    expect(reason(own)).toHaveValue("看不出來");
    await press(tick, own);

    expect(answer(SCORE.key)).toMatchObject({
      bypassed: false,
      bypassReason: "",
      value: { values: [4] },
    });
    expect(within(own).queryByRole("textbox", { name: reasonLabel })).toBeNull();
    expect(own.querySelector("[inert]")).toBeNull();
    // The one that was stored empty is not touched by it.
    expect(answer(SINGLE.key).value).toMatchObject({ label: isStored ? null : "positive" });
  });

  it("[04-02-S140] 不允許無法判定時沒有繞過手段: no tick, and the check asks for an answer", () => {
    const strict = { ...SINGLE, allowsBypass: false };
    const { answer } = renderCard([strict]);

    expect(screen.queryByRole("button", { name: tick })).toBeNull();
    expect(checked([strict], answer)).toEqual([{ field: "outputs.0", code: "required" }]);
  });

  it.each([
    ["zh-TW", tick, reasonLabel],
    ["en", "Unable to determine (Bypass)", "Reason for marking this undecidable"],
  ] as const)("[04-02-S327] 舊設定關掉的三種照樣有無法判定 (%s)", async (language, name, label) => {
    await changeInterfaceLanguage(language);
    for (const output of [SEQUENCE, ENTITY, RELATION]) {
      const old = { ...output, settings: { ...output.settings, allow_bypass: false } };
      const { answer } = renderCard([old]);
      await userEvent.click(screen.getByRole("button", { name }));
      expect(checked([old], answer)).toEqual([
        { field: "outputs.0.bypassReason", code: "bypass_reason_required" },
      ]);
      await userEvent.type(screen.getByRole("textbox", { name: label }), "x");

      expect(checked([old], answer)).toEqual([]);
      cleanup();
    }
  });

  it("沒有帶入預填就不說略過了什麼: a stored answer says nothing of the prefill", async () => {
    const wrong = {
      prefills: [{ outputType: SINGLE.key, value: { shape: "label" as const, value: "CANARY" } }],
    };
    const mismatched = "有 1 個預標記和任務設定不符，未帶入";
    renderCard([SINGLE], wrong);
    expect(screen.getByText(mismatched)).toBeVisible();
    cleanup();

    const none = { outputType: SINGLE.key, value: null, bypassed: false, bypassReason: "" };
    renderCard([SINGLE], { ...wrong, stored: [none] });
    expect(screen.queryByText(mismatched)).toBeNull();
    await press(tick);
    expect(screen.queryByText(mismatched)).toBeNull();
    await press(tick);
    expect(screen.getByText(mismatched)).toBeVisible();
  });
});

describe("工作區自己的句子", () => {
  const overlap = "新圈選的範圍與既有標記相交：ORG「台積電」，請重新圈選";
  const prefilled = (output: OutputType) => ({
    prefills: [
      {
        outputType: output.key,
        value: {
          shape: "spans" as const,
          value: [{ segment: null, start: 0, end: 3, label: "ORG", text: null, utterance: null }],
        },
      },
    ],
  });

  it.each([
    ["序列標註", [SEQUENCE]],
    ["實體辨識", [ENTITY]],
    ["整合預覽", [ENTITY, RELATION]],
  ] as [string, OutputType[]][])(
    "refuses a crossing range in %s and names the mark",
    (_name, outputs) => {
      const [first] = outputs;
      if (first === undefined) throw new Error("no output");
      const { answer } = renderCard(outputs, prefilled(first));
      dragSelect(within(card()).getByTestId("sequence-source-text"), 1, 5);

      expect(within(card()).getByRole("alert")).toHaveTextContent(overlap);
      expect(answer(first.key).value).toMatchObject({ spans: [{ start: 0, end: 3 }] });
    },
  );

  it("takes a crossing entity where the task allows it", async () => {
    const open = { ...ENTITY, settings: { ...ENTITY.settings, allow_overlapping: true } };
    const { answer } = renderCard([open], prefilled(open));
    dragSelect(within(card()).getByTestId("sequence-source-text"), 1, 5);
    await press("PER");

    expect(answer(open.key).value).toMatchObject({ spans: [{ start: 0 }, { start: 1 }] });
    expect(within(card()).queryByRole("alert")).toBeNull();
  });

  it("says how to mark with the keyboard while the text has the focus, in both languages", async () => {
    renderCard([SEQUENCE]);
    act(() => {
      within(card()).getByTestId("sequence-source-text").focus();
    });
    expect(
      screen.getByText("用方向鍵移動，按住 Shift 選取，按 Enter 完成，按 Esc 取消。"),
    ).toBeVisible();
    await act(() => changeInterfaceLanguage("en"));
    expect(
      screen.getByText(
        "Move with the arrow keys, hold Shift to select, press Enter to finish or Esc to cancel.",
      ),
    ).toBeVisible();
  });

  it("deletes the triples of a deleted entity, says so, and tells it in one sentence", async () => {
    const at = (text: string, start: number, end: number) => ({
      text,
      position: { segment: null, start, end },
      utterance: null,
    });
    const { answer, said } = renderCard([ENTITY, RELATION], {
      prefills: [
        ...prefilled(ENTITY).prefills,
        {
          outputType: RELATION.key,
          value: {
            shape: "triples",
            value: [
              {
                first: at("台積電", 0, 3),
                relation: { text: "r", position: null, utterance: null },
                second: { text: "x", position: null, utterance: null },
                relationType: null,
              },
            ],
          },
        },
      ],
    });
    const [first] = within(card()).getAllByRole("button", { name: "刪除" });
    if (first === undefined) throw new Error("nothing to delete");
    await userEvent.click(first);

    expect(answer(ENTITY.key).value).toMatchObject({ spans: [] });
    expect(answer(RELATION.key).value).toMatchObject({ triples: [] });
    expect(screen.getByText("已一併刪除用到它的 1 筆三元組")).toBeVisible();
    expect(said()).toEqual(["已刪除 ORG「台積電」，共 0 筆；已一併刪除用到它的 1 筆三元組"]);
  });

  it("tells what was selected, added and deleted", async () => {
    const { said } = renderCard([SEQUENCE]);
    dragSelect(within(card()).getByTestId("sequence-source-text"), 0, 3);
    await press("ORG");
    await press("刪除");

    expect(said()).toEqual([
      "已選取「台積電」",
      "已新增 ORG「台積電」，共 1 筆",
      "已刪除 ORG「台積電」，共 0 筆",
    ]);
  });

  it("does not add the same triple twice, and says that it is there", async () => {
    const { answer, said } = renderCard([ENTITY, RELATION], prefilled(ENTITY));
    const text = within(card()).getByTestId("sequence-source-text");
    const fill = async () => {
      dragSelect(text, 0, 3);
      await press("E1/Arg1");
      dragSelect(text, 3, 6);
      await press("Relation");
      dragSelect(text, 0, 3);
      await press("E2/Arg2");
      await press("新增");
    };
    await fill();
    await fill();

    expect(screen.getByText("這一筆已經在清單裡")).toBeVisible();
    const { value } = answer(RELATION.key);
    expect(value.kind === "triples" ? value.triples : []).toHaveLength(1);
    expect(said()).toContain("已新增三元組，共 1 筆");
  });
});

describe("對話串的任務", () => {
  const turns = dialogue("turns", ["CANARY-嗨"]);
  const notYet = "這一項要在對話串上標記，目前還不能作答。";

  it("has only the name and the sentence for what is marked in it, and the rest as always", async () => {
    const { answer } = renderCard([SINGLE, ENTITY], { fields: [turns] });
    await press("positive");

    expect(answer(SINGLE.key).value).toEqual({ kind: "choice", label: "positive" });
    expect(block("實體辨識").textContent).toBe(`實體辨識${notYet}`);
    expect(within(block("實體辨識")).queryByRole("button")).toBeNull();
  });

  it("has no card when everything is marked in it", () => {
    renderCard([ENTITY, RELATION, SEQUENCE], { fields: [turns] });

    expect(screen.queryByTestId("ws-annotation-card")).toBeNull();
  });
});

describe("配對缺一邊", () => {
  const missing = "這筆資料缺少「hypothesis」的內容，無法送出，請回報專案負責人";
  const pair = {
    fields: [input("premise", "CANARY-premise"), input("hypothesis", "")],
    itemNames: ["前提", "假設"],
  };

  it("stands in the place of the texts wherever they would be, read out once", () => {
    renderCard([SEQUENCE, SINGLE, ENTITY, FREE_TEXT], pair);

    expect(screen.getAllByText(missing)).toHaveLength(2);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(within(block("序列標註")).getByRole("alert")).toHaveTextContent(missing);
    expect(card()).not.toHaveTextContent("CANARY-premise");
    expect(screen.queryAllByTestId("preview-segment")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "positive" })).toBeEnabled();
  });

  it("is not read out again when the question card has said it", () => {
    renderCard([SINGLE], pair);

    expect(screen.queryByText(missing)).toBeNull();
  });
});
