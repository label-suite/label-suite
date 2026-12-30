/** The answer under review written out (spec review-decisions 「原答案看得到理由」; ui-design §原答案怎麼寫成文字). */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ItemFieldData, ReviewedOutputData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { answerItem, type OutputType } from "../answering/answer-blocks";
import {
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORE,
  SCORES,
  SINGLE,
  dialogue,
  input,
} from "../answering/answering-fixtures.test-helper";
import { AnswerText } from "./answer-text";
import { reviewed } from "./review-unit-data.test-helper";

afterEach(async () => {
  vi.restoreAllMocks();
  await changeInterfaceLanguage("zh-TW");
});

const TEXT = [input("text", "台積電在台北設廠")];

function show(
  output: OutputType,
  answer: ReviewedOutputData,
  fields: readonly ItemFieldData[] = TEXT,
  names: readonly string[] = [],
  isNamed = false,
) {
  render(
    <AnswerText
      output={output}
      item={answerItem(fields, names)}
      answer={answer}
      isNamed={isNamed}
    />,
  );
}

const shown = () => screen.getByTestId("ws-original-answer");
const value = () => {
  const found = shown().querySelector("[data-part=value]");
  if (found === null) throw new Error("no value");
  return found as HTMLElement;
};
const entries = () =>
  within(value())
    .getAllByRole("listitem")
    .map(({ textContent }) => textContent);

const ORG = { label: "ORG", text: "台積電", start: 0, end: 3 };

describe("五種形狀", () => {
  it("one label, under the title of the original answer", () => {
    show(SINGLE, reviewed(SINGLE, { paths: [["negative"]] }));

    expect(within(shown()).getByRole("heading", { level: 3 }).textContent).toBe("標記員原答案：");
    expect(value()).toHaveTextContent(/^negative$/);
  });

  it("several labels by their names, the whole path under the pointer", () => {
    show(MULTI, reviewed(MULTI, { paths: [["emotion", "joy"], ["surprise"]] }));

    expect(value().textContent).toBe("joy、surprise");
    expect(within(value()).getByText("joy")).toHaveAttribute("title", "emotion › joy");
  });

  it("one score is a number, several have their dimensions", () => {
    show(SCORE, reviewed(SCORE, { scores: [{ dimension: "score", value: 4 }] }));
    expect(value().textContent).toBe("4");
    show(
      SCORES,
      reviewed(SCORES, {
        scores: [
          { dimension: "流暢度", value: 4 },
          { dimension: "忠實度", value: 3.5 },
        ],
      }),
    );
    expect(screen.getAllByTestId("ws-original-answer")[1]).toHaveTextContent(
      "流暢度 4、忠實度 3.5",
    );
  });

  it("spans with their type, words and place; one without a place has its words only", () => {
    show(ENTITY, reviewed(ENTITY, { spans: [ORG, { label: "PER", text: "魏哲家" }] }));

    expect(entries()).toEqual(["ORG「台積電」(0, 3)", "PER「魏哲家」"]);
  });

  it("entities by their place in the text, however they were stored; one without a place comes last", () => {
    const at = (text: string, start: number) => ({ label: "ORG", text, start, end: start + 2 });
    show(
      ENTITY,
      reviewed(ENTITY, {
        spans: [{ label: "PER", text: "魏哲家" }, at("設廠", 6), at("台積", 0), at("台北", 4)],
      }),
    );

    expect(entries()).toEqual([
      "ORG「台積」(0, 2)",
      "ORG「台北」(4, 6)",
      "ORG「設廠」(6, 8)",
      "PER「魏哲家」",
    ]);
  });

  it("the words are those of the text, whatever was noted with the place", () => {
    show(ENTITY, reviewed(ENTITY, { spans: [{ ...ORG, text: "別的字" }] }));

    expect(entries()).toEqual(["ORG「台積電」(0, 3)"]);
  });

  it("relations, one on each line, with where each part is", () => {
    show(
      RELATION,
      reviewed(RELATION, {
        triples: [
          {
            subject: { text: "台積電", start: 0, end: 3 },
            relation: { text: "在", start: 3, end: 4 },
            object: { text: "火星" },
            type: "located",
          },
          { subject: { text: "甲" }, relation: { text: "乙" }, object: { text: "丙" } },
        ],
      }),
    );

    expect(entries()).toEqual(["台積電 (0, 3) → 在 (3, 4) → 火星（located）", "甲 → 乙 → 丙"]);
  });

  it("a text keeps its line breaks, and markup in it is only text", () => {
    show(FREE_TEXT, reviewed(FREE_TEXT, { text: "一行\n<img src=x onerror=alert(1)>" }));

    expect(value().textContent).toBe("一行\n<img src=x onerror=alert(1)>");
    expect(value()).toHaveClass("whitespace-pre-wrap");
    expect(value().querySelector("img")).toBeNull();
  });

  it("nothing answered says so", () => {
    show(SINGLE, reviewed(SINGLE, null));

    expect(value().textContent).toBe("（無）");
  });
});

describe("段落與發言", () => {
  it("a pair names the text before the place", () => {
    show(
      ENTITY,
      reviewed(ENTITY, { spans: [{ ...ORG, segment: 1 }] }),
      [input("a", "無關"), input("b", "台積電")],
      ["前提", "假設"],
    );

    expect(entries()).toEqual(["ORG「台積電」假設 (0, 3)"]);
  });

  it("對話串寫出 #n: the number of the turn as the dialogue shows it, with or without a place", () => {
    show(
      ENTITY,
      reviewed(ENTITY, {
        spans: [
          { ...ORG, utterance: 2 },
          { label: "PER", text: "魏哲家", utterance: 1 },
        ],
      }),
      [dialogue("chat", ["早", { text: "台積電", number: "A-7" }])],
    );

    expect(entries()).toEqual(["ORG「台積電」#A-7 (0, 3)", "PER「魏哲家」#1"]);
  });
});

describe("無法判定的理由", () => {
  const reason = () => screen.queryByTestId("ws-original-reason");

  it("stands under the label when there is one", () => {
    show(SINGLE, reviewed(SINGLE, null, { bypassed: true, bypassReason: "句子太短" }));

    expect(value().textContent).toBe("無法判定 (Bypass)");
    expect(reason()).toHaveTextContent("句子太短");
  });

  it("without one there is only the label", () => {
    show(SINGLE, reviewed(SINGLE, null, { bypassed: true, bypassReason: "" }));

    expect(shown()).toHaveTextContent(/^標記員原答案：\s*無法判定 \(Bypass\)$/);
    expect(reason()).toBeNull();
  });

  it("很長的理由在框裡捲: it can be scrolled with the keyboard and has a name, a short one is no stop", () => {
    const bypassed = (bypassReason: string) =>
      reviewed(SINGLE, null, { bypassed: true, bypassReason });
    show(SINGLE, bypassed("短"));
    expect(reason()).not.toHaveAttribute("tabindex");
    cleanup();
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(366);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(160);
    show(SINGLE, bypassed("長".repeat(500)));

    const box = screen.getByRole("region", { name: "標記員原答案：" });
    expect(box).toBe(reason());
    expect(box).toHaveAttribute("tabindex", "0");
    expect(box).toHaveClass("max-h-40", "overflow-y-auto", "whitespace-pre-wrap");
    expect(box.textContent).toHaveLength(500);
  });
});

describe("看得全", () => {
  it("合成一張的兩種分得出來, in English too", async () => {
    await act(() => changeInterfaceLanguage("en"));
    show(ENTITY, reviewed(ENTITY, { spans: [ORG] }), TEXT, [], true);

    expect(within(shown()).getByRole("heading").textContent).toBe(
      "實體辨識　Annotator's original answer: ",
    );
    expect(entries()).toEqual(["ORG “台積電” (0, 3)"]);
  });

  it("很長的在框裡捲: the box is a stop of the Tab key only when it scrolls", () => {
    show(FREE_TEXT, reviewed(FREE_TEXT, { text: "短" }));
    expect(value()).not.toHaveAttribute("tabindex");
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(500);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(160);
    show(FREE_TEXT, reviewed(FREE_TEXT, { text: "長".repeat(2000) }));

    const box = screen.getByRole("region", { name: "標記員原答案：" });
    expect(box).toHaveAttribute("tabindex", "0");
    expect(box).toHaveClass("max-h-40", "overflow-y-auto");
    expect(box.textContent).toHaveLength(2000);
  });
});
