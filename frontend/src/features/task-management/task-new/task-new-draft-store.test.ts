/**
 * The New Task draft store (task-new-basics design D4; ui-design §狀態管理;
 * spec task-creation 「欄位用途的重設與依來源保存」「自動猜測只指定輸入」
 * 「對話串欄位」). Files are read by a synchronous Worker stand-in that runs
 * the same per-file checks on the sample bytes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  TaskCreationOptionsData,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";

import { datasetSample, toFile, type CaseName } from "./dataset/dataset-samples.test-helper";
import type { DatasetWorkerPort, DatasetWorkerRequest } from "./dataset/dataset-worker-client";
import { analyzeDatasetBytes, previewDatasetPage } from "./dataset/analyze-dataset";
import { scanPrefillBytes } from "./dataset/prefill-scan";
import { decodeDatasetText } from "./dataset/record-source";
import type { FieldRole } from "./field-role";
import { stepTwoModel } from "./label-config/draft-preview";
import { OPTIONS_EN, OPTIONS_ZH } from "./task-new-fixtures.test-helper";
import { beginCreateAttempt, getCreateAttempt } from "./create/create-attempt-store";
import { getTaskNewSnapshot } from "./draft-later-steps";
import { TAB_ID_KEY, createDraftPersistence } from "./draft-persistence";
import { setDraftPersistence } from "./draft-persistence-browser";
import { channelHub, memoryDatabase, tabDeps } from "./draft-persistence.test-helper";
import {
  addGuidelineFiles,
  getGuidelinesState,
  setForceDisplay,
  setGuidelineText,
} from "./guidelines/task-new-guidelines-store";
import {
  getStartupState,
  setIsolationEnabled,
  setSamplingRaw,
} from "./startup/task-new-startup-store";
import {
  addDatasetFiles,
  clearTaskNewDraft,
  closeDatasetPreview,
  loadMoreDatasetPreview,
  openDatasetPreview,
  editConfigText,
  loadConfigText,
  saveConfigText,
  setConfigFormat,
  setItemName,
  currentRoles,
  getTaskNewDraft,
  isTaskNewDirty,
  removeDatasetFile,
  resetTaskNewDraft,
  selectListTitle,
  setCategoryKeys,
  setDialogueEnabled,
  setFieldRole,
  setInputTypeKey,
  setOutputSetting,
  setOutputTypeKeys,
  setRecordSource,
  setStep,
  setTaskName,
  setTaskNewOptions,
  subscribeTaskNewDraft,
  taskNewStoreInternals,
} from "./task-new-draft-store";

/** A stand-in declaration; the first step reads only the key and name. */
const SETTINGS: TaskOutputSettings = {
  preview: "single_choice",
  rendersInput: false,
  rendersEvidence: false,
  showsPreviewTitle: true,
  previewOrder: 1,
  fields: [
    {
      key: "allow_bypass",
      kind: "boolean",
      label: "B",
      required: false,
      hint: null,
      default: true,
      alwaysOn: false,
    },
  ],
  rejectedKeys: [],
  retiredKeys: [],
  template: null,
  prefill: null,
  entitySource: null,
};

const OPTIONS: TaskCreationOptionsData = {
  categories: [
    {
      key: "cat_a",
      name: "甲類",
      selection: "single",
      dryRunSampleRatio: 0.12,
      outputTypes: [
        { key: "out_a1", name: "甲一", settings: SETTINGS, agreementMetric: null },
        { key: "out_a2", name: "甲二", settings: SETTINGS, agreementMetric: null },
      ],
    },
    {
      key: "cat_b",
      name: "乙類",
      selection: "multiple",
      dryRunSampleRatio: 0.18,
      outputTypes: [{ key: "out_b1", name: "乙一", settings: SETTINGS, agreementMetric: null }],
    },
  ],
  inputTypes: [
    { key: "one", name: "單一甲", inputFieldCount: 1, itemNameFallbacks: null },
    { key: "two", name: "成對乙", inputFieldCount: 2, itemNameFallbacks: ["甲", "乙"] },
  ],
  autoInputGuess: {
    cues: ["text", "content", "sentence", "passage", "document", "body", "context"],
    limitWithoutInputType: 1,
  },
  limits: {
    taskNameMaxLength: 100,
    datasetFileMaxBytes: 1_000_000,
    datasetMinRecords: 2,
    configFileMaxBytes: 1_048_576,
    itemNameMaxLength: 100,
    prefillDistinctValuesMax: 500,
    guidelineTextMaxLength: 10_000,
    guidelineAttachmentsMaxCount: 10,
    guidelineAttachmentMaxBytes: 20_971_520,
    datasetFilesMaxCount: 10,
    datasetTotalMaxBytes: 419_430_400,
    datasetMaxRecords: 200_000,
    datasetRecordMaxBytes: 1_048_576,
    datasetMaxColumns: 1_000,
    reviewBasisMaxLength: 500,
  },
};

/** The bytes each uploaded File stands for. */
const contents = new Map<File, Uint8Array>();
/** Every Worker stand-in created, in order. */
let workers: { terminated: boolean }[] = [];
/** When false, the stand-in never answers, so a file stays reading. */
let answering = true;
/** Every request a stand-in was sent, in order. */
let requests: DatasetWorkerRequest[] = [];
/** When set, preview answers wait here until released, like a real Worker's. */
let heldAnswers: (() => void)[] | null = null;

function releaseAnswers(): void {
  const waiting = heldAnswers ?? [];
  heldAnswers = null;
  for (const answer of waiting) answer();
}

function fakeWorker(): DatasetWorkerPort {
  const state = { terminated: false };
  workers.push(state);
  let send: (data: unknown) => void = () => {};
  return {
    listen: ({ message }) => {
      send = message;
    },
    terminate: () => {
      state.terminated = true;
    },
    postMessage: (request: DatasetWorkerRequest) => {
      requests.push(request);
      if (!answering) return;
      const deliver = (data: Record<string, unknown>): void => {
        send({ ...data, requestId: request.requestId });
      };
      const bytes = contents.get(request.file) ?? new Uint8Array();
      deliver({ type: "progress", loaded: bytes.length, total: bytes.length });
      if (request.kind === "preview") {
        const decoded = decodeDatasetText(bytes);
        const answer = () => {
          deliver({
            type: "preview",
            page: decoded.ok
              ? previewDatasetPage(decoded.text, request.sourcePath, request.page)
              : null,
          });
        };
        if (heldAnswers === null) answer();
        else heldAnswers.push(answer);
        return;
      }
      if (request.kind === "prefill") {
        deliver({ type: "prefill", summary: scanPrefillBytes(bytes, request) });
        return;
      }
      // No test of this store asks about a data split column.
      if (request.kind === "splitCheck") return;
      const { append, sourcePath } = request;
      deliver({ type: "result", outcome: analyzeDatasetBytes(bytes, { append, sourcePath }) });
    },
  };
}

function sampleFile(name: CaseName, fileName?: string): File {
  const sample = datasetSample(name, fileName);
  const file = toFile(sample);
  contents.set(file, sample.bytes);
  return file;
}

function jsonFile(fileName: string, value: unknown): File {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const file = new File([bytes], fileName);
  contents.set(file, bytes);
  return file;
}

/** The characters of every string reachable from `value`, `File` objects skipped. */
function heldCharacters(value: unknown, seen = new Set<object>()): number {
  if (typeof value === "string") return value.length;
  if (typeof value !== "object" || value === null || value instanceof File) return 0;
  if (seen.has(value)) return 0;
  seen.add(value);
  const parts: unknown[] =
    value instanceof Map
      ? [...value.entries()]
      : Array.isArray(value)
        ? value
        : Object.values(value);
  return parts.reduce<number>((sum, part) => sum + heldCharacters(part, seen), 0);
}

function upload(...files: File[]): void {
  addDatasetFiles(files);
}

function role(column: string): FieldRole {
  return currentRoles(getTaskNewDraft()).roles.get(column) ?? "unused";
}

function fileId(name: string): string {
  const found = getTaskNewDraft().files.find((file) => file.name === name);
  if (found === undefined) throw new Error(`no file ${name}`);
  return found.id;
}

beforeEach(() => {
  workers = [];
  requests = [];
  answering = true;
  heldAnswers = null;
  resetTaskNewDraft({ createWorker: fakeWorker });
  setTaskNewOptions(OPTIONS);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("isTaskNewDirty (改過東西才回報未儲存)", () => {
  it("is clean after typing a character and deleting it", () => {
    setTaskName("a");
    expect(isTaskNewDirty()).toBe(true);
    setTaskName("");

    expect(isTaskNewDirty()).toBe(false);
  });

  it("is clean when the only thing on the page is a blocked file's note", () => {
    upload(new File(["x"], "notes.txt"));

    expect(getTaskNewDraft().blockedNotes).toEqual([
      expect.objectContaining({ fileName: "notes.txt", reason: "format" }),
    ]);
    expect(isTaskNewDirty()).toBe(false);
  });

  it("is dirty with a file, a chip or a later step", () => {
    upload(sampleFile("array"));
    expect(isTaskNewDirty()).toBe(true);
    clearTaskNewDraft();
    setOutputTypeKeys(["out_a1"]);
    expect(isTaskNewDirty()).toBe(true);
    clearTaskNewDraft();
    setStep("labelConfig");
    expect(isTaskNewDirty()).toBe(true);
  });

  it("counts a file that is still reading", () => {
    answering = false;
    upload(sampleFile("array"));

    expect(getTaskNewDraft().files[0]?.status).toBe("queued");
    expect(isTaskNewDirty()).toBe(true);
  });
});

describe("the startup settings and the guidelines (和預填值不同、有內容時回報未儲存)", () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: index, text: `t${String(index)}` }));

  it("[03-02-S177] (store half) entering the startup settings prefills from the total and the highest ratio", () => {
    upload(jsonFile("hundred.json", rows(100)));
    setCategoryKeys(["cat_a", "cat_b"]);

    setStep("startup");

    expect(getStartupState().samplingRaw).toBe("18");
  });

  it("沒手改過時依新的資料重算 (store half): a new dataset and category set it again", () => {
    upload(jsonFile("hundred.json", rows(100)));
    setCategoryKeys(["cat_a"]);
    setStep("startup");
    expect(getStartupState().samplingRaw).toBe("12");

    setStep("basicInfo");
    removeDatasetFile(fileId("hundred.json"));
    upload(jsonFile("more.json", rows(200)));
    setCategoryKeys(["cat_a", "cat_b"]);
    setStep("startup");

    expect(getStartupState().samplingRaw).toBe("36");
  });

  it("手改過的筆數不被覆蓋 (store half): an edited count stays when the dataset changes", () => {
    upload(jsonFile("hundred.json", rows(100)));
    setCategoryKeys(["cat_a"]);
    setStep("startup");
    setSamplingRaw("30");

    setStep("basicInfo");
    removeDatasetFile(fileId("hundred.json"));
    upload(jsonFile("twenty.json", rows(20)));
    setStep("startup");

    expect(getStartupState().samplingRaw).toBe("30");
  });

  it("is dirty when the startup settings differ from their prefill, back on a blank first step", () => {
    setStep("startup");
    setStep("basicInfo");
    expect(isTaskNewDirty()).toBe(false);

    setSamplingRaw("5");
    expect(isTaskNewDirty()).toBe(true);
    setSamplingRaw("0");
    expect(isTaskNewDirty()).toBe(false);

    setIsolationEnabled(false);
    expect(isTaskNewDirty()).toBe(true);
  });

  it("is dirty with the guidelines' text, an attachment or force display", () => {
    setGuidelineText("reviewer", "判定原則");
    expect(isTaskNewDirty()).toBe(true);
    clearTaskNewDraft();

    addGuidelineFiles("annotator", [new File(["x"], "guide.pdf")]);
    expect(isTaskNewDirty()).toBe(true);
    clearTaskNewDraft();

    setForceDisplay(true);
    expect(isTaskNewDirty()).toBe(true);
  });

  it("tells subscribers of a change in the startup settings and the guidelines", () => {
    const heard = vi.fn();
    const stop = subscribeTaskNewDraft(heard);

    setSamplingRaw("7");
    setGuidelineText("annotator", "先讀完整句");
    stop();
    setForceDisplay(true);

    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("clearing empties the startup settings and the guidelines and the create attempt", () => {
    setStep("startup");
    setSamplingRaw("7");
    setIsolationEnabled(false);
    setGuidelineText("annotator", "先讀完整句");
    beginCreateAttempt(() => "key-1");

    clearTaskNewDraft();

    expect(getStartupState()).toMatchObject({ samplingRaw: "", isolationEnabled: true });
    expect(getGuidelinesState().annotator.text).toBe("");
    expect(getCreateAttempt()).toMatchObject({ key: null, phase: "idle" });
    expect(isTaskNewDirty()).toBe(false);
  });
});

describe("blocked files", () => {
  it("lists blocked files in order and clears them on the next selection", () => {
    upload(new File(["x"], "notes.txt"), sampleFile("big5"));
    expect(getTaskNewDraft().blockedNotes.map((note) => [note.fileName, note.reason])).toEqual([
      ["notes.txt", "format"],
      ["big5.json", "encoding"],
    ]);
    expect(getTaskNewDraft().files).toEqual([]);

    upload(sampleFile("array"));

    expect(getTaskNewDraft().blockedNotes).toEqual([]);
  });

  it("blocks an appended file whose columns differ, leaving the first file alone", () => {
    upload(sampleFile("twoRecords"));
    upload(sampleFile("differentColumns", "b.json"));

    expect(getTaskNewDraft().blockedNotes[0]).toEqual(
      expect.objectContaining({ fileName: "b.json", reason: "columns" }),
    );
    expect(getTaskNewDraft().dataset.profile?.total).toBe(2);
  });
});

describe("field roles", () => {
  it("[03-02-S36] resets roles and guesses again after the files are uploaded anew", () => {
    upload(sampleFile("array"));
    expect(role("text")).toBe("input");
    setFieldRole("label", "output");
    setFieldRole("meta", "evidence");

    removeDatasetFile(fileId("array.json"));
    upload(sampleFile("array"));

    expect([role("label"), role("meta"), role("text")]).toEqual(["unused", "unused", "input"]);
  });

  it("[03-02-S37] keeps each record source's roles and restores them", () => {
    upload(sampleFile("nestedTwoSources"));
    const [train, test] = getTaskNewDraft().dataset.candidates;
    if (train === undefined || test === undefined) throw new Error("two sources expected");
    setFieldRole("label", "evidence");

    setRecordSource(test.path);
    expect(role("text")).toBe("input");
    expect(role("label")).toBe("unused");
    setFieldRole("id", "input");
    setRecordSource(train.path);

    expect(role("label")).toBe("evidence");
    expect(role("id")).toBe("unused");
    setRecordSource(test.path);
    expect(role("id")).toBe("input");
  });

  it("移除其中一個檔案也重設用途", () => {
    upload(sampleFile("array", "a.json"), sampleFile("array", "b.json"));
    setFieldRole("label", "output");
    setFieldRole("text", "unused");

    removeDatasetFile(fileId("b.json"));

    expect([role("label"), role("text")]).toEqual(["unused", "input"]);
  });

  it("追加相容的檔案不重設用途", () => {
    upload(sampleFile("array", "a.json"));
    setFieldRole("label", "output");
    setFieldRole("text", "unused");

    upload(sampleFile("array", "b.json"));

    expect([role("label"), role("text")]).toEqual(["output", "unused"]);
    expect(getTaskNewDraft().dataset.profile?.total).toBe(10);
    expect(getTaskNewDraft().dataset.profile?.fields.get("label")?.present).toBe(10);
  });

  it("選了項目對時補猜沒指定過的欄位", () => {
    upload(sampleFile("cues"));
    expect(role("text")).toBe("input");

    setInputTypeKey("two");

    expect([role("text"), role("content"), role("gold_label")]).toEqual([
      "input",
      "input",
      "unused",
    ]);
  });

  it("改回單一項目時不收回輸入", () => {
    upload(sampleFile("cues"));
    setInputTypeKey("two");

    setInputTypeKey("one");

    expect([role("text"), role("content")]).toEqual(["input", "input"]);
  });

  it("手動改成不使用的欄位不再被猜", () => {
    upload(sampleFile("twoRecords"));
    setFieldRole("text", "unused");

    setInputTypeKey("one");

    expect(role("text")).toBe("unused");
  });

  it("never guesses Evidence or Output for answer-like columns", () => {
    upload(sampleFile("cues"));

    expect([role("gold_label"), role("answer"), role("gold_entities")]).toEqual([
      "unused",
      "unused",
      "unused",
    ]);
  });
});

describe("record sources", () => {
  it("names the file that gives no records under the new source, and counts only the others", () => {
    upload(sampleFile("nestedTwoSources", "a.json"));
    upload(jsonFile("b.json", { train: [1, 2, 3].map((id) => ({ id, text: "t", label: "x" })) }));
    const test = getTaskNewDraft().dataset.candidates.find((candidate) => candidate.count === 2);
    if (test === undefined) throw new Error("test source expected");

    setRecordSource(test.path);
    expect(getTaskNewDraft().dataset.filesWithoutRecords).toEqual(["b.json"]);
    expect(getTaskNewDraft().dataset.profile?.total).toBe(2);

    const train = getTaskNewDraft().dataset.candidates[0];
    if (train === undefined) throw new Error("train source expected");
    setRecordSource(train.path);
    expect(getTaskNewDraft().dataset.filesWithoutRecords).toEqual([]);
  });
});

describe("list title and dialogue", () => {
  it("falls back to auto when the chosen column becomes not used, until chosen again", () => {
    upload(sampleFile("array"));
    selectListTitle("text");

    setFieldRole("text", "unused");
    expect(getTaskNewDraft().listTitle).toEqual({ field: null, stale: true });
    setFieldRole("meta", "evidence");
    expect(getTaskNewDraft().listTitle.stale).toBe(true);
    selectListTitle(null);
    expect(getTaskNewDraft().listTitle).toEqual({ field: null, stale: false });
  });

  it("clears the fall-back notice when every file is removed", () => {
    upload(sampleFile("array"));
    selectListTitle("text");
    setFieldRole("text", "unused");

    removeDatasetFile(fileId("array.json"));

    expect(getTaskNewDraft().listTitle).toEqual({ field: null, stale: false });
  });

  it("proposes the dialogue column of a guessed Input", () => {
    upload(sampleFile("dialogueNoReply"));
    setFieldRole("turns", "input");

    expect(getTaskNewDraft().dialogue.column).toBe("turns");
    expect(getTaskNewDraft().dialogue.mapping.text).toBe("text");
  });

  it("[03-02-S49] stays declined and unfilled after the files are removed and uploaded again", () => {
    upload(sampleFile("dialogue"));
    setFieldRole("turns", "input");
    setDialogueEnabled(false);

    removeDatasetFile(fileId("dialogue.json"));
    upload(sampleFile("dialogue"));
    setFieldRole("turns", "input");

    const { dialogue } = getTaskNewDraft();
    expect(dialogue.column).toBe("turns");
    expect(dialogue.declined).toBe(true);
    expect(dialogue.mapping).toEqual({ text: null, speaker: null, turnId: null, replyTo: null });
  });
});

describe("output types", () => {
  it("drops the chosen output types of a category that is no longer chosen", () => {
    setCategoryKeys(["cat_a", "cat_b"]);
    setOutputTypeKeys(["out_a1", "out_b1"]);

    setCategoryKeys(["cat_b"]);

    expect(getTaskNewDraft().outputTypeKeys).toEqual(["out_b1"]);
  });
});

describe("the label settings (標記設定檔的設定在換步、切換頁籤與重新整理時保留)", () => {
  beforeEach(() => {
    setTaskNewOptions(OPTIONS_ZH);
    setCategoryKeys(["sequence", "generation"]);
  });

  it("builds each chosen output type's defaults on entering the label settings", () => {
    setOutputTypeKeys(["sequence_tagging", "free_text"]);
    expect(getTaskNewDraft().outputSettings).toEqual({});

    setStep("labelConfig");

    const settings = getTaskNewDraft().outputSettings;
    expect(Object.keys(settings)).toEqual(["sequence_tagging", "free_text"]);
    expect(settings.free_text).toEqual({
      input_instruction: "請閱讀以下內容",
      output_instruction: "請輸入回答",
      max_length: 512,
      allow_bypass: true,
    });
  });

  it("取消一種只移除那一種: dropping one output type removes only its settings", () => {
    setOutputTypeKeys(["sequence_tagging", "free_text"]);
    setStep("labelConfig");
    setOutputSetting("sequence_tagging", "snap_unit", "word");
    setStep("basicInfo");

    setOutputTypeKeys(["sequence_tagging"]);

    expect(Object.keys(getTaskNewDraft().outputSettings)).toEqual(["sequence_tagging"]);
    expect(getTaskNewDraft().outputSettings.sequence_tagging?.snap_unit).toBe("word");
  });

  it("drops the settings of a category's output types when the category is dropped", () => {
    setOutputTypeKeys(["sequence_tagging", "free_text"]);
    setStep("labelConfig");
    setStep("basicInfo");

    setCategoryKeys(["generation"]);

    expect(Object.keys(getTaskNewDraft().outputSettings)).toEqual(["free_text"]);
  });

  it("回第一步再回來保留: keeps edited settings when going back to step one and on again", () => {
    setOutputTypeKeys(["free_text"]);
    setStep("labelConfig");
    setOutputSetting("free_text", "input_instruction", "請讀文章");

    setStep("basicInfo");
    setOutputTypeKeys(["free_text", "sequence_tagging"]);
    setStep("labelConfig");

    const settings = getTaskNewDraft().outputSettings;
    expect(settings.free_text?.input_instruction).toBe("請讀文章");
    expect(settings.sequence_tagging?.snap_unit).toBe("character");
  });

  it("[03-02-S141] (store half) switches a still-default text with the language, not an edited one", () => {
    setOutputTypeKeys(["free_text"]);
    setTaskNewOptions(OPTIONS_EN);
    setStep("labelConfig");
    expect(getTaskNewDraft().outputSettings.free_text?.input_instruction).toBe(
      "Read the following content",
    );
    setOutputSetting("free_text", "output_instruction", "Write a summary");

    setTaskNewOptions(OPTIONS_ZH);

    expect(getTaskNewDraft().outputSettings.free_text).toMatchObject({
      input_instruction: "請閱讀以下內容",
      output_instruction: "Write a summary",
    });
    expect(getTaskNewDraft().configEditor.text).toContain("請閱讀以下內容");
  });

  it("[03-02-S142] (store half) keeps every text when the editor has an unsaved change", () => {
    setOutputTypeKeys(["free_text"]);
    setTaskNewOptions(OPTIONS_EN);
    setStep("labelConfig");
    editConfigText("draft");

    setTaskNewOptions(OPTIONS_ZH);

    expect(getTaskNewDraft().outputSettings.free_text?.input_instruction).toBe(
      "Read the following content",
    );
    expect(getTaskNewDraft().configEditor.text).toBe("draft");
  });

  it("moves on to the startup settings", () => {
    setOutputTypeKeys(["free_text"]);
    setStep("labelConfig");

    setStep("startup");

    expect(getTaskNewDraft().step).toBe("startup");
  });

  it("清除後是空的: clearing empties the settings", () => {
    setOutputTypeKeys(["free_text"]);
    setStep("labelConfig");

    clearTaskNewDraft();

    expect(getTaskNewDraft().outputSettings).toEqual({});
    expect(getTaskNewDraft().step).toBe("basicInfo");
  });
});

describe("還原存著關閉的舊草稿", () => {
  /** Puts back a draft that turned both switches off, as a reload does. */
  function putBack(editorStatus: "synced" | "unsaved" = "synced"): void {
    taskNewStoreInternals.update((current) => ({
      ...current,
      step: "labelConfig",
      categoryKeys: ["classification", "sequence"],
      inputTypeKey: "single_item",
      outputTypeKeys: ["single_label", "entity_recognition"],
      outputSettings: {
        single_label: {
          label_options: [{ name: "好", color: "#10B981" }],
          allow_bypass: false,
        },
        entity_recognition: {
          entities: [{ name: "PER", color: "#6366F1" }],
          snap_unit: "character",
          allow_overlapping: false,
          allow_bypass: false,
        },
      },
      configEditor: { format: "json", text: "typed", status: editorStatus, problem: null },
    }));
  }
  const switches = () => {
    const { single_label: single, entity_recognition: entity } = getTaskNewDraft().outputSettings;
    return [single?.allow_bypass, entity?.allow_bypass];
  };

  it.each([
    [
      "the options come first",
      [
        () => {
          setTaskNewOptions(OPTIONS_ZH);
        },
        () => {
          putBack();
        },
      ],
    ],
    [
      "the draft comes first",
      [
        () => {
          putBack();
        },
        () => {
          setTaskNewOptions(OPTIONS_ZH);
        },
      ],
    ],
  ])("keeps on what the platform keeps on, and off what may be off: %s", (_name, steps) => {
    resetTaskNewDraft();
    for (const step of steps) step();

    expect(switches()).toEqual([false, true]);
    const model = stepTwoModel(getTaskNewDraft(), OPTIONS_ZH);
    expect(model.conditions.canProceed).toBe(true);
    const text = getTaskNewDraft().configEditor.text;
    expect([...text.matchAll(/"allow_bypass": (\w+)/g)].map((match) => match[1])).toEqual([
      "false",
      "true",
    ]);
  });

  it("does so under an unsaved settings text, which stays as typed", () => {
    resetTaskNewDraft();
    setTaskNewOptions(OPTIONS_ZH);
    putBack("unsaved");

    expect(switches()).toEqual([false, true]);
    expect(getTaskNewDraft().configEditor).toMatchObject({ status: "unsaved", text: "typed" });
  });

  it("returns the same settings when nothing is off", () => {
    resetTaskNewDraft();
    setTaskNewOptions(OPTIONS_ZH);
    putBack();
    const before = getTaskNewDraft().outputSettings;

    setTaskName("別的名稱");

    expect(getTaskNewDraft().outputSettings).toBe(before);
  });
});

describe("clearTaskNewDraft", () => {
  it("returns to a blank first step and terminates the Worker still reading", () => {
    answering = false;
    setTaskName("名稱");
    upload(sampleFile("array"));
    expect(workers).toHaveLength(1);

    clearTaskNewDraft();

    expect(workers[0]?.terminated).toBe(true);
    expect(isTaskNewDirty()).toBe(false);
    expect(getTaskNewDraft().files).toEqual([]);
    expect(getTaskNewDraft().dataset.views.tableRows).toEqual([]);
  });

  it("forgets a declined dialogue proposal", () => {
    upload(sampleFile("dialogue"));
    setFieldRole("turns", "input");
    setDialogueEnabled(false);

    clearTaskNewDraft();

    expect(getTaskNewDraft().dialogue.declined).toBe(false);
  });
});

describe("memory (the page holds no records)", () => {
  it("keeps each file's File and compact summaries, and a small sample of the dataset", () => {
    const rows = Array.from({ length: 100 }, (_, index) => ({
      id: index,
      text: `t${String(index)}`,
    }));
    upload(jsonFile("many.json", rows), jsonFile("more.json", rows));

    const current = getTaskNewDraft();
    for (const file of current.files) {
      expect(Object.keys(file).sort()).toEqual([
        "candidates",
        "file",
        "id",
        "name",
        "progress",
        "size",
        "status",
        "summaries",
      ]);
    }
    expect(Object.keys(current.dataset).sort()).toEqual([
      "candidates",
      "complete",
      "filesWithoutRecords",
      "firstRecord",
      "objectArrayColumns",
      "profile",
      "views",
    ]);
    expect(current.dataset.profile?.total).toBe(200);
  });

  it("keeps a few kilobytes of a first record whose fields hold 240,000 characters", () => {
    const huge = "字".repeat(80_000);
    upload(
      jsonFile("huge.json", [
        { id: huge, text: huge, turns: [{ text: huge }] },
        { id: "b", text: "short", turns: [{ text: "x" }] },
      ]),
    );

    const current = getTaskNewDraft();
    expect(current.dataset.profile?.total).toBe(2);
    // Every string the draft holds, the files themselves aside.
    expect(heldCharacters(current)).toBeLessThan(30_000);
  });
});

describe("browser storage", () => {
  afterEach(() => {
    setDraftPersistence(null);
  });

  it("never touches browser storage itself: saving goes only through draft-persistence", async () => {
    const saving = createDraftPersistence(tabDeps(memoryDatabase(), channelHub(), "tab-a"));
    const clear = vi.spyOn(saving, "clear");
    setDraftPersistence(saving);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });

    setTaskName("名稱");
    setCategoryKeys(["cat_a"]);
    setOutputTypeKeys(["out_a1"]);
    setInputTypeKey("one");
    upload(sampleFile("array"));
    setFieldRole("label", "output");
    clearTaskNewDraft();
    await saving.flush();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(setItem).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("clearing deletes this tab's save and its tab id", async () => {
    const deps = tabDeps(memoryDatabase(), channelHub(), "tab-a");
    const saving = createDraftPersistence(deps);
    setDraftPersistence(saving);
    setTaskName("情感分類");
    saving.scheduleSave(getTaskNewSnapshot(), "account-a");
    await saving.flush();
    expect(await saving.load("account-a")).not.toBeNull();

    clearTaskNewDraft();
    await saving.flush();

    expect(await saving.load("account-a")).toBeNull();
    expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
  });
});

describe("the label settings' prefill, editor and item names (#761)", () => {
  /** Records with an Input `text`, an Output `sentiment` and a context that is never read. */
  function sentiments(values: string[]): Record<string, unknown>[] {
    return values.map((sentiment) => ({ text: "內容", sentiment, context: "SECRET-CTX" }));
  }

  function prefillRequests(): DatasetWorkerRequest[] {
    return requests.filter((request) => request.kind === "prefill");
  }

  beforeEach(() => {
    setTaskNewOptions(OPTIONS_ZH);
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["single_label"]);
    setInputTypeKey("single_item");
  });

  function enterWithSentiments(values: string[], name = "a.json"): void {
    upload(jsonFile(name, sentiments(values)));
    setFieldRole("sentiment", "output");
    setStep("labelConfig");
  }

  function labelNames(): unknown {
    const options = getTaskNewDraft().outputSettings.single_label?.label_options;
    return Array.isArray(options)
      ? options.map((item: unknown) =>
          typeof item === "object" && item !== null && "name" in item ? item.name : null,
        )
      : null;
  }

  it("[03-02-S131] (store half) seeds the options from the Output column on entering the label settings", () => {
    enterWithSentiments(["neg", "pos", "neg", "neu"]);

    expect(labelNames()).toEqual(["neg", "pos", "neu"]);
    expect(getTaskNewDraft().prefill.status).toBe("done");
    const [request] = prefillRequests();
    expect(request).toMatchObject({ kind: "prefill", outputColumns: ["sentiment"] });
  });

  it("[03-02-S135] (store half) reads the same data only once and keeps edits", () => {
    enterWithSentiments(["neg", "pos", "neu"]);
    const options = getTaskNewDraft().outputSettings.single_label?.label_options;
    const renamed = Array.isArray(options)
      ? options.map((item: unknown, i) => (i === 2 ? { name: "neutral", color: "#10B981" } : item))
      : [];
    setOutputSetting("single_label", "label_options", renamed);

    setStep("basicInfo");
    setStep("labelConfig");

    expect(prefillRequests()).toHaveLength(1);
    expect(labelNames()).toEqual(["neg", "pos", "neutral"]);
  });

  it("換資料集後重新帶入: another dataset is read again and overwrites the seeded values", () => {
    enterWithSentiments(["neg", "pos"]);
    setStep("basicInfo");
    removeDatasetFile(fileId("a.json"));

    enterWithSentiments(["yes", "no"], "b.json");

    expect(prefillRequests()).toHaveLength(2);
    expect(labelNames()).toEqual(["yes", "no"]);
  });

  it("改欄位用途後重新帶入: changing a column's role reads again", () => {
    upload(
      jsonFile("a.json", [
        { text: "x", sentiment: "neg", mood: "calm" },
        { text: "y", sentiment: "pos", mood: "angry" },
      ]),
    );
    setFieldRole("sentiment", "output");
    setStep("labelConfig");
    setStep("basicInfo");
    setFieldRole("sentiment", "unused");
    setFieldRole("mood", "output");

    setStep("labelConfig");

    expect(prefillRequests()).toHaveLength(2);
    expect(labelNames()).toEqual(["calm", "angry"]);
  });

  it("沒有輸出欄位時用預設值: no Output column reads nothing", () => {
    upload(jsonFile("a.json", sentiments(["neg", "pos"])));
    setStep("labelConfig");

    expect(prefillRequests()).toHaveLength(0);
    expect(getTaskNewDraft().prefill.status).toBe("idle");
    expect(labelNames()).toEqual(["positive", "neutral", "negative"]);
  });

  it("讀取中回上一步會取消帶入: going back while reading cancels, and entering again reads again", () => {
    upload(jsonFile("a.json", sentiments(["neg", "pos"])));
    setFieldRole("sentiment", "output");
    answering = false;
    setStep("labelConfig");
    expect(getTaskNewDraft().prefill.status).toBe("reading");

    setStep("basicInfo");
    expect(getTaskNewDraft().prefill.status).toBe("idle");
    expect(workers.at(-1)?.terminated).toBe(true);

    answering = true;
    setStep("labelConfig");
    expect(prefillRequests()).toHaveLength(2);
    expect(labelNames()).toEqual(["neg", "pos"]);
  });

  it("帶入讀取失敗時改用預設值: a file that cannot be read keeps the defaults", () => {
    upload(jsonFile("a.json", sentiments(["neg", "pos"])));
    setFieldRole("sentiment", "output");
    const file = getTaskNewDraft().files[0]?.file;
    if (file !== undefined) contents.set(file, new Uint8Array([0xff]));

    setStep("labelConfig");

    expect(getTaskNewDraft().prefill.status).toBe("unreadable");
    expect(labelNames()).toEqual(["positive", "neutral", "negative"]);
  });

  it("[03-02-S140] (store half) sets the item names from the Input columns and resets them when the data changes", () => {
    setInputTypeKey("item_pair");
    upload(jsonFile("a.json", [{ premise: "p", hypothesis: "h", label: "x" }]));
    setFieldRole("premise", "input");
    setFieldRole("hypothesis", "input");
    setStep("labelConfig");
    expect(getTaskNewDraft().itemNames).toEqual(["premise", "hypothesis"]);
    setItemName(0, "前提");

    setStep("basicInfo");
    setStep("labelConfig");
    expect(getTaskNewDraft().itemNames).toEqual(["前提", "hypothesis"]);

    setStep("basicInfo");
    removeDatasetFile(fileId("a.json"));
    setStep("labelConfig");
    expect(getTaskNewDraft().itemNames).toEqual(["句子 A", "句子 B"]);
  });

  it("an input type without item names has none in the draft or the config", () => {
    setStep("labelConfig");

    expect(getTaskNewDraft().itemNames).toEqual([]);
    expect(getTaskNewDraft().configEditor.text).not.toContain("item_names");
  });

  it("[03-02-S73] (store half) a synced editor follows the settings", () => {
    setStep("labelConfig");
    expect(getTaskNewDraft().configEditor.text).toContain("positive");

    setOutputSetting("single_label", "label_options", [{ name: "正向", color: "#10B981" }]);

    expect(getTaskNewDraft().configEditor).toMatchObject({ status: "synced" });
    expect(getTaskNewDraft().configEditor.text).toContain("正向");
  });

  it("an unsaved editor is not overwritten and cannot switch format", () => {
    setStep("labelConfig");
    editConfigText("typed");

    setOutputSetting("single_label", "label_options", [{ name: "正向", color: "#10B981" }]);
    setConfigFormat("json");

    expect(getTaskNewDraft().configEditor).toMatchObject({
      text: "typed",
      status: "unsaved",
      format: "yaml",
    });
    expect(isTaskNewDirty()).toBe(true);
  });

  it("[03-02-S78] (store half) a template or an upload only loads the draft as unsaved", () => {
    setStep("labelConfig");
    const settings = getTaskNewDraft().outputSettings;

    loadConfigText('{"input_type": "single_item"}', "json");

    expect(getTaskNewDraft().configEditor).toMatchObject({
      text: '{"input_type": "single_item"}',
      format: "json",
      status: "unsaved",
    });
    expect(getTaskNewDraft().outputSettings).toBe(settings);
  });

  it("[03-02-S74] (store half) saving valid text writes it all back and syncs", () => {
    setStep("labelConfig");
    editConfigText(getTaskNewDraft().configEditor.text.replace("name: negative", "name: 負向"));

    expect(saveConfigText()).toEqual([]);

    expect(labelNames()).toEqual(["positive", "neutral", "負向"]);
    expect(getTaskNewDraft().configEditor).toMatchObject({ status: "synced", problem: null });
  });

  it("[03-02-S75] (store half) saving invalid text writes nothing and keeps the text and the first problem", () => {
    setStep("labelConfig");
    const settings = getTaskNewDraft().outputSettings;
    editConfigText("input_type: item_pair\noutputs: []\n");

    expect(saveConfigText()).toBeNull();

    expect(getTaskNewDraft().outputSettings).toBe(settings);
    expect(getTaskNewDraft().configEditor).toMatchObject({
      text: "input_type: item_pair\noutputs: []\n",
      status: "error",
      problem: {
        kind: "config",
        problem: { path: ["input_type"], code: "selection_mismatch", outputType: null },
      },
    });
    editConfigText("still typing");
    expect(getTaskNewDraft().configEditor.status).toBe("error");
  });

  it("switches the format of a synced editor", () => {
    setStep("labelConfig");

    setConfigFormat("json");

    expect(getTaskNewDraft().configEditor.format).toBe("json");
    expect(JSON.parse(getTaskNewDraft().configEditor.text)).toMatchObject({
      input_type: "single_item",
    });
  });

  it("清除後帶入結果與草稿都是空的: clearing empties the prefill, the editor and the names", () => {
    enterWithSentiments(["neg", "pos"]);
    editConfigText("草稿字");

    clearTaskNewDraft();

    const cleared = getTaskNewDraft();
    expect(cleared.prefill).toMatchObject({ status: "idle", basis: null, plan: null });
    expect(cleared.prefill.summaries.size).toBe(0);
    expect(cleared.configEditor.status).toBe("synced");
    expect(cleared.configEditor.text).not.toContain("草稿字");
    expect(cleared.itemNames).toEqual([]);
  });

  it("[03-02-S157] (model half) a row over the limit blocks until the limit is raised, without reading again", () => {
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["multi_label"]);
    upload(
      jsonFile("a.json", [
        { text: "a", labels: ["joy"] },
        { text: "b", labels: ["joy", "fear"] },
        { text: "c", labels: ["joy", "fear", "calm"] },
      ]),
    );
    setFieldRole("labels", "output");
    setStep("labelConfig");
    setOutputSetting("multi_label", "max_selections", 2);

    expect(stepTwoModel(getTaskNewDraft(), OPTIONS_ZH).conditions).toEqual({
      canProceed: false,
      reason: {
        kind: "data",
        problem: {
          kind: "too_many_selected",
          row: 3,
          column: "labels",
          count: 3,
          max: 2,
          outputType: "multi_label",
        },
      },
      problem: null,
      problems: [],
    });

    setOutputSetting("multi_label", "max_selections", 3);

    expect(stepTwoModel(getTaskNewDraft(), OPTIONS_ZH).conditions.canProceed).toBe(true);
    expect(prefillRequests()).toHaveLength(1);
  });

  it("[03-02-S157] reads the limit only from prefill.selectionLimit; without one there is no check", () => {
    const noLimit: TaskCreationOptionsData = {
      ...OPTIONS_ZH,
      categories: OPTIONS_ZH.categories.map((category) => ({
        ...category,
        outputTypes: category.outputTypes.map((type) =>
          type.settings.prefill === null
            ? type
            : {
                ...type,
                settings: {
                  ...type.settings,
                  prefill: { ...type.settings.prefill, selectionLimit: null },
                },
              },
        ),
      })),
    };
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["multi_label"]);
    upload(
      jsonFile("a.json", [
        { text: "a", labels: ["joy", "fear", "calm"] },
        { text: "b", labels: ["joy"] },
      ]),
    );
    setFieldRole("labels", "output");
    setStep("labelConfig");
    setOutputSetting("multi_label", "max_selections", 1);

    expect(stepTwoModel(getTaskNewDraft(), OPTIONS_ZH).conditions.reason).toMatchObject({
      kind: "data",
      problem: { kind: "too_many_selected", row: 1, count: 3, max: 1 },
    });
    expect(stepTwoModel(getTaskNewDraft(), noLimit).conditions.canProceed).toBe(true);
  });

  it("帶入讀取中下一步不能點: the model reports the reading prefill first", () => {
    upload(jsonFile("a.json", sentiments(["neg", "pos"])));
    setFieldRole("sentiment", "output");
    answering = false;

    setStep("labelConfig");

    expect(stepTwoModel(getTaskNewDraft(), OPTIONS_ZH).conditions.reason).toEqual({
      kind: "prefill_reading",
    });
  });

  it("不是輸出的欄位不會成為預填: nothing of the context column reaches the draft", () => {
    enterWithSentiments(["neg", "pos"]);

    const { prefill, outputSettings, configEditor } = getTaskNewDraft();
    const held = JSON.stringify({
      plan: prefill.plan,
      checked: prefill.checked,
      summaries: [...prefill.summaries.values()],
      outputSettings,
      text: configEditor.text,
    });
    expect(held).not.toContain("SECRET-CTX");
    expect(held).not.toContain("context");
  });
});

describe("the single-file preview", () => {
  /** A file whose first record runs over one preview page of 1,000,000 characters. */
  function longFile(): File {
    setTaskNewOptions({
      ...OPTIONS,
      limits: { ...OPTIONS.limits, datasetFileMaxBytes: 5_000_000 },
    });
    return jsonFile("rows.json", [{ text: "a".repeat(1_500_000) }, { text: "b" }]);
  }

  it("opens on the first page, loads the next one and closes", () => {
    upload(longFile());
    const id = fileId("rows.json");
    heldAnswers = [];

    openDatasetPreview(id);
    releaseAnswers();
    const first = getTaskNewDraft().preview;
    expect(first).toMatchObject({ fileId: id, jobId: null });
    expect(first?.pages).toHaveLength(1);
    expect(first?.count).toBeGreaterThan(1);

    heldAnswers = [];
    loadMoreDatasetPreview();
    releaseAnswers();
    expect(getTaskNewDraft().preview?.pages).toHaveLength(2);

    closeDatasetPreview();
    expect(getTaskNewDraft().preview).toBeNull();
  });

  it("asks for nothing more once every record is shown or while a page is on its way", () => {
    upload(longFile());
    const id = fileId("rows.json");
    heldAnswers = [];
    openDatasetPreview(id);
    releaseAnswers();
    const total = getTaskNewDraft().preview?.count ?? 0;
    for (let page = 1; page < total; page += 1) {
      heldAnswers = [];
      loadMoreDatasetPreview();
      releaseAnswers();
    }
    const before = requests.length;

    loadMoreDatasetPreview();

    expect(getTaskNewDraft().preview?.pages).toHaveLength(total);
    expect(requests).toHaveLength(before);
  });

  it("does nothing to load more when no preview is open", () => {
    loadMoreDatasetPreview();

    expect(getTaskNewDraft().preview).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("keeps the preview waiting for a page that is still on its way", () => {
    upload(longFile());
    const id = fileId("rows.json");
    answering = false;

    openDatasetPreview(id);
    const waiting = getTaskNewDraft().preview;
    const before = requests.length;
    loadMoreDatasetPreview();

    expect(waiting?.jobId).not.toBeNull();
    expect(waiting?.pages).toEqual([]);
    expect(requests).toHaveLength(before);
  });

  it("replaces a preview still waiting, and closing one stops its page", () => {
    upload(longFile());
    const id = fileId("rows.json");
    answering = false;

    openDatasetPreview(id);
    const first = getTaskNewDraft().preview?.jobId;
    openDatasetPreview(id);
    const second = getTaskNewDraft().preview?.jobId;
    closeDatasetPreview();

    expect(second).not.toBe(first);
    expect(getTaskNewDraft().preview).toBeNull();
  });

  it("opens a preview for a file that is gone without a job", () => {
    openDatasetPreview("file-missing");

    expect(getTaskNewDraft().preview).toEqual({
      fileId: "file-missing",
      column: null,
      pages: [],
      count: null,
      jobId: null,
    });
  });
});
