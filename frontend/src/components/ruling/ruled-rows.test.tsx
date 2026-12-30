/** What each item was settled with, for whoever may look (spec 04-02 §仲裁版面 第 21 條; N1). */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { RuledRows, type RuledRow } from "./ruled-rows";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const ROWS: RuledRow[] = [
  { name: "實體 · 心房", value: "不標這一項", basis: "arbitration_reviewer" },
  { name: "實體", value: null, basis: null },
];
const words = () => screen.getAllByRole("listitem").map(({ textContent }) => textContent);

describe("RuledRows", () => {
  it.each([
    [
      "zh-TW",
      ["實體 · 心房：不標這一項（仲裁採用審核員答案）", "實體：兩者皆非，等專案負責人處置"],
    ],
    [
      "en",
      [
        "實體 · 心房: 不標這一項 (Arbitration adopted the reviewer answer)",
        "實體: Neither, awaiting the project leader",
      ],
    ],
  ] as const)("%s", async (language, told) => {
    await changeInterfaceLanguage(language);
    render(<RuledRows rows={ROWS} />);

    expect(words()).toEqual(told);
    expect(screen.getByTestId("ws-arbitration-finalized")).toHaveTextContent("心房");
    expect(screen.getByTestId("ws-arbitration-awaiting")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("one that was settled without an answer has no basis", () => {
    render(<RuledRows rows={[{ name: "實體", value: "排除於資料集", basis: null }]} />);

    expect(words()).toEqual(["實體：排除於資料集"]);
  });

  it.each([
    [
      "zh-TW",
      [
        "實體：心房（例外池採用標記員答案）",
        "實體：不標這一項（例外池採用審核員答案）",
        "實體：自訂答案（例外池採用自訂答案）",
        "實體：排除於資料集",
      ],
    ],
    [
      "en",
      [
        "實體: 心房 (Exception pool adopted the annotator answer)",
        "實體: 不標這一項 (Exception pool adopted the reviewer answer)",
        "實體: 自訂答案 (Exception pool adopted a custom answer)",
        "實體: 排除於資料集",
      ],
    ],
  ] as const)(
    "what the project leader settled says so in %s, and nothing waits",
    async (language, told) => {
      await changeInterfaceLanguage(language);
      const settled: RuledRow[] = [
        { name: "實體", value: "心房", basis: "exception_annotator" },
        { name: "實體", value: "不標這一項", basis: "exception_reviewer" },
        { name: "實體", value: "自訂答案", basis: "exception_custom" },
        { name: "實體", value: "排除於資料集", basis: null },
      ];
      render(<RuledRows rows={settled} />);

      expect(words()).toEqual(told);
      expect(screen.queryByTestId("ws-arbitration-awaiting")).toBeNull();
    },
  );
});
