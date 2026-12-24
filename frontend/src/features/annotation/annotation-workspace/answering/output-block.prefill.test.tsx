/**
 * What an item starts with, and what is said of a prefill that was not
 * brought in (spec 04-02 §預填 第 9–15 條, §單一維度評分 第 7 條;
 * annotation-answering ui-design §沒帶入的預標記).
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { AnnotationWorkspacePrefillData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { checkOutput } from "./answer-check";
import { answerItem, type OutputType } from "./answer-blocks";
import { renderCard, type CardOptions } from "./answer-harness.test-helper";
import {
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORE,
  SCORES,
  SEQUENCE,
  SINGLE,
  input,
} from "./answering-fixtures.test-helper";
import { rulesOf } from "./output-rules";

const TWENTY = "一二三四五六七八九十一二三四五六七八九十";
const PAIR: CardOptions = {
  fields: [input("source", "第一段的文字內容"), input("target", "第二段的文字內容")],
  itemNames: ["原文", "譯文"],
};
type Value = AnnotationWorkspacePrefillData["value"];
const given = (output: OutputType, value: Value) => ({ outputType: output.key, value });
const span = (start: number, end: number, segment: number | null = null, label = "ORG") => ({
  segment,
  start,
  end,
  label,
  text: null,
  utterance: null,
});
const spans = (...value: ReturnType<typeof span>[]): Value => ({ shape: "spans", value });
const part = (start: number, end: number, segment: number | null = null) => ({
  text: "CANARY-part",
  position: { segment, start, end },
  utterance: null,
});
const triple = (first: ReturnType<typeof part>, second: ReturnType<typeof part>) => ({
  first,
  relation: { text: "關係", position: null, utterance: null },
  second,
  relationType: null,
});
const marks = () => screen.queryAllByTestId("sequence-span").map((mark) => mark.textContent);
const said = () =>
  screen.queryAllByTestId("sequence-span-prefill-error").map((line) => line.textContent);
const card = () => screen.getByTestId("ws-annotation-card");

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("位置", () => {
  it("[04-02-S301] 配對任務的預填範圍落在它記的那一段", () => {
    renderCard([SEQUENCE], { ...PAIR, prefills: [given(SEQUENCE, spans(span(0, 3, 1)))] });

    const [first, second] = screen.getAllByTestId("preview-segment");
    if (first === undefined || second === undefined) throw new Error("no pair");
    expect(within(first).queryByTestId("sequence-span")).toBeNull();
    expect(within(second).getByTestId("sequence-span")).toHaveTextContent("第二段");
    expect(said()).toEqual([]);
  });

  it("[04-02-S302] 配對任務的預填三元組可以跨段", () => {
    renderCard([RELATION], {
      ...PAIR,
      prefills: [
        given(RELATION, { shape: "triples", value: [triple(part(0, 3, 0), part(0, 3, 1))] }),
      ],
    });

    const row = screen.getByTestId("relation-triple-row");
    const ends = within(row)
      .getAllByTestId("relation-triple-end")
      .map((end) => end.textContent);
    expect(ends[0]).toMatch(/第一段.*原文/);
    expect(ends[2]).toMatch(/第二段.*譯文/);
  });

  it("[04-02-S310] 配對任務的預填沒記段落時不帶入", () => {
    renderCard([SEQUENCE], {
      ...PAIR,
      prefills: [given(SEQUENCE, spans(span(0, 2), span(0, 3, 1)))],
    });

    expect(marks()).toEqual(["第二段"]);
    expect(said()).toEqual(["預標記 offset (0, 2) 沒有記是哪一段文字，已略過該筆。"]);
  });

  it("[04-02-S312] 配對任務的預填記了不存在的段落時不帶入", () => {
    renderCard([SEQUENCE], {
      ...PAIR,
      prefills: [given(SEQUENCE, spans(span(0, 2, 2), span(0, 3, 1)))],
    });

    expect(marks()).toEqual(["第二段"]);
    expect(said()).toEqual(["預標記 offset (0, 2) 記的段落不存在，已略過該筆。"]);
  });

  it("[04-02-S323] 不允許相交時預填只留前面那一筆", () => {
    const prefills = (output: OutputType) => [given(output, spans(span(0, 5), span(3, 8)))];
    const fields = [input("text", TWENTY)];
    const overlap = "預標記（3–8）與前面的預標記相交，未帶入";
    for (const output of [SEQUENCE, ENTITY]) {
      const view = renderCard([output], { fields, prefills: prefills(output) });
      expect(marks()).toEqual(["一二三四五"]);
      expect(said()).toEqual([overlap]);
      view.unmount();
    }

    const open = { ...ENTITY, settings: { ...ENTITY.settings, allow_overlapping: true } };
    const { answer } = renderCard([open], { fields, prefills: prefills(open) });
    expect(answer(open.key).value).toMatchObject({ spans: [{ start: 0 }, { start: 3 }] });
    expect(said()).toEqual([]);
  });
});

describe("不合法的預填不帶入", () => {
  const fields = [input("text", TWENTY)];
  const outside = [
    "預標記（18–25）超出原始文本範圍，未帶入",
    "Pre-annotation (18–25) falls outside the text and was not loaded.",
  ] as const;

  it.each([
    ["序列標註", SEQUENCE, spans(span(18, 25), span(0, 2))],
    ["實體辨識", ENTITY, spans(span(18, 25), span(0, 2))],
    [
      "三元組的一端",
      RELATION,
      {
        shape: "triples",
        value: [triple(part(18, 25), part(0, 2)), triple(part(0, 2), part(4, 6))],
      },
    ],
  ] as [string, OutputType, Value][])("the place: %s", async (_name, output, value) => {
    renderCard([output], { fields, prefills: [given(output, value)] });

    expect(marks()[0]).toBe("一二");
    expect(said()).toEqual([outside[0]]);
    await changeInterfaceLanguage("en");
    expect(await screen.findByText(outside[1])).toBeVisible();
    expect(card()).not.toHaveTextContent("CANARY");
  });

  it("the place: 配對任務, with the name of the text", async () => {
    renderCard([SEQUENCE], {
      ...PAIR,
      prefills: [given(SEQUENCE, spans(span(18, 25, 1), span(0, 3, 1)))],
    });

    expect(marks()).toEqual(["第二段"]);
    expect(said()).toEqual(["「譯文」的預標記（18–25）超出原始文本範圍，未帶入"]);
    await changeInterfaceLanguage("en");
    expect(
      await screen.findByText(
        'Pre-annotation (18–25) in "譯文" falls outside the text and was not loaded.',
      ),
    ).toBeVisible();
  });

  const LIMITED = { ...MULTI, settings: { ...MULTI.settings, max_selections: 2 } };
  it.each([
    [
      "一筆的標籤不在設定裡",
      SEQUENCE,
      spans(span(0, 2), span(4, 6, null, "CANARY-label")),
      { spans: [{ start: 0 }] },
    ],
    [
      "選得太多",
      LIMITED,
      { shape: "label_list", value: ["emotion", "joy", "surprise"] },
      { selected: [] },
    ],
    ["字數太多", FREE_TEXT, { shape: "label", value: "字".repeat(101) }, { text: "" }],
    [
      "少一個維度",
      SCORES,
      { shape: "number_map", value: [{ name: "流暢度", value: 4 }] },
      { values: [4, null] },
    ],
  ] as [string, OutputType, Value, object][])(
    "the settings: %s",
    async (_name, output, value, started) => {
      const { answer } = renderCard([output], { fields, prefills: [given(output, value)] });

      expect(answer(output.key).value).toMatchObject(started);
      expect(said()).toEqual(["有 1 個預標記和任務設定不符，未帶入"]);
      expect(card()).not.toHaveTextContent(/CANARY/);
      await changeInterfaceLanguage("en");
      expect(
        await screen.findByText(
          "Pre-annotations that do not match the task settings and were not loaded: 1",
        ),
      ).toBeVisible();
    },
  );

  it("does not keep the rest from being submitted", () => {
    const { answer } = renderCard([SEQUENCE], {
      fields,
      prefills: [given(SEQUENCE, spans(span(18, 25), span(0, 2), span(4, 5, null, "x")))],
    });
    const item = answerItem(fields, []);
    const { texts, places, dimensions } = rulesOf(SEQUENCE, item);

    expect(checkOutput({ ...answer(SEQUENCE.key), texts, places, dimensions })).toEqual({
      answered: true,
      problems: [],
    });
  });
});

describe("和設定不符的整頁說一次", () => {
  it("adds up all output types, at the top of the card and in no block", () => {
    renderCard([SINGLE, SEQUENCE, SCORES], {
      fields: [input("text", TWENTY)],
      prefills: [
        given(SINGLE, { shape: "label", value: "CANARY-1" }),
        given(SEQUENCE, spans(span(0, 1, null, "CANARY-2"), span(2, 3, null, "CANARY-3"))),
        given(SCORES, {
          shape: "number_map",
          value: [
            { name: "流暢度", value: 3 },
            { name: "CANARY-4", value: 3 },
          ],
        }),
      ],
    });

    expect(said()).toEqual(["有 5 個預標記和任務設定不符，未帶入"]);
    expect(card().firstElementChild).toHaveTextContent("有 5 個");
    expect(card()).not.toHaveTextContent("CANARY");
  });

  it("says nothing when there is no prefill, or an empty one", () => {
    renderCard([SINGLE, SEQUENCE], {
      prefills: [given(SEQUENCE, { shape: "empty", value: [] })],
    });

    expect(said()).toEqual([]);
    expect(screen.queryByTestId("prefill-error-list")).toBeNull();
  });
});

describe("評分的預填", () => {
  it("預填的非級距小數照樣接受", () => {
    const { answer } = renderCard([SCORE], {
      prefills: [given(SCORE, { shape: "number", value: 3.4 })],
    });

    expect(screen.getByRole("slider")).toHaveValue("3.4");
    expect(screen.getByRole("spinbutton")).toHaveValue(3.4);
    expect(card().querySelector("output")).toHaveTextContent("3.4");
    expect(answer(SCORE.key).value).toEqual({ kind: "scores", values: [3.4] });
    expect(screen.queryByText("尚未評分")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("預填值不合法要擋: says so at once, moves nothing, and is gone once it is scored", () => {
    const { answer } = renderCard([SCORE], {
      prefills: [given(SCORE, { shape: "number", value: 9 })],
    });
    const message = "預填的分數 9 不在 1–5 內，請重新評分";

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(card().querySelector("output")).toHaveTextContent("3");
    expect(screen.getByText("尚未評分")).toBeVisible();
    expect(answer(SCORE.key).value).toEqual({ kind: "scores", values: [null] });
    expect(said()).toEqual([]);

    fireEvent.change(screen.getByRole("slider"), { target: { value: "4" } });
    expect(answer(SCORE.key).value).toEqual({ kind: "scores", values: [4] });
    expect(screen.queryByText(message)).toBeNull();
    expect(screen.queryByText("尚未評分")).toBeNull();
  });
});
