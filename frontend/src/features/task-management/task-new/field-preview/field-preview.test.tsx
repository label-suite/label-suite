/**
 * The field preview: the record source row, the table with its type badges,
 * role selects and role feedback, and the Input count line below it
 * (ui-design §欄位預覽區; spec task-creation 「資料列來源」「欄位預覽」
 * 「欄位用途與缺值回饋」「欄位用途的重設與依來源保存」「自動猜測只指定輸入」).
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { i18n } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { plainClasses } from "@/test/plain-classes";

import { summarizeRecords } from "../dataset/field-profile";
import { finishAll } from "../dataset/worker-stand-in.test-helper";
import { completeSource, type DatasetDraft } from "../dataset-draft";
import { BLANK_DRAFT } from "../draft-transitions";
import { OPTIONS_ZH, optionsHandler } from "../task-new-fixtures.test-helper";
import { renderTaskNewHost } from "../task-new-host.test-helper";
import {
  addDatasetFiles,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setTaskName,
} from "../task-new-draft-store";
import { FieldPreview, type FieldPreviewProps } from "./field-preview";
import { jsonFile, renderStepOne, sample } from "./render-step-one.test-helper";

function roleSelect(column: string): HTMLSelectElement {
  const select = screen.getByRole("combobox", { name: `角色：${column}` });
  if (!(select instanceof HTMLSelectElement)) throw new Error("not a select");
  return select;
}

function feedback(column: string): string | null {
  const header = roleSelect(column).closest("th");
  return header?.querySelector('[data-testid="field-role-feedback"]')?.textContent ?? null;
}

function sourceSelect(): HTMLElement {
  return screen.getByRole("combobox", { name: "資料列來源" });
}

/** `count` records with `text`, where the rows in `missing` (1-based) have none. */
function textRows(count: number, missing: number[], extra: Record<string, unknown> = {}) {
  return Array.from({ length: count }, (_, index) =>
    missing.includes(index + 1) ? { ...extra } : { text: `t${String(index)}`, ...extra },
  );
}

describe("record source", () => {
  it("[03-02-S15] says no records were found and draws no table", async () => {
    const { upload } = renderStepOne();

    await upload(sample("noRecords"));

    expect(screen.getByText("找不到資料列：JSON 中沒有可辨識的物件陣列")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("[03-02-S16] offers both candidate arrays with their counts", async () => {
    const { upload } = renderStepOne();

    await upload(sample("nestedTwoSources"));

    expect(sourceSelect()).toBeEnabled();
    expect(
      within(sourceSelect())
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["train · 3 筆", "test · 2 筆"]);
    expect(screen.getByText("偵測到 2 個候選陣列")).toBeInTheDocument();
  });

  it("[03-02-S17] disables the select when there is one candidate", async () => {
    const { upload } = renderStepOne();

    await upload(sample("array"));

    expect(sourceSelect()).toBeDisabled();
    expect(within(sourceSelect()).getByRole("option")).toHaveTextContent("$ · 5 筆");
    expect(screen.queryByText(/候選陣列/)).toBeNull();
  });

  it("換來源後取不出紀錄的檔案被指名, and the line goes when every file has records", async () => {
    const { user, upload, settle } = renderStepOne();
    await upload(sample("nestedTwoSources", "a.json"));
    await upload(jsonFile("b.json", { train: [{ id: 9, text: "x", label: "y" }] }));

    await user.selectOptions(sourceSelect(), "test · 2 筆");
    await settle();

    expect(
      screen.getByText("「b.json」在資料列來源「test」下取不出紀錄，這個檔案的資料不算進總筆數"),
    ).toBeInTheDocument();
    expect(screen.getByText(/共 2 筆資料/)).toBeInTheDocument();
    await user.selectOptions(sourceSelect(), "train · 4 筆");
    await settle();
    expect(screen.queryByText(/取不出紀錄/)).toBeNull();
  });

  it("[03-02-S37] keeps each source's roles and restores them", async () => {
    const { user, upload, settle } = renderStepOne();
    await upload(sample("nestedTwoSources"));

    await user.selectOptions(roleSelect("label"), "evidence");
    await user.selectOptions(sourceSelect(), "test · 2 筆");
    await settle();
    expect(roleSelect("label")).toHaveValue("unused");
    await user.selectOptions(roleSelect("id"), "input");
    await user.selectOptions(sourceSelect(), "train · 3 筆");
    await settle();

    expect(roleSelect("label")).toHaveValue("evidence");
    await user.selectOptions(sourceSelect(), "test · 2 筆");
    await settle();
    expect(roleSelect("id")).toHaveValue("input");
  });
});

describe("table", () => {
  it("[03-02-S19] appears by itself with the first 2 rows and the total", async () => {
    const { upload } = renderStepOne();

    await upload(sample("array"));

    expect(screen.getByText("欄位預覽・指定欄位角色")).toBeInTheDocument();
    expect(screen.getByText(/共 5 筆資料/)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.firstChild?.textContent),
    ).toEqual(["id", "text", "label", "meta"]);
  });

  it("[03-02-S20] makes a key only the 4th record has a column, missing elsewhere", async () => {
    const { user, upload } = renderStepOne();
    await upload(
      jsonFile("n.json", [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d", note: "n" }]),
    );

    await user.selectOptions(roleSelect("note"), "evidence");

    expect(feedback("note")).toContain("3/4 筆缺值");
  });

  it("[03-02-S32] shows 混合 for a string-or-number column", async () => {
    const { upload } = renderStepOne();

    await upload(sample("mixedType"));

    expect(
      within(roleSelect("value").closest("th") ?? document.body).getByText("混合"),
    ).toBeInTheDocument();
  });

  it("summarises arrays and objects in the cells, with the raw value on hover", async () => {
    const { upload } = renderStepOne();

    await upload(sample("array"));

    const cell = screen.getAllByText("{source}")[0];
    expect(cell).toHaveAttribute("title", JSON.stringify({ source: "sample" }));
  });

  it("欄位預覽放得下一句話: a cell is up to 320px wide, then it is cut", async () => {
    const { upload } = renderStepOne();

    await upload(sample("array"));

    for (const cell of screen.getAllByRole("cell")) {
      expect(plainClasses(cell, /^max-w-/)).toEqual(["max-w-80"]);
      expect(cell).toHaveClass("truncate");
    }
  });

  it("cuts a long cell's hover at 600 characters, marks the cut and points to the preview", async () => {
    const { upload } = renderStepOne();
    const long = "長".repeat(700);

    await upload(jsonFile("long.json", [{ text: long }, { text: "b" }]));

    const cell = screen.getByRole("cell", { name: new RegExp(`^${"長".repeat(20)}`) });
    expect(cell).toHaveAttribute("title", `${"長".repeat(600)}…\n完整內容請開預覽`);
  });

  it("[03-02-S21][03-02-S22] guesses text as Input and leaves answer-like columns not used", async () => {
    const { upload } = renderStepOne();

    await upload(sample("cues"));

    expect(roleSelect("text")).toHaveValue("input");
    for (const column of ["gold_label", "answer", "gold_entities"]) {
      expect(roleSelect(column)).toHaveValue("unused");
    }
    expect(roleSelect("content")).toHaveValue("unused");
  });

  it("[03-02-S23] keeps a hand-made Evidence when the input type is chosen", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("cues"));
    await user.selectOptions(roleSelect("context"), "evidence");

    act(() => {
      setInputTypeKey("item_pair");
    });

    expect(roleSelect("context")).toHaveValue("evidence");
    expect(roleSelect("content")).toHaveValue("input");
  });

  it("[03-02-S33][03-02-S34] guesses one of text and content, before or with 單一項目", async () => {
    const { upload } = renderStepOne();
    await upload(
      jsonFile("tc.json", [
        { text: "a", content: "b" },
        { text: "c", content: "d" },
      ]),
    );
    expect([roleSelect("text").value, roleSelect("content").value]).toEqual(["input", "unused"]);

    act(() => {
      setInputTypeKey("single_item");
    });

    expect([roleSelect("text").value, roleSelect("content").value]).toEqual(["input", "unused"]);
  });

  it("[03-02-S36] resets the roles when the dataset is uploaded again", async () => {
    const { user, upload } = renderStepOne();
    await upload(sample("array"));
    await user.selectOptions(roleSelect("label"), "output");
    await user.selectOptions(roleSelect("meta"), "evidence");

    await user.click(screen.getByRole("button", { name: "移除檔案" }));
    expect(screen.queryByRole("table")).toBeNull();
    await upload(sample("array"));

    expect([roleSelect("label").value, roleSelect("meta").value, roleSelect("text").value]).toEqual(
      ["unused", "unused", "input"],
    );
  });
});

describe("role feedback", () => {
  it("[03-02-S26] lists 3/10 missing by row number for an Input", async () => {
    const { upload } = renderStepOne();

    await upload(jsonFile("m.json", textRows(10, [2, 5, 9])));

    expect(feedback("text")).toBe("3/10 筆缺值如：#2、#5、#9");
  });

  it("lists only the first three refs, with an ellipsis and all of them on hover", async () => {
    const { upload } = renderStepOne();

    await upload(jsonFile("m.json", textRows(10, [1, 2, 3, 4])));

    const note = screen.getByTestId("field-role-feedback");
    expect(note).toHaveTextContent("如：#1、#2、#3…");
    expect(within(note).getByText("如：#1、#2、#3…")).toHaveAttribute("title", "#1、#2、#3、#4");
  });

  it("[03-02-S27] confirms an Evidence column with every value present", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("e.json", textRows(10, [], { context: "c" })));

    await user.selectOptions(roleSelect("context"), "evidence");

    expect(feedback("context")).toBe("全部 10 筆有值");
  });

  it("[03-02-S28] reports an Evidence column with 2 of 10 missing", async () => {
    const { user, upload } = renderStepOne();
    const rows = textRows(10, []).map((row, index) => (index < 2 ? row : { ...row, context: "c" }));
    await upload(jsonFile("e.json", rows));

    await user.selectOptions(roleSelect("context"), "evidence");

    expect(feedback("context")).toBe("2/10 筆缺值如：#1、#2");
  });

  describe("an Output column", () => {
    const SAID = {
      "zh-TW": {
        coverage: (p: number, t: number) => `${String(p)}/${String(t)} 筆有預標記`,
        gap: (n: number) => `有 ${String(n)} 筆沒有值，所以這一欄不會用來預填。`,
        missing: "3/100 筆缺值如：#1、#2、#3",
        role: "角色：answer",
        next: "下一步",
      },
      en: {
        coverage: (p: number, t: number) => `${String(p)}/${String(t)} rows pre-annotated`,
        gap: (n: number) =>
          `Records without a value: ${String(n)}. This column will not be used to prefill answers.`,
        missing: "3/100 rows emptye.g. #1, #2, #3",
        role: "Role for: answer",
        next: "Next",
      },
    };
    type Language = keyof typeof SAID;
    const LANGUAGES: Language[] = ["zh-TW", "en"];

    afterEach(async () => {
      await i18n.changeLanguage("zh-TW");
    });

    /** Step one of the page with everything else filled in, and `answer` in each record. */
    async function renderReady(language: Language, answers: readonly unknown[]) {
      await i18n.changeLanguage(language);
      server.use(optionsHandler());
      const host = await renderTaskNewHost();
      const records = answers.map((answer, index) => ({
        text: `t${String(index)}`,
        ...(answer === undefined ? {} : { answer }),
      }));
      await act(async () => {
        setTaskName("任務");
        addDatasetFiles([jsonFile("a.json", records)]);
        await finishAll(host.standIns);
        setCategoryKeys(["classification"]);
        setOutputTypeKeys(["multi_label"]);
        setInputTypeKey("single_item");
      });
      const words = SAID[language];
      const select = screen.getByRole("combobox", { name: words.role });
      return {
        words,
        choose: (role: string) => host.user.selectOptions(select, role),
        lines: () =>
          [
            ...(select
              .closest("th")
              ?.querySelectorAll('[data-testid="field-role-feedback"] span') ?? []),
          ]
            .filter((line) => line.children.length === 0)
            .map((line) => line.textContent),
        note: () =>
          select.closest("th")?.querySelector('[data-testid="field-role-feedback"]')?.textContent ??
          null,
        next: () => screen.getByRole("button", { name: words.next }),
      };
    }
    const filled = (count: number) => Array.from({ length: count }, () => ["x"]);
    const empty = (count: number) => Array.from({ length: count }, () => []);

    it.each(LANGUAGES)(
      "[03-02-S29] shows its coverage, and that it will not prefill when a record has no value, in %s",
      async (language) => {
        const { words, choose, lines, next } = await renderReady(language, [
          ...filled(10),
          ...Array.from({ length: 10 }, () => undefined),
        ]);

        await choose("output");

        expect(lines()).toEqual([words.coverage(10, 20), words.gap(10)]);
        expect(next()).toBeEnabled();
      },
    );

    it.each(
      LANGUAGES.flatMap((language) => [
        [language, "3 of 100 are empty lists", [...empty(3), ...filled(97)], 100, 0] as const,
        [language, "all 100 are empty lists", empty(100), 100, 0] as const,
        [
          language,
          "3 are empty lists and 2 have no value",
          [...empty(3), null, " ", ...filled(95)],
          98,
          2,
        ] as const,
      ]),
    )(
      "[03-02-S276] counts an empty list as a value, in %s: %s",
      async (language, _name, answers, covered, gap) => {
        const { words, choose, lines } = await renderReady(language, answers);

        await choose("output");

        expect(lines()).toEqual([
          words.coverage(covered, 100),
          ...(gap === 0 ? [] : [words.gap(gap)]),
        ]);
      },
    );

    it("[03-02-S277] counts the empty lists again when the role changes, both ways", async () => {
      const { words, choose, note, next } = await renderReady("zh-TW", [
        ...empty(3),
        ...filled(97),
      ]);

      await choose("evidence");
      expect(note()).toBe(words.missing);
      expect(next()).toBeDisabled();

      await choose("output");
      expect(note()).toBe(words.coverage(100, 100));
      expect(next()).toBeEnabled();

      await choose("evidence");
      expect(note()).toBe(words.missing);
      expect(next()).toBeDisabled();
    });

    it("其他用途沒有那一句: neither an Input, an Evidence nor a column not used", async () => {
      const { choose, note } = await renderReady("zh-TW", [null, ...filled(3)]);

      for (const role of ["input", "evidence"]) {
        await choose(role);
        expect(note()).toBe("1/4 筆缺值如：#1");
      }
      await choose("unused");
      expect(note()).toBeNull();
    });
  });

  it.each([0, false])("[03-02-S30] confirms an Input whose values are all %s", async (value) => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("z.json", [{ v: value }, { v: value }]));

    await user.selectOptions(roleSelect("v"), "input");

    expect(feedback("v")).toBe("全部 2 筆有值");
  });

  it("[03-02-S31] reports an Input of empty arrays as missing", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("a.json", [{ v: [] }, { v: [] }]));

    await user.selectOptions(roleSelect("v"), "input");

    expect(feedback("v")).toBe("2/2 筆缺值如：#1、#2");
  });

  it("[03-02-S35] clears the error at once when the column becomes not used", async () => {
    const { user, upload } = renderStepOne();
    await upload(jsonFile("m.json", textRows(4, [2])));
    expect(feedback("text")).toContain("1/4 筆缺值");

    await user.selectOptions(roleSelect("text"), "unused");

    expect(feedback("text")).toBeNull();
  });
});

describe("Input count", () => {
  it("[03-02-S24] asks for 1 Input field under 單一項目 when 2 are set", async () => {
    const { user, upload } = renderStepOne();
    await upload(
      jsonFile("tc.json", [
        { text: "a", body: "b" },
        { text: "c", body: "d" },
      ]),
    );
    act(() => {
      setInputTypeKey("single_item");
    });

    await user.selectOptions(roleSelect("body"), "input");

    expect(
      screen.getByText("輸入類型是「單一項目」，請恰好指定 1 個輸入欄位（目前 2 個）"),
    ).toBeInTheDocument();
  });

  it("[03-02-S25] asks for 2 Input fields under 項目對 when 1 is set", async () => {
    const { upload } = renderStepOne();
    await upload(sample("twoRecords"));

    act(() => {
      setInputTypeKey("item_pair");
    });

    expect(
      screen.getByText("輸入類型是「項目對」，請恰好指定 2 個輸入欄位（目前 1 個）"),
    ).toBeInTheDocument();
  });
});

describe("given its data and actions by the page", () => {
  /** A draft whose two records are imported: no file of this browser. */
  function importedDraft(): DatasetDraft {
    const summary = summarizeRecords([
      { id: "1", text: "一" },
      { id: "2", text: "二" },
    ]);
    if (summary === null) throw new Error("no summary");
    const { inputTypeKey, ...blank } = BLANK_DRAFT;
    const imported = { path: ["rows"], files: [], summary, partial: new Set<string>() };
    return completeSource({ ...blank, inputTypeKey, sourcePath: ["rows"], imported }, OPTIONS_ZH);
  }

  function renderWith(props: Partial<FieldPreviewProps> = {}) {
    const actions = {
      onSourceChange: vi.fn(),
      onListTitleChange: vi.fn(),
      onRoleChange: vi.fn(),
      onDialogueEnabledChange: vi.fn(),
      onDialogueFieldChange: vi.fn(),
    };
    render(
      <FieldPreview
        draft={importedDraft()}
        options={OPTIONS_ZH}
        actions={actions}
        messages={{ recordSource: null, inputCount: [] }}
        showFeedback
        {...props}
      />,
    );
    return { actions, user: userEvent.setup() };
  }

  it("來源不能換: the source is disabled and described by why, the list title is not", () => {
    renderWith({ sourceNote: "要換資料列來源，請先移除已匯入的檔案。" });

    expect(sourceSelect()).toBeDisabled();
    expect(sourceSelect()).toHaveAccessibleDescription("要換資料列來源，請先移除已匯入的檔案。");
    expect(within(sourceSelect()).getByRole("option")).toHaveTextContent("rows · 2 筆");
    expect(screen.getByTestId("list-title-field-select")).toBeEnabled();
  });

  it("hands every choice to the page and draws the page's messages", async () => {
    const { actions, user } = renderWith({
      messages: { recordSource: "來源的說明", inputCount: ["數量的說明"] },
      firstRoleId: "first-role",
    });

    await user.selectOptions(roleSelect("id"), "evidence");
    await user.selectOptions(screen.getByTestId("list-title-field-select"), "text");

    expect(actions.onRoleChange).toHaveBeenCalledWith("id", "evidence");
    expect(actions.onListTitleChange).toHaveBeenCalledWith("text");
    expect(screen.getByText("來源的說明")).toBeInTheDocument();
    expect(screen.getByText("數量的說明")).toBeInTheDocument();
    expect(document.getElementById("first-role")).toBe(roleSelect("id"));
  });
});
