/**
 * The label settings in edit (ui-design §元件樹 LabelSettingsEditor, §版面與控制項
 * 對照「標記設定（編輯）」; spec task-settings 「標記設定的編輯與新增任務第二步同構
 * 且只有一個送出入口」「標記預覽用第一筆真實資料且不取輸出欄位」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";
import { i18n } from "@/lib/i18n";

import {
  dragSelect,
  itemTitles,
  pairText,
} from "../../../task-new/label-config/preview/span-previews.test-helper";
import { taskConfigCatalog } from "../../../task-new/label-config/validate-task-config";
import { OPTIONS_EN, OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { LabelSettingsEditor, type LabelEdit } from "./label-settings-editor";
import { labelConfigText, labelValuesOf } from "./label-settings-form";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);

const PAIR = settingsData({
  categories: ["classification"],
  inputType: "item_pair",
  outputTypes: ["single_label"],
  fieldRoles: { question: "input", reply: "input", answer_gold: "output" },
  config: {
    input_type: "item_pair",
    item_names: ["問題", "回覆"],
    outputs: [
      {
        type: "single_label",
        config: { label_options: [{ name: "相關", color: "#10B981" }], allow_bypass: true },
      },
    ],
  },
});

function editOf(detail: TaskSettingsDetailData): LabelEdit {
  const values = labelValuesOf(detail, CATALOG);
  return {
    section: "labeling",
    revision: detail.revision,
    base: values,
    draft: values,
    editor: {
      format: "yaml",
      text: labelConfigText(values, detail, CATALOG, "yaml"),
      status: "synced",
      loadedFileName: null,
    },
    fileName: null,
    outcome: null,
  };
}

function Harness({
  detail,
  onEdit,
  options = OPTIONS_ZH,
  notify = vi.fn(),
}: {
  detail: TaskSettingsDetailData;
  onEdit: (edit: LabelEdit) => void;
  options?: TaskCreationOptionsData;
  notify?: (notice: ToastNotice) => void;
}) {
  const [edit, setEdit] = useState(() => editOf(detail));
  return (
    <LabelSettingsEditor
      detail={detail}
      options={options}
      edit={edit}
      saving={false}
      preview={{ kind: "sample", reason: "none", retry: vi.fn() }}
      notify={notify}
      onChange={(next) => {
        onEdit(next);
        setEdit(next);
      }}
    />
  );
}

function renderEditor(detail: TaskSettingsDetailData = settingsData()) {
  const onEdit = vi.fn<(edit: LabelEdit) => void>();
  render(<Harness detail={detail} onEdit={onEdit} />);
  return { onEdit, user: userEvent.setup() };
}

const RELATION = settingsData({
  categories: ["sequence"],
  inputType: "single_item",
  outputTypes: ["relation_identification"],
  fieldRoles: { text: "input" },
  config: {
    input_type: "single_item",
    outputs: [
      { type: "relation_identification", config: { relation_types: [], allow_bypass: true } },
    ],
  },
});

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
});

describe("LabelSettingsEditor", () => {
  it("puts the settings and the preview side by side above 1100px, the tools below", () => {
    renderEditor();

    expect(screen.getByTestId("label-config-workspace")).toHaveAttribute("data-layout", "columns");
    expect(screen.getByTestId("settings-config-tools")).toBeInTheDocument();
  });

  it("寬度 768 時設定與預覽上下排", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderEditor();

    expect(screen.getByTestId("label-config-workspace")).toHaveAttribute("data-layout", "stacked");
  });

  it("沒有資料集時用範例文本: under its note, no output column's name", () => {
    renderEditor(PAIR);

    expect(screen.getByText("這個任務還沒有資料集，先用範例文本預覽。")).toBeInTheDocument();
    expect(screen.getAllByText(/這是一段範例文本，請依目前設定完成標記。/).length).toBeGreaterThan(
      0,
    );
    expect(document.body.textContent).not.toContain("answer_gold");
  });

  it("項目對任務有名稱設定卡 with the stored names", () => {
    render(<Harness detail={PAIR} onEdit={vi.fn()} />);

    expect(screen.getByTestId("item-pair-label-input-1")).toHaveValue("問題");
    expect(screen.getByTestId("item-pair-label-input-2")).toHaveValue("回覆");
  });

  it("follows a change on the left in the text while it is applied", async () => {
    const { onEdit, user } = renderEditor(PAIR);

    await user.type(screen.getByTestId("item-pair-label-input-2"), "內容");

    expect(onEdit.mock.lastCall?.[0].draft.itemNames).toEqual(["問題", "回覆內容"]);
    const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "YAML / JSON 設定" });
    expect(text.value).toContain("回覆內容");
  });

  it("points to Task basics, not step one, when relations have no entity source chosen", () => {
    render(<Harness detail={RELATION} onEdit={vi.fn()} />);

    expect(
      screen.getByText(
        "關係識別需要資料集裡已有實體才能建立關係。若要自己標出實體，請在基本資料同時選擇「實體辨識」。",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/回到第一步/)).toBeNull();
  });

  it("lets a deep label tree row wrap so its name never shrinks to nothing", () => {
    const tree = settingsData({
      categories: ["classification"],
      outputTypes: ["multi_label"],
      config: {
        input_type: "single_item",
        outputs: [
          {
            type: "multi_label",
            config: {
              label_options: [{ id: "emotion", name: "情緒", color: null, children: [] }],
              max_selections: 0,
              allow_bypass: true,
            },
          },
        ],
      },
    });
    render(<Harness detail={tree} onEdit={vi.fn()} />);

    const [name] = screen.getAllByTestId("taxonomy-node-name-input");
    const [id] = screen.getAllByTestId("taxonomy-node-id-input");
    const row = name?.closest("[data-testid='taxonomy-treeitem'] > div");
    expect(row).toHaveClass("flex-wrap");
    expect(name?.parentElement).toHaveClass("min-w-28");
    expect(id?.parentElement).not.toBe(row);
  });
});

describe("LabelSettingsEditor: the switch for 無法判定", () => {
  const STORED = settingsData({
    categories: ["sequence"],
    outputTypes: ["entity_recognition"],
    fieldRoles: { text: "input" },
    config: {
      input_type: "single_item",
      outputs: [
        {
          type: "entity_recognition",
          config: {
            entities: [{ name: "PER", color: "#6366F1" }],
            snap_unit: "character",
            allow_bypass: true,
          },
        },
      ],
    },
  });
  const bypassSwitch = () => screen.getByRole("switch", { name: /Bypass/ });
  const LANGUAGES = [
    [
      "zh-TW" as const,
      OPTIONS_ZH,
      "這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。",
      "「實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。",
      { editor: "YAML / JSON 設定", apply: "套用", applied: "已套用至 Visual，請按儲存送出" },
    ],
    [
      "en" as const,
      OPTIONS_EN,
      "Always allowed for this output type: a text may have nothing to mark, and annotators still need a way to submit.",
      '"Unable to determine (Bypass)" is always allowed for Entity Recognition, so the setting that turns it off was not applied.',
      {
        editor: "YAML / JSON config",
        apply: "Apply",
        applied: "Applied to Visual. Click Save to submit.",
      },
    ],
  ] as const;

  async function renderIn(language: "zh-TW" | "en", options: TaskCreationOptionsData) {
    await i18n.changeLanguage(language);
    const onEdit = vi.fn<(edit: LabelEdit) => void>();
    const notify = vi.fn<(notice: ToastNotice) => void>();
    render(<Harness detail={STORED} onEdit={onEdit} options={options} notify={notify} />);
    return { onEdit, notify, user: userEvent.setup() };
  }

  afterEach(async () => {
    await i18n.changeLanguage("zh-TW");
  });

  it.each(LANGUAGES)(
    "[03-03-S391] cannot be turned off, and says why, in %s",
    async (language, options, why) => {
      const { onEdit, user } = await renderIn(language, options);
      const toggle = bypassSwitch();

      await user.click(toggle);
      toggle.focus();
      await user.keyboard(" {Enter}");

      expect(toggle).toBeChecked();
      expect(toggle).toHaveAttribute("aria-disabled", "true");
      expect(toggle).toHaveAccessibleDescription(expect.stringContaining(why) as string);
      expect(screen.getByRole("button", { name: /^(無法判定|Unable to determine)/ })).toBeVisible();
      expect(onEdit).not.toHaveBeenCalled();
    },
  );

  it.each(LANGUAGES)(
    "[03-03-S392] stays on after 套用 of a text that turns it off, in %s",
    async (language, options, _why, said, words) => {
      const { onEdit, notify, user } = await renderIn(language, options);
      const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: words.editor });
      const off = box()
        .value.replace("allow_bypass: true", "allow_bypass: false")
        .replace("name: PER", "name: PERSON");
      await user.clear(box());
      await user.click(box());
      await user.paste(off);

      await user.click(screen.getByRole("button", { name: words.apply }));

      expect(bypassSwitch()).toBeChecked();
      expect(screen.getAllByDisplayValue("PERSON").length).toBeGreaterThan(0);
      expect(box().value).toContain("allow_bypass: true");
      expect(notify).toHaveBeenCalledExactlyOnceWith({
        variant: "warning",
        message: words.applied,
        description: said,
        placement: "bottom-end",
      });
      expect(onEdit.mock.lastCall?.[0].editor.status).toBe("synced");
      expect(screen.queryByTestId("step-two-blocker")).toBeNull();
    },
  );
});

describe("LabelSettingsEditor: a step larger than its range", () => {
  // The save refuses such a draft, so a stand-in answer holds the stored settings.
  const STORED = settingsData({
    categories: ["scoring"],
    outputTypes: ["single_dimension"],
    config: {
      input_type: "single_item",
      outputs: [
        {
          type: "single_dimension",
          config: { dimension_name: "流暢度", min: 1, max: 6, step: 7, allow_bypass: true },
        },
      ],
    },
  });
  const sentence = "「流暢度」的間距不能大於最大值與最小值的差（5）";
  const step = () => screen.getByRole("spinbutton", { name: "間距" });

  it("已存的草稿間距過大，一打開就顯示錯誤, in both places, until it is repaired", async () => {
    const { user } = renderEditor(STORED);

    expect(screen.getByTestId("settings-field-error")).toHaveTextContent(sentence);
    expect(screen.getByTestId("step-two-blocker")).toHaveTextContent(`1. 單維度：${sentence}`);
    expect(step()).toHaveAccessibleDescription(sentence);

    await user.clear(step());
    await user.type(step(), "5");

    expect(screen.queryByTestId("settings-field-error")).toBeNull();
    expect(screen.queryByTestId("step-two-blocker")).toBeNull();
  });
});

describe("LabelSettingsEditor: a step still wrong when the maximum is typed as infinity", () => {
  const STORED = settingsData({
    categories: ["scoring"],
    outputTypes: ["single_dimension"],
    config: {
      input_type: "single_item",
      outputs: [
        {
          type: "single_dimension",
          config: { dimension_name: "流暢度", min: 1, max: 6, step: 7, allow_bypass: true },
        },
      ],
    },
  });

  it("keeps the page and its error line instead of throwing", async () => {
    const { user } = renderEditor(STORED);
    const box = () =>
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: "YAML / JSON 設定" });
    const typed = box().value;
    await user.clear(box());
    await user.click(box());
    await user.paste(typed);
    await user.click(screen.getByRole("button", { name: "套用" }));
    expect(await screen.findByTestId("config-error")).toHaveTextContent(
      "間距不能大於最大值與最小值的差（5）",
    );

    await user.clear(box());
    await user.click(box());
    await user.paste(typed.replace("max: 6", "max: .inf"));

    expect(box().value).toContain("max: .inf");
    expect(screen.getByTestId("config-error")).toBeVisible();
  });
});

describe("LabelSettingsEditor: an item pair's span previews", () => {
  const SAMPLE = "台積電董事長魏哲家今天出席台北產業論壇";
  const ENTITY = {
    type: "entity_recognition",
    config: {
      entities: [{ name: "ORG", color: "#10B981" }],
      snap_unit: "character",
      allow_bypass: true,
    },
  };
  const RELATIONS = {
    type: "relation_identification",
    config: { relation_types: [], allow_bypass: true },
  };
  /** A stored task of `outputs`; an item pair named 問句 and 答句 unless said otherwise. */
  function taskOf(outputs: { type: string; config: object }[], inputType = "item_pair") {
    const pair = inputType === "item_pair";
    return settingsData({
      categories: ["sequence"],
      inputType,
      outputTypes: outputs.map((output) => output.type),
      fieldRoles: pair ? { question: "input", reply: "input" } : { text: "input" },
      config: {
        input_type: inputType,
        ...(pair ? { item_names: ["問句", "答句"] } : {}),
        outputs,
      },
    });
  }
  const unified = () => screen.getByRole("region", { name: "整合預覽" });

  it("項目對任務的預覽畫兩塊: the sample in both, under the stored names, with no error list", () => {
    renderEditor(taskOf([ENTITY, RELATIONS]));

    expect(within(unified()).getAllByTestId("preview-segment")).toHaveLength(2);
    expect(itemTitles()).toEqual(["問句", "答句"]);
    expect([pairText(0).textContent, pairText(1).textContent]).toEqual([SAMPLE, SAMPLE]);
    expect(screen.queryByTestId("prefill-error-list")).toBeNull();
  });

  it("marks the second text, listed with its name and position, which a rename follows", async () => {
    const { user } = renderEditor(taskOf([ENTITY, RELATIONS]));
    const rows = () =>
      within(unified())
        .getAllByRole("listitem")
        .map((row) => row.textContent);

    dragSelect(pairText(1), 0, 3);
    await user.click(within(unified()).getByRole("button", { name: "ORG" }));
    expect(rows()).toEqual(["ORG台積電答句(0, 3)刪除"]);
    expect(within(pairText(0)).queryByTestId("sequence-span")).toBeNull();

    const name = screen.getByTestId("item-pair-label-input-2");
    await user.clear(name);
    await user.type(name, "回答");

    expect(itemTitles()).toEqual(["問句", "回答"]);
    expect(rows()).toEqual(["ORG台積電回答(0, 3)刪除"]);
  });

  it("uses relation identification's own sample in both texts when it is used alone", () => {
    renderEditor(taskOf([RELATIONS]));

    for (const index of [0, 1])
      expect(pairText(index).textContent).toBe("這是一段範例文本，請依目前設定完成標記。");
  });

  it("單一項目仍是一塊, without a small title", () => {
    renderEditor(taskOf([ENTITY, RELATIONS], "single_item"));

    expect(within(unified()).getAllByText(SAMPLE)).toHaveLength(1);
    expect(screen.queryByTestId("preview-segment")).toBeNull();
    expect(itemTitles()).toEqual([]);
  });
});
