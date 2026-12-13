/**
 * Step two through the real router, guards and shell (spec task-creation
 * 「第二步的設定在換步與切換頁籤時保留」; spec task-label-config
 * 「新增一種輸出類型不必改流程」「第二步分成標記設定與標記預覽兩塊」).
 */
import { screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  datasetSample,
  toFile,
} from "@/features/task-management/task-new/dataset/dataset-samples.test-helper";
import {
  OPTIONS_ZH,
  optionsBody,
  optionsHandler,
} from "@/features/task-management/task-new/task-new-fixtures.test-helper";
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import { server } from "@/test/msw-server";

import { NEW_PATH, openAt, stepOne, tabNames, uploadFiles } from "./task-new-page.test-helper";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Fills step one with the `array` sample, single item, and `chips`, then presses Next. */
async function reachStepTwo(user: UserEvent, category: string, types: string[]) {
  await user.type(await stepOne(), "任務");
  await uploadFiles(user, toFile(datasetSample("array")));
  await user.click(screen.getByRole("checkbox", { name: category }));
  const kind = category === "序列" || category === "生成" ? "checkbox" : "radio";
  for (const type of types) await user.click(screen.getByRole(kind, { name: type }));
  await user.click(screen.getByRole("radio", { name: "單一項目" }));
  await user.click(screen.getByRole("button", { name: "下一步" }));
  return screen.findByRole("heading", { level: 2, name: "標記設定檔" });
}

/** Makes `matchMedia` answer as a window `width` pixels wide for min-width queries. */
function windowWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    return {
      matches: min === null ? false : width >= Number(min[1]),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
}

/** The options with one more output type, `sentiment_score`, under 回歸, declared like a single dimension. */
function withSentimentScore(): TaskCreationOptionsData {
  return {
    ...OPTIONS_ZH,
    categories: OPTIONS_ZH.categories.map((category) => {
      if (category.key !== "regression") return category;
      const single = category.outputTypes.find((type) => type.key === "single_dimension");
      if (single === undefined) throw new Error("no single dimension");
      return {
        ...category,
        outputTypes: [
          ...category.outputTypes,
          { key: "sentiment_score", name: "情感分數", settings: single.settings },
        ],
      };
    }),
  };
}

describe("TaskNewPage step two", () => {
  it("切回頁籤還原第二步的設定: back from the dashboard on step two, settings kept, trial marks gone", async () => {
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await reachStepTwo(user, "分類", ["單一標籤"]);
    const first = screen.getByRole("textbox", { name: "標籤選項 1" });
    await user.clear(first);
    await user.type(first, "正面");
    await user.click(screen.getByRole("button", { name: "neutral" }));

    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "新增任務" }));

    await screen.findByRole("heading", { level: 2, name: "標記設定檔" });
    expect(screen.getByRole("textbox", { name: "標籤選項 1" })).toHaveValue("正面");
    expect(screen.getByRole("button", { name: "neutral" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByRole("button", { name: "1. 單一標籤" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(tabNames()).toEqual(["新增任務", "儀表板"]);
  });

  it("[03-02-S143] (screen half) offers a new output type from the options, with its panel and slider, still four steps", async () => {
    server.use(optionsHandler(() => HttpResponse.json(optionsBody(withSentimentScore()))));
    const user = userEvent.setup();
    openAt(NEW_PATH);

    await reachStepTwo(user, "回歸", ["情感分數"]);

    const panel = screen.getByRole("region", { name: "1. 情感分數" });
    for (const name of ["維度名稱", "最小值", "最大值", "間距"]) {
      expect(
        within(panel).getByRole(name === "維度名稱" ? "textbox" : "spinbutton", { name }),
      ).toBeInTheDocument();
    }
    expect(within(panel).getByRole("switch", { name: "允許無法判定 (Bypass)" })).toBeChecked();
    expect(screen.getByRole("slider", { name: "score" })).toBeInTheDocument();
    const steps = within(screen.getByRole("list", { name: "建立步驟" }))
      .getAllByRole("listitem")
      .filter((item) => item.getAttribute("aria-hidden") !== "true");
    expect(steps).toHaveLength(4);
  });

  it.each([
    ["情感分類", "分類", ["單一標籤"], "single_choice"],
    ["多標籤分類", "分類", ["多標籤"], "tree_choice"],
    ["多維度評分", "回歸", ["多維度"], "slider_list"],
    ["實體辨識", "序列", ["實體辨識"], "entity_spans"],
    ["關係識別", "序列", ["關係識別"], "relation_triples"],
    ["自由文字", "生成", ["自由文字"], "free_text"],
  ])(
    "[03-02-S214] %s reaches step two with its panel and preview, and the defaults let Next go",
    async (_name, category, types, preview) => {
      const user = userEvent.setup();
      openAt(NEW_PATH);

      await reachStepTwo(user, category, types);

      expect(screen.getAllByTestId("output-accordion-toggle")).toHaveLength(1);
      expect(document.querySelector(`[data-preview="${preview}"]`)).not.toBeNull();
      expect(screen.queryByTestId("step-two-blocker")).toBeNull();
      expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
    },
  );

  it("寬螢幕上設定在左預覽在右: two columns at 1470px", async () => {
    windowWidth(1470);
    const user = userEvent.setup();
    openAt(NEW_PATH);

    await reachStepTwo(user, "分類", ["單一標籤"]);

    const workspace = screen.getByTestId("label-config-workspace");
    expect(workspace).toHaveAttribute("data-layout", "columns");
    const [settings, preview] = Array.from(workspace.children);
    expect(settings).toHaveAccessibleName("標記設定");
    expect(preview).toHaveAccessibleName("標記預覽");
  });

  it.each([1024, 390])(
    "窄螢幕上設定在上預覽在下: stacked at %ipx, settings first",
    async (width) => {
      windowWidth(width);
      const user = userEvent.setup();
      openAt(NEW_PATH);

      await reachStepTwo(user, "分類", ["單一標籤"]);

      const workspace = screen.getByTestId("label-config-workspace");
      expect(workspace).toHaveAttribute("data-layout", "stacked");
      expect(workspace.firstElementChild).toHaveAccessibleName("標記設定");
    },
  );
});
