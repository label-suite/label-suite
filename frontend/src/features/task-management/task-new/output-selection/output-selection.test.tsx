/**
 * The three choice groups (ui-design §三組選擇; spec task-creation
 * 「選這個任務要產出什麼」「切換語言時選項文字跟著換」; E1, E2, E9, E10). Names
 * come only from the creation options; the chips keep keys.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  getTaskNewDraft,
  resetTaskNewDraft,
  setTaskName,
  setTaskNewOptions,
} from "../task-new-draft-store";
import {
  OPTIONS_EN,
  OPTIONS_ZH,
  optionsBody,
  optionsHandler,
  requestLanguage,
} from "../task-new-fixtures.test-helper";
import { useTaskCreationOptions } from "../use-task-creation-options";
import { OutputSelection } from "./output-selection";

function renderSelection() {
  setTaskNewOptions(OPTIONS_ZH);
  const user = userEvent.setup();
  render(<OutputSelection options={OPTIONS_ZH} inputTypeMessage={null} />);
  return user;
}

function group(name: string): HTMLElement {
  return screen.getByRole("group", { name });
}

function checkbox(name: string): HTMLElement {
  return screen.getByRole("checkbox", { name });
}

function radio(name: string): HTMLElement {
  return screen.getByRole("radio", { name });
}

/** Renders the selection with the options read through MSW, as the page does. */
function OptionsHarness() {
  const state = useTaskCreationOptions();
  if (state.options === null) return null;
  return <OutputSelection options={state.options} inputTypeMessage={null} />;
}

beforeEach(() => {
  resetTaskNewDraft();
});

describe("OutputSelection", () => {
  it("[03-02-S184] titles the three groups itself, with no outer title", () => {
    renderSelection();

    expect(screen.getByText("大分類（可多選）")).toBeInTheDocument();
    expect(screen.getByText("輸入類型（單選）")).toBeInTheDocument();
    expect(screen.getByText("輸出類型")).toBeInTheDocument();
    expect(screen.queryByText(/任務類型/)).toBeNull();
    expect(group("大分類（可多選）")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "輸入類型（單選）" })).toBeInTheDocument();
  });

  it("[03-02-S51] shows only 請先選擇大分類 for output types before a category", () => {
    renderSelection();

    expect(screen.getByText("請先選擇大分類")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "序列標註" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "單一標籤" })).toBeNull();
  });

  it("[03-02-S52] lists one category's output types without a subtitle", async () => {
    const user = renderSelection();

    await user.click(checkbox("序列"));

    const outputs = group("輸出類型");
    expect(
      within(outputs)
        .getAllByRole("checkbox")
        .map((c) => c.textContent),
    ).toEqual(["序列標註", "實體辨識", "關係識別"]);
    expect(screen.queryByRole("heading", { name: "序列" })).toBeNull();
  });

  it("[03-02-S53] groups two categories' output types under subtitles, in order", async () => {
    const user = renderSelection();

    await user.click(checkbox("序列"));
    await user.click(checkbox("分類"));

    expect(screen.getByRole("radiogroup", { name: "分類" })).toBeInTheDocument();
    expect(group("序列")).toBeInTheDocument();
    const subtitles = screen.getAllByTestId("output-type-subtitle").map((s) => s.textContent);
    expect(subtitles).toEqual(["分類", "序列"]);
  });

  it("[03-02-S54] drops a category's chosen output types with it", async () => {
    const user = renderSelection();
    await user.click(checkbox("序列"));
    await user.click(checkbox("實體辨識"));
    await user.click(checkbox("關係識別"));

    await user.click(checkbox("序列"));
    expect(screen.queryByRole("checkbox", { name: "實體辨識" })).toBeNull();
    await user.click(checkbox("序列"));

    expect(checkbox("實體辨識")).toHaveAttribute("aria-checked", "false");
    expect(checkbox("關係識別")).toHaveAttribute("aria-checked", "false");
    expect(getTaskNewDraft().outputTypeKeys).toEqual([]);
  });

  it("[03-02-S55] keeps one output type in a single-choice category", async () => {
    const user = renderSelection();
    await user.click(checkbox("分類"));
    await user.click(radio("單一標籤"));

    await user.click(radio("多標籤"));

    expect(radio("單一標籤")).toHaveAttribute("aria-checked", "false");
    expect(radio("多標籤")).toHaveAttribute("aria-checked", "true");
  });

  it("[03-02-S56] keeps one in each of two single-choice categories", async () => {
    const user = renderSelection();
    await user.click(checkbox("分類"));
    await user.click(checkbox("回歸"));

    await user.click(radio("單一標籤"));
    await user.click(radio("單維度"));

    expect(getTaskNewDraft().outputTypeKeys).toEqual(["single_label", "single_dimension"]);
  });

  it("[03-02-S57] offers exactly the output types the options carry", async () => {
    const user = renderSelection();
    for (const name of ["分類", "回歸", "序列", "生成"]) await user.click(checkbox(name));

    const offered = [
      ...screen.getAllByRole("radio").filter((r) => r.closest('[data-testid="output-types"]')),
      ...screen.getAllByRole("checkbox").filter((c) => c.closest('[data-testid="output-types"]')),
    ].map((c) => c.textContent);
    expect(new Set(offered)).toEqual(
      new Set(OPTIONS_ZH.categories.flatMap((c) => c.outputTypes.map((o) => o.name))),
    );
  });

  it("[03-02-S58] [03-02-S59] keeps several in a multiple-choice category and across categories", async () => {
    const user = renderSelection();
    await user.click(checkbox("分類"));
    await user.click(checkbox("序列"));

    await user.click(checkbox("實體辨識"));
    await user.click(checkbox("關係識別"));
    await user.click(radio("單一標籤"));

    expect(getTaskNewDraft().outputTypeKeys).toEqual([
      "entity_recognition",
      "relation_identification",
      "single_label",
    ]);
  });

  it("輸入類型互斥", async () => {
    const user = renderSelection();

    await user.click(radio("單一項目"));
    await user.click(radio("項目對"));

    expect(radio("單一項目")).toHaveAttribute("aria-checked", "false");
    expect(radio("項目對")).toHaveAttribute("aria-checked", "true");
  });

  it("選項目對時大分類與輸出類型不變", async () => {
    const user = renderSelection();
    await user.click(checkbox("序列"));
    await user.click(checkbox("生成"));
    await user.click(checkbox("實體辨識"));

    await user.click(radio("項目對"));

    for (const name of ["分類", "回歸", "序列", "生成"]) expect(checkbox(name)).toBeInTheDocument();
    expect(checkbox("實體辨識")).toHaveAttribute("aria-checked", "true");
    expect(checkbox("自由文字")).toBeInTheDocument();
  });

  it("[03-02-S179] shows the input type message under its group", () => {
    setTaskNewOptions(OPTIONS_ZH);
    render(<OutputSelection options={OPTIONS_ZH} inputTypeMessage="請先選擇輸入類型" />);

    const groupElement = screen.getByRole("radiogroup", { name: "輸入類型（單選）" });
    expect(groupElement).toHaveAccessibleDescription("請先選擇輸入類型");
  });

  it("[03-02-S60] switches the names with the language and keeps what is chosen", async () => {
    server.use(optionsHandler());
    const user = userEvent.setup();
    setTaskName("情感分類");
    render(
      <QueryClientProvider client={createQueryClient()}>
        <OptionsHarness />
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole("checkbox", { name: "分類" }));
    await user.click(radio("單一標籤"));
    await user.click(radio("單一項目"));

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    expect(await screen.findByRole("checkbox", { name: "Classification" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(radio("Single Label")).toHaveAttribute("aria-checked", "true");
    expect(radio("Single item")).toHaveAttribute("aria-checked", "true");
    expect(getTaskNewDraft().taskName).toBe("情感分類");
  });

  it("shows CANARY Category when the options name 分類 so in English", async () => {
    server.use(
      optionsHandler((request) => {
        const english = requestLanguage(request) === "en";
        const data = english ? OPTIONS_EN : OPTIONS_ZH;
        return HttpResponse.json(
          optionsBody({
            ...data,
            categories: data.categories.map((category, index) =>
              index === 0 && english ? { ...category, name: "CANARY Category" } : category,
            ),
          }),
        );
      }),
    );
    await act(async () => {
      await changeInterfaceLanguage("en");
    });
    render(
      <QueryClientProvider client={createQueryClient()}>
        <OptionsHarness />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("checkbox", { name: "CANARY Category" })).toBeInTheDocument();
  });
});
