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
import { OPTIONS_EN, OPTIONS_ZH } from "./task-new-fixtures.test-helper";
import {
  addDatasetFiles,
  clearTaskNewDraft,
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
      outputTypes: [
        { key: "out_a1", name: "甲一", settings: SETTINGS },
        { key: "out_a2", name: "甲二", settings: SETTINGS },
      ],
    },
    {
      key: "cat_b",
      name: "乙類",
      selection: "multiple",
      outputTypes: [{ key: "out_b1", name: "乙一", settings: SETTINGS }],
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
  },
};

/** The bytes each uploaded File stands for. */
const contents = new Map<File, Uint8Array>();
/** Every Worker stand-in created, in order. */
let workers: { terminated: boolean }[] = [];
/** When false, the stand-in never answers, so a file stays reading. */
let answering = true;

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
      if (!answering) return;
      const deliver = (data: Record<string, unknown>): void => {
        send({ ...data, requestId: request.requestId });
      };
      const bytes = contents.get(request.file) ?? new Uint8Array();
      deliver({ type: "progress", loaded: bytes.length, total: bytes.length });
      if (request.kind === "preview") {
        const decoded = decodeDatasetText(bytes);
        deliver({
          type: "preview",
          page: decoded.ok
            ? previewDatasetPage(decoded.text, request.sourcePath, request.page)
            : null,
        });
        return;
      }
      if (request.kind === "prefill") {
        deliver({ type: "prefill", summary: scanPrefillBytes(bytes, request) });
        return;
      }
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
  answering = true;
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
    setStep(2);
    expect(isTaskNewDirty()).toBe(true);
  });

  it("counts a file that is still reading", () => {
    answering = false;
    upload(sampleFile("array"));

    expect(getTaskNewDraft().files[0]?.status).toBe("queued");
    expect(isTaskNewDirty()).toBe(true);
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

describe("step-two settings (第二步的設定在換步與切換頁籤時保留)", () => {
  beforeEach(() => {
    setTaskNewOptions(OPTIONS_ZH);
    setCategoryKeys(["sequence", "generation"]);
  });

  it("builds each chosen output type's defaults on entering step two", () => {
    setOutputTypeKeys(["sequence_tagging", "free_text"]);
    expect(getTaskNewDraft().outputSettings).toEqual({});

    setStep(2);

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
    setStep(2);
    setOutputSetting("sequence_tagging", "snap_unit", "word");
    setStep(1);

    setOutputTypeKeys(["sequence_tagging"]);

    expect(Object.keys(getTaskNewDraft().outputSettings)).toEqual(["sequence_tagging"]);
    expect(getTaskNewDraft().outputSettings.sequence_tagging?.snap_unit).toBe("word");
  });

  it("drops the settings of a category's output types when the category is dropped", () => {
    setOutputTypeKeys(["sequence_tagging", "free_text"]);
    setStep(2);
    setStep(1);

    setCategoryKeys(["generation"]);

    expect(Object.keys(getTaskNewDraft().outputSettings)).toEqual(["free_text"]);
  });

  it("回第一步再回來保留: keeps edited settings when going back to step one and on again", () => {
    setOutputTypeKeys(["free_text"]);
    setStep(2);
    setOutputSetting("free_text", "input_instruction", "請讀文章");

    setStep(1);
    setOutputTypeKeys(["free_text", "sequence_tagging"]);
    setStep(2);

    const settings = getTaskNewDraft().outputSettings;
    expect(settings.free_text?.input_instruction).toBe("請讀文章");
    expect(settings.sequence_tagging?.snap_unit).toBe("character");
  });

  it("takes default texts in the language of entering step two, and keeps them after a switch", () => {
    setOutputTypeKeys(["free_text"]);
    setTaskNewOptions(OPTIONS_EN);

    setStep(2);
    expect(getTaskNewDraft().outputSettings.free_text?.input_instruction).toBe(
      "Read the following content",
    );

    setTaskNewOptions(OPTIONS_ZH);
    setStep(1);
    setStep(2);
    expect(getTaskNewDraft().outputSettings.free_text?.input_instruction).toBe(
      "Read the following content",
    );
  });

  it("moves on to step three", () => {
    setOutputTypeKeys(["free_text"]);
    setStep(2);

    setStep(3);

    expect(getTaskNewDraft().step).toBe(3);
  });

  it("清除後是空的: clearing empties the settings", () => {
    setOutputTypeKeys(["free_text"]);
    setStep(2);

    clearTaskNewDraft();

    expect(getTaskNewDraft().outputSettings).toEqual({});
    expect(getTaskNewDraft().step).toBe(1);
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
  it("never touches sessionStorage, localStorage or IndexedDB", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const open = vi.fn();
    vi.stubGlobal("indexedDB", { open });

    setTaskName("名稱");
    setCategoryKeys(["cat_a"]);
    setOutputTypeKeys(["out_a1"]);
    setInputTypeKey("one");
    upload(sampleFile("array"));
    setFieldRole("label", "output");
    clearTaskNewDraft();

    expect(setItem).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
