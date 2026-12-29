/**
 * What one annotator answered, as tags (reviewer-list-rows ui-design §九欄;
 * specs/review-unit-list 「標記結果是那一列本人的答案」「評分依偏差幾個標準差著色」).
 * The platform writes the pieces and judges the tone; here they are drawn.
 */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type {
  ReviewListResultData,
  ReviewListStatisticsData,
} from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { ResultTags } from "./result-tags";
import { result, statistics } from "./review-fixtures.test-helper";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** Draws the answers and gives their tags, in order. */
function tags(
  results: ReviewListResultData[],
  presentations: ReviewListStatisticsData[] = results.map(({ outputType }) =>
    statistics({ outputType }),
  ),
): HTMLElement[] {
  render(<ResultTags results={results} statistics={presentations} />);
  return [...screen.getByTestId("list-review-answer").children].filter(
    (each): each is HTMLElement => each instanceof HTMLElement,
  );
}

const scores = (overrides: Partial<ReviewListResultData>) =>
  result({ outputType: "single_dimension", lines: [["5"]], ...overrides });

describe("ResultTags", () => {
  it("[04-01-S153] 多輸出類型各一個標籤: in the settings' order, on another line rather than wider", () => {
    const drawn = tags([result(), result({ outputType: "free_text", lines: [["餐點不錯"]] })]);

    expect(drawn.map((tag) => tag.textContent)).toEqual(["正面", "餐點不錯"]);
    expect(screen.getByTestId("list-review-answer")).toHaveClass("flex-wrap");
    for (const tag of drawn) expect(tag).toHaveClass("max-w-full", "text-center", "px-3");
  });

  it.each([
    ["zh-TW", "無法判定 (Bypass)"],
    ["en", "Unable to determine (Bypass)"],
  ] as const)("[04-01-S152] 無法判定改顯示標示 (%s), without a colour", async (language, words) => {
    await changeInterfaceLanguage(language);
    const [tag] = tags([scores({ lines: null, bypassed: true })]);

    expect(tag).toHaveTextContent(new RegExp(`^${words.replace(/[()]/g, "\\$&")}$`));
    expect(tag).not.toHaveAttribute("data-tone");
  });

  it.each([
    ["zh-TW", "（無）"],
    ["en", "(none)"],
  ] as const)("沒有作答的標記結果 (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    const [tag] = tags([result({ lines: null })]);
    expect(tag?.textContent).toBe(words);
  });

  it("[04-01-S151] 逐列沒有一致度: only the answers are there", () => {
    const [tag] = tags([scores({ tone: "within" })]);
    expect(tag?.parentElement?.textContent).toBe("5偏差在 1 個標準差以內");
    expect(document.body.textContent).not.toMatch(/一致/);
  });

  it.each([
    ["[04-01-S155] 維度評分依偏差著色", "over_one_and_half", "error", "偏差超過 1.5 個標準差"],
    ["[04-01-S156] 偏差超過一個標準差顯藍", "over_one", "info", "偏差超過 1 個標準差"],
    ["[04-01-S157] 標準差為零顯綠", "within", "success", "偏差在 1 個標準差以內"],
  ] as const)("%s: the colour, and the same in words", (_title, tone, colour, words) => {
    const [tag] = tags([scores({ tone })]);

    expect(tag).toHaveAttribute("data-tone", tone);
    expect(tag).toHaveClass(`bg-${colour}-bg`, `text-${colour}`, `border-${colour}-border`);
    const said = screen.getByText(words);
    expect(said).toHaveClass("sr-only");
  });

  it.each([
    ["zh-TW", "無法判定 (Bypass)"],
    ["en", "Unable to determine (Bypass)"],
  ] as const)("[04-01-S231] 只有無法判定的那個標籤不著色 (%s)", async (language, words) => {
    await changeInterfaceLanguage(language);
    const [single, multi] = tags([
      scores({ lines: null, bypassed: true }),
      result({ outputType: "multi_dimension", lines: [["[1, 5]"]], tone: "over_one_and_half" }),
    ]);

    expect(single).toHaveTextContent(words);
    expect(single).not.toHaveAttribute("data-tone");
    expect(single).not.toHaveClass("text-error");
    expect(multi).toHaveClass("text-error");
  });

  it("[04-01-S234] 人少時評分看不到紅色: draws what the platform judged, two green, or two green and one blue", () => {
    const colours = (tones: ReviewListResultData["tone"][]) =>
      tones.map((tone) => {
        const { container, unmount } = render(
          <ResultTags
            results={[scores({ tone })]}
            statistics={[statistics({ outputType: "single_dimension", presentation: "scores" })]}
          />,
        );
        const tag = container.querySelector("[data-slot=result-tag]");
        const found = ["error", "info", "success"].filter((each) =>
          tag?.classList.contains(`text-${each}`),
        );
        unmount();
        return found;
      });

    expect(colours(["within", "within"])).toEqual([["success"], ["success"]]);
    expect(colours(["within", "within", "over_one"])).toEqual([["success"], ["success"], ["info"]]);
  });
});

describe("[04-01-S237] 詞與關係一行一個", () => {
  const A = "一二三四五六七八九十一二三(LOC)";
  const LONG = "一二三四五六七八九十一二三四五(LOC)";
  const cut = (text: string) => [text.slice(0, -5), text.slice(-5)];

  it.each([
    [
      "(1) 序列標註",
      "spans",
      [
        ["台積電", "(ORG)"],
        ["台北", "(LOC)"],
      ],
      ["台積電(ORG)", "台北(LOC)"],
    ],
    [
      "(2) 實體辨識",
      "spans",
      [
        ["台積電", "(ORG)"],
        ["台北", "(LOC)"],
      ],
      ["台積電(ORG)", "台北(LOC)"],
    ],
    [
      "(3) 關係識別",
      "relations",
      [
        ["阿司匹靈→", "頭痛", "(治療)"],
        ["阿司匹靈→", "發燒", "(治療)"],
      ],
      ["阿司匹靈→頭痛(治療)", "阿司匹靈→發燒(治療)"],
    ],
    ["(4) 三個各 18 個字元", "spans", [cut(A), cut(A), ["一二三四…"]], [A, A, "一二三四…"]],
    [
      "(5) 三個各 20 個字元",
      "spans",
      [cut(LONG), [LONG.slice(0, -5), "(LOC)…"]],
      [LONG, `${LONG}…`],
    ],
  ] as const)(
    "%s: one a line, at the left, 6px apart, and no comma",
    (_name, form, lines, words) => {
      const [tag] = tags(
        [result({ lines: lines.map((pieces) => [...pieces]) })],
        [statistics({ presentation: form })],
      );
      if (tag === undefined) throw new Error("no tag");
      const drawn = [...tag.children];

      expect(drawn.map((line) => line.textContent)).toEqual(words);
      expect(tag.textContent).not.toMatch(/[,，、]/);
      expect(tag).toHaveClass("text-left", "px-2", "gap-1.5", "flex-col");
      expect(tag).not.toHaveClass("text-center", "px-3");
      // A line breaks between its pieces first; only one wider than the cell breaks inside.
      expect([...(drawn[0]?.children ?? [])].map((piece) => piece.textContent)).toEqual(lines[0]);
      for (const piece of drawn[0]?.children ?? []) {
        expect(piece).toHaveClass("inline-block", "max-w-full");
      }
    },
  );

  it("a single word that is cut is still written as a list, and an answer that is not there is not", () => {
    const [word, none] = tags(
      [result({ lines: [["很長…"]] }), result({ outputType: "relation", lines: null })],
      [
        statistics({ presentation: "spans" }),
        statistics({ outputType: "relation", presentation: "relations" }),
      ],
    );
    expect(word).toHaveClass("text-left");
    expect(none).toHaveClass("text-center");
    expect(none?.textContent).toBe("（無）");
  });
});
