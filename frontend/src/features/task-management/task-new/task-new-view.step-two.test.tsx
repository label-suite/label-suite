/**
 * The label settings and the way on to the startup settings inside the New Task body (spec
 * task-creation 「各步驟的操作列」「標記設定檔的設定在換步、切換頁籤與重新整理時保留」).
 * The `task-new-view.test.tsx` host is reused: the real store, Worker stand-ins.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { datasetSample, toFile } from "./dataset/dataset-samples.test-helper";
import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "./dataset/worker-stand-in.test-helper";
import {
  clearTaskNewDraft,
  getTaskNewDraft,
  resetTaskNewDraft,
  setCategoryKeys,
  setOutputTypeKeys,
  setStep,
} from "./task-new-draft-store";
import { optionsHandler } from "./task-new-fixtures.test-helper";
import { passClassification, reachStep, renderTaskNewHost } from "./task-new-host.test-helper";
import { TaskNewView } from "./task-new-view";
import { useTaskNew } from "./use-task-new";

function Host() {
  const model = useTaskNew();
  return (
    <TaskNewView
      model={model}
      onCancel={() => undefined}
      leave={{ open: false, onKeepEditing: () => undefined, onLeave: () => undefined }}
    />
  );
}

let standIns: WorkerStandIns;

/** From step one through the classification, filled in, to the label settings. */
async function toLabelConfig(user: UserEvent) {
  await user.click(screen.getByRole("button", { name: "下一步" }));
  await passClassification(user);
}

/** From the label settings back to step one. */
async function toBasics(user: UserEvent) {
  await user.click(screen.getByRole("button", { name: "上一步" }));
  await user.click(screen.getByRole("button", { name: "上一步" }));
}

/** Step one filled with the `array` sample, single item, and these chips ticked. */
async function reachStepTwo(user: UserEvent, chips: [category: string, ...types: string[]][]) {
  await user.type(await screen.findByRole("textbox", { name: "任務名稱" }), "任務");
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await user.upload(input, toFile(datasetSample("array")));
  await act(async () => {
    await finishAll(standIns);
  });
  for (const [category, ...types] of chips) {
    await user.click(screen.getByRole("checkbox", { name: category }));
    for (const type of types)
      await user.click(
        screen.getByRole(category === "序列" || category === "生成" ? "checkbox" : "radio", {
          name: type,
        }),
      );
  }
  await user.click(screen.getByRole("radio", { name: "單一項目" }));
  await toLabelConfig(user);
  return screen.getByRole("heading", { level: 2, name: "標記設定檔" });
}

function renderHost() {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  server.use(optionsHandler());
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  return userEvent.setup({ applyAccept: false });
}

const next = () => screen.getByRole("button", { name: "下一步" });
const back = () => screen.getByRole("button", { name: "上一步" });
const currentStep = () =>
  within(screen.getByRole("list", { name: "建立步驟" }))
    .getAllByRole("listitem")
    .find((step) => step.getAttribute("aria-current") === "step");

beforeEach(() => {
  resetTaskNewDraft();
});

describe("TaskNewView label settings", () => {
  it("欄位分類過關進標記設定檔: focus on 標記設定檔, the panel and the preview of the real first record", async () => {
    const user = renderHost();

    const title = await reachStepTwo(user, [["分類", "單一標籤"]]);

    expect(title).toHaveFocus();
    expect(currentStep()).toHaveTextContent("標記設定檔");
    expect(screen.getByRole("button", { name: "1. 單一標籤" })).toBeInTheDocument();
    expect(
      within(screen.getByTestId("generation-input-preview")).queryByText(
        "這是一段範例文本，請依目前設定完成標記。",
      ),
    ).toBeNull();
    expect(next()).toBeEnabled();
    expect(
      screen
        .getAllByRole("button")
        .map((button) => button.textContent)
        .slice(-3),
    ).toEqual(["取消", "上一步", "下一步"]);
  });

  it("標記設定檔過關進啟動設定, 從啟動設定回標記設定檔設定還在", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await user.click(next());

    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toHaveFocus();
    expect(currentStep()).toHaveTextContent("啟動設定");
    expect(screen.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "資料隔離" })).toBeChecked();
    await user.click(back());
    expect(screen.getByRole("heading", { level: 2, name: "標記設定檔" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
  });

  it("回第一步再回來設定還在: renamed labels and an added dimension stay; trial marks are gone", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await toBasics(user);
    await toLabelConfig(user);

    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
    expect(screen.queryByRole("heading", { name: "已標記清單" })).toBeNull();
  });

  it("取消一種輸出類型只移除那一種: the kept type keeps its edit and a new one has its defaults", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註", "實體辨識"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await toBasics(user);
    await user.click(screen.getByRole("checkbox", { name: "實體辨識" }));
    await user.click(screen.getByRole("checkbox", { name: "生成" }));
    await user.click(screen.getByRole("checkbox", { name: "自由文字" }));
    await toLabelConfig(user);

    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
    expect(screen.queryByRole("button", { name: /實體辨識/ })).toBeNull();
    expect(screen.getByRole("textbox", { name: "輸入區說明" })).toHaveValue("請閱讀以下內容");
    expect(Object.keys(getTaskNewDraft().outputSettings)).toEqual([
      "sequence_tagging",
      "free_text",
    ]);
  });

  it("確認離開後標記設定檔的設定與預覽資料一起清掉: clearing drops the settings and every first record", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註"]]);
    expect(getTaskNewDraft().dataset.firstRecord).not.toBeNull();

    act(() => {
      clearTaskNewDraft();
    });

    const draft = getTaskNewDraft();
    expect(draft.outputSettings).toEqual({});
    expect(draft.dataset.firstRecord).toBeNull();
    expect(draft.files).toEqual([]);
  });
});

/** Records with an Input `text`, an Output `sentiment` and a `summary` that may be Output too. */
function sentimentFile(values: string[], name = "a.json"): File {
  return new File(
    [
      JSON.stringify(
        values.map((sentiment, i) => ({
          text: `內容${String(i)}`,
          sentiment,
          summary: `摘要${String(i)}`,
        })),
      ),
    ],
    name,
  );
}

function roleSelect(column: string): HTMLElement {
  return screen.getByRole("combobox", { name: `角色：${column}` });
}

async function finishReading() {
  await act(async () => {
    await finishAll(standIns);
  });
}

/** Step one with `file` read, `outputs` set to Output, and these chips ticked; then 下一步. */
async function enterWith(
  user: UserEvent,
  file: File,
  outputs: string[],
  chips: [category: string, ...types: string[]][],
  inputType = "單一項目",
  inputs: string[] = [],
) {
  await user.type(await screen.findByRole("textbox", { name: "任務名稱" }), "任務");
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await user.upload(input, file);
  await finishReading();
  for (const column of inputs) await user.selectOptions(roleSelect(column), "input");
  for (const column of outputs) await user.selectOptions(roleSelect(column), "output");
  for (const [category, ...types] of chips) {
    await user.click(screen.getByRole("checkbox", { name: category }));
    for (const type of types)
      await user.click(
        screen.getByRole(category === "序列" || category === "生成" ? "checkbox" : "radio", {
          name: type,
        }),
      );
  }
  await user.click(screen.getByRole("radio", { name: inputType }));
  await toLabelConfig(user);
}

/** Back on step one: removes the file and reads `file` instead. */
async function replaceDataset(user: UserEvent, file: File) {
  await toBasics(user);
  await user.click(screen.getByRole("button", { name: /^移除/ }));
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await user.upload(input, file);
  await finishReading();
}

const editorText = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name: "YAML / JSON 設定" }).value;
const option = (n: number) => screen.getByRole("textbox", { name: `標籤選項 ${String(n)}` });
const prefillJobs = () => standIns.workers.filter((worker) => worker.request?.kind === "prefill");

describe("TaskNewView label settings wiring (#761)", () => {
  it("帶入讀取中下一步不能點, then the Output column's values fill the panel", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);

    expect(screen.getByText("正在從資料集帶入預設值…")).toBeInTheDocument();
    expect(next()).toBeDisabled();
    await finishReading();

    expect(screen.queryByText("正在從資料集帶入預設值…")).toBeNull();
    expect(option(1)).toHaveValue("neg");
    expect(option(2)).toHaveValue("pos");
    expect(editorText()).toContain("name: neg");
    expect(next()).toBeEnabled();
  });

  it("[03-02-S135] reads the same data once: an edit survives going back and in again", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);
    await finishReading();
    await user.clear(option(1));
    await user.type(option(1), "負面");
    const jobs = prefillJobs().length;

    await toBasics(user);
    await toLabelConfig(user);

    expect(prefillJobs()).toHaveLength(jobs);
    expect(option(1)).toHaveValue("負面");
  });

  it("換資料集後重新帶入", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);
    await finishReading();

    await replaceDataset(user, sentimentFile(["好", "壞"], "b.json"));
    await user.selectOptions(roleSelect("sentiment"), "output");
    await toLabelConfig(user);
    await finishReading();

    expect(option(1)).toHaveValue("好");
    expect(option(2)).toHaveValue("壞");
  });

  it("改欄位用途後重新帶入", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);
    await finishReading();

    await toBasics(user);
    await user.selectOptions(roleSelect("sentiment"), "unused");
    await user.selectOptions(roleSelect("summary"), "output");
    await toLabelConfig(user);
    await finishReading();

    expect(option(1)).toHaveValue("摘要0");
  });

  it("讀取中回上一步會取消帶入, and entering again reads again", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);
    const [job] = prefillJobs();

    await toBasics(user);

    expect(job?.terminated).toBe(true);
    expect(getTaskNewDraft().prefill.status).toBe("idle");
    await toLabelConfig(user);
    expect(screen.getByText("正在從資料集帶入預設值…")).toBeInTheDocument();
    await finishReading();
    expect(option(1)).toHaveValue("neg");
  });

  it("帶入讀取中確認離開會停止讀取", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);
    const [job] = prefillJobs();

    act(() => {
      clearTaskNewDraft();
    });

    expect(job?.terminated).toBe(true);
    expect(getTaskNewDraft().prefill.status).toBe("idle");
  });

  it("fills the free-text answer box from the Output column", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["summary"], [["生成", "自由文字"]]);
    await finishReading();

    expect(screen.getByTestId("generation-answer-input")).toHaveValue("摘要0");
  });

  it("[03-02-S130] a new dataset clears the bypass ticks", async () => {
    const user = renderHost();
    await enterWith(user, sentimentFile(["neg", "pos"]), ["sentiment"], [["分類", "單一標籤"]]);
    await finishReading();
    const bypass = () => screen.getByRole("button", { name: "無法判定 (Bypass)" });
    await user.click(bypass());
    expect(bypass()).toHaveAttribute("aria-pressed", "true");

    await replaceDataset(user, sentimentFile(["neg", "pos"], "b.json"));
    await user.selectOptions(roleSelect("sentiment"), "output");
    await toLabelConfig(user);
    await finishReading();

    expect(bypass()).toHaveAttribute("aria-pressed", "false");
  });

  it("[03-02-S140] sets the item names again from a new dataset's Input columns", async () => {
    const user = renderHost();
    const pair = (a: string, b: string, name: string) =>
      new File(
        [JSON.stringify([0, 1].map((i) => ({ [a]: `甲${String(i)}`, [b]: `乙${String(i)}` })))],
        name,
      );
    await enterWith(
      user,
      pair("premise", "hypothesis", "a.json"),
      [],
      [["分類", "單一標籤"]],
      "項目對",
      ["premise", "hypothesis"],
    );
    const first = () => screen.getByRole("textbox", { name: "項目一名稱" });
    expect(first()).toHaveValue("premise");
    await user.clear(first());
    await user.type(first(), "前提");

    await replaceDataset(user, pair("claim", "evidence", "b.json"));
    await user.selectOptions(roleSelect("claim"), "input");
    await user.selectOptions(roleSelect("evidence"), "input");
    await toLabelConfig(user);

    expect(first()).toHaveValue("claim");
    expect(screen.getByRole("textbox", { name: "項目二名稱" })).toHaveValue("evidence");
  });

  it("[03-02-S97][03-02-S98] records the entity source only when both types are chosen", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "實體辨識", "關係識別"]]);
    expect(editorText()).toContain("source_output: entity_recognition");

    await toBasics(user);
    await user.click(screen.getByRole("checkbox", { name: "實體辨識" }));
    await toLabelConfig(user);

    expect(editorText()).not.toContain("source_output");
    expect(editorText()).toContain("- type: relation_identification");
  });

  it("[03-02-S100] keeps the relation settings when entity recognition is unticked", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "實體辨識", "關係識別"]]);
    const tags = screen.getByRole("textbox", { name: "語意類型標籤" });
    await user.type(tags, "causes{Enter}");
    expect(editorText()).toContain("- causes");

    await toBasics(user);
    await user.click(screen.getByRole("checkbox", { name: "實體辨識" }));
    await toLabelConfig(user);

    expect(editorText()).toContain("- causes");
    expect(editorText()).not.toContain("type: entity_recognition");
    expect(editorText()).not.toContain("source_output");
  });

  it("[03-02-S169] going back to untick one type drops only its settings", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["序列", "序列標註", "實體辨識"]]);
    const per = screen.getByRole("textbox", { name: "標籤類型 1" });
    await user.clear(per);
    await user.type(per, "PERSON");

    await toBasics(user);
    await user.click(screen.getByRole("checkbox", { name: "實體辨識" }));
    await toLabelConfig(user);

    expect(screen.getByRole("textbox", { name: "標籤類型 1" })).toHaveValue("PERSON");
    expect(editorText()).toContain("name: PERSON");
    expect(editorText()).not.toContain("entity_recognition");
  });

  it("keeps an unsaved editor draft through 上一步", async () => {
    const user = renderHost();
    await reachStepTwo(user, [["分類", "單一標籤"]]);
    const editor = screen.getByRole("textbox", { name: "YAML / JSON 設定" });
    await user.type(editor, "# typed");

    await toBasics(user);
    await toLabelConfig(user);

    expect(editorText()).toContain("# typed");
    expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
    expect(next()).toBeDisabled();
  });
});

describe("a settings file that turns off a switch that stays on", () => {
  afterEach(async () => {
    await i18n.changeLanguage("zh-TW");
  });

  it.each([
    [
      "zh-TW" as const,
      { save: "儲存", next: "下一步", editor: "YAML / JSON 設定", saved: "Code 設定已同步" },
      "「實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。",
    ],
    [
      "en" as const,
      {
        save: "Save",
        next: "Next",
        editor: "YAML / JSON config",
        saved: "Code configuration synced",
      },
      '"Unable to determine (Bypass)" is always allowed for Entity Recognition, so the setting that turns it off was not applied.',
    ],
  ])(
    "[03-02-S274] applies the rest, keeps it on and says so once, in %s",
    async (language, words, said) => {
      await i18n.changeLanguage(language);
      server.use(optionsHandler());
      const host = await renderTaskNewHost();
      await reachStep(host, "labelConfig");
      act(() => {
        setCategoryKeys(["classification", "sequence"]);
        setOutputTypeKeys(["single_label", "entity_recognition"]);
        setStep("labelConfig");
      });
      const file = {
        input_type: "single_item",
        outputs: [
          {
            type: "single_label",
            config: { label_options: [{ name: "好", color: "#10B981" }], allow_bypass: false },
          },
          {
            type: "entity_recognition",
            config: { entities: [{ name: "人", color: "#6366F1" }], allow_bypass: false },
          },
        ],
      };
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (input === null) throw new Error("no file input");
      await host.user.upload(input, new File([JSON.stringify(file)], "labels.json"));
      const editor = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: words.editor });
      await waitFor(() => {
        expect(editor().value).toContain("好");
      });

      await host.user.click(screen.getByRole("button", { name: words.save }));

      const written = JSON.parse(editor().value) as typeof file;
      expect(written.outputs.map((output) => output.config.allow_bypass)).toEqual([false, true]);
      // The second type came after the panels were drawn, so its panel is closed.
      await host.user.click(screen.getByRole("button", { name: /^2\. / }));
      const [single, entity] = screen
        .getAllByRole("switch")
        .filter((toggle) => /Bypass/.test(toggle.closest("label")?.textContent ?? ""));
      expect(single).not.toBeChecked();
      expect(entity).toBeChecked();
      expect(screen.getByDisplayValue("人")).toBeInTheDocument();
      expect(host.notices.at(-1)).toEqual({
        variant: "warning",
        message: words.saved,
        description: said,
        placement: "bottom-end",
      });
      expect(host.notices.filter((notice) => notice.description !== undefined)).toHaveLength(1);
      expect(screen.getByRole("button", { name: words.next })).toBeEnabled();
    },
  );
});
