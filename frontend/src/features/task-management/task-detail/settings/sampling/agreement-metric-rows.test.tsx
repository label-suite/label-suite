/**
 * The metric list of the sampling view (spec task-settings 「抽樣設定逐輸出類型
 * 列出指標與生效門檻」, 「重設之後標在各自的輸出類型」; ui-design §每一列怎麼呈現).
 */
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { i18n } from "@/lib/i18n";

import type { AgreementRow } from "./agreement-rows";
import { AgreementMetricRows } from "./agreement-metric-rows";

const ROW: AgreementRow = {
  outputType: "a",
  typeName: "類型甲",
  metricName: "測試指標甲",
  defaultThreshold: 0.8,
  effectiveThreshold: 0.8,
  wasReset: false,
};

function renderRows(rows: AgreementRow[]) {
  return render(
    <dl>
      <AgreementMetricRows rows={rows} resetTag={(shown) => (shown ? <span>已重設</span> : null)} />
    </dl>,
  );
}

function shown(): string[][] {
  return screen
    .getAllByTestId("settings-row")
    .map((row) => [
      within(row).getByTestId("settings-row-label").textContent,
      within(row).getByTestId("settings-row-value").textContent,
    ]);
}

afterEach(async () => {
  await i18n.changeLanguage("zh-TW");
});

describe("AgreementMetricRows", () => {
  it("words the three states each in its own way, in the given order", () => {
    renderRows([
      ROW,
      {
        ...ROW,
        outputType: "b",
        typeName: "類型乙",
        metricName: "測試指標乙",
        defaultThreshold: null,
        effectiveThreshold: null,
      },
      {
        ...ROW,
        outputType: "c",
        typeName: "類型丙",
        metricName: null,
        defaultThreshold: null,
        effectiveThreshold: null,
      },
    ]);

    expect(shown()).toEqual([
      ["類型甲", "測試指標甲（目標門檻 0.80）"],
      ["類型乙", "測試指標乙"],
      ["類型丙", "不適用—由審核員評估"],
    ]);
  });

  it.each([
    [0.745, "0.75"],
    [0.285, "0.29"],
    [0.755, "0.76"],
  ])("rounds the threshold in force %d to %s", (value, text) => {
    renderRows([{ ...ROW, effectiveThreshold: value }]);

    expect(shown()).toEqual([["類型甲", `測試指標甲（目標門檻 ${text}）`]]);
  });

  it("puts the reset tag after the threshold of the output type that was reset only", () => {
    renderRows([
      { ...ROW, wasReset: true },
      { ...ROW, outputType: "b", typeName: "類型乙" },
    ]);

    expect(shown()).toEqual([
      ["類型甲", "測試指標甲（目標門檻 0.80）已重設"],
      ["類型乙", "測試指標甲（目標門檻 0.80）"],
    ]);
  });

  it("words the rows in English", async () => {
    await i18n.changeLanguage("en");
    renderRows([ROW, { ...ROW, outputType: "c", metricName: null, effectiveThreshold: null }]);

    expect(shown().map(([, value]) => value)).toEqual([
      "測試指標甲 (target threshold 0.80)",
      "Not applicable — assessed by reviewer",
    ]);
  });
});
