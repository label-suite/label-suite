/**
 * Putting a save back into the stores (design D3, D10; spec
 * dataset-classification 「重新整理後還原分類與審查」, the data half): each
 * file's classification, review and document come back with the dataset's
 * files, which get new ids. The screen half is in task-new-view.restore.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  fileClassification,
  setColumnKind,
  setReviewEvidence,
} from "../dataset-classification/classification-state";
import { reviewed } from "../dataset-classification/classification.test-helper";
import { changeClassification } from "./classification/classification-store";
import { finishAll, workerStandIns } from "./dataset/worker-stand-in.test-helper";
import { getTaskNewSnapshot } from "./draft-later-steps";
import { createDraftPersistence, type DraftPersistence } from "./draft-persistence";
import { setDraftPersistence } from "./draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  memoryTabIds,
  tabDeps,
  type MemoryDatabase,
} from "./draft-persistence.test-helper";
import { restoreTaskNew } from "./draft-restore";
import { isRecord } from "./draft-saved";
import { getRestoreNotices } from "./restore-notice-store";
import {
  addDatasetFiles,
  getTaskNewDraft,
  resetTaskNewDraft,
  selectListTitle,
  setStep,
  setTaskName,
  setTaskNewOptions,
} from "./task-new-draft-store";
import { OPTIONS_ZH } from "./task-new-fixtures.test-helper";

const ACCOUNT = "account-a";
const RECORDS = [
  { id: 1, text: "CANARY-1", split: "train", note: "" },
  { id: 2, text: "CANARY-2", split: "test", note: "" },
];
const proof = new File(["%PDF-1"], "a.pdf");

let database: MemoryDatabase;
let tabIds: ReturnType<typeof memoryTabIds>;
let standIns = workerStandIns();

const jsonFile = (name: string, value: unknown) => new File([JSON.stringify(value)], name);
const saving = (): DraftPersistence =>
  createDraftPersistence({ ...tabDeps(database, channelHub(), "tab-a"), tabIds });

function blank(): void {
  standIns = workerStandIns();
  setDraftPersistence(createDraftPersistence(tabDeps(memoryDatabase(), channelHub(), "elsewhere")));
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setTaskNewOptions(OPTIONS_ZH);
}

/** Two files; the second one's split, note, review and document are filled in. */
async function fill(): Promise<void> {
  setTaskName("情感分類");
  addDatasetFiles([jsonFile("a.json", RECORDS), jsonFile("b.json", RECORDS)]);
  await finishAll(standIns);
  const id = getTaskNewDraft().files[1]?.id ?? "";
  changeClassification((state) => setColumnKind(state, id, "split", "split"));
  changeClassification((state) => setColumnKind(state, id, "note", "other"));
  changeClassification((state) =>
    setReviewEvidence(reviewed(state, id), id, { id: "evidence", file: proof, kind: "pdf" }),
  );
  await finishAll(standIns);
  setStep("classification");
}

/** Restores this tab's save while the stand-ins read the files again. */
async function restore(): Promise<void> {
  const restoring = restoreTaskNew(ACCOUNT, saving());
  for (let round = 0; round < 6; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await finishAll(standIns);
  }
  await restoring;
  await finishAll(standIns);
}

async function reload(): Promise<void> {
  const before = saving();
  before.scheduleSave(getTaskNewSnapshot(), ACCOUNT);
  await before.flush();
  blank();
  await restore();
}

const restored = (index: number) => {
  const draft = getTaskNewDraft();
  return fileClassification(draft.classification, draft.files[index]?.id ?? "");
};

function refuse(group: string): void {
  database.beforePut = (_key, value) => {
    if (value.type === "files" && value.group === group) {
      throw new DOMException("full", "QuotaExceededError");
    }
  };
}

beforeEach(() => {
  database = memoryDatabase();
  tabIds = memoryTabIds();
  blank();
});

afterEach(() => {
  setDraftPersistence(null);
});

describe("restoring the classification", () => {
  it("重新整理後分類還在: the kinds, the review and the document, and the split is checked again", async () => {
    await fill();

    await reload();

    expect(getTaskNewDraft().step).toBe("classification");
    expect(restored(0).kinds.size).toBe(0);
    expect([...restored(1).kinds]).toEqual([
      ["split", "split"],
      ["note", "other"],
    ]);
    expect(restored(1).review).toMatchObject({
      outcome: "deidentified_before_upload",
      basis: "依 2026-11 的去識別化程序檢查過",
      evidence: { file: proof, kind: "pdf" },
    });
    expect(restored(1).splitChecks.get("split")).toEqual({
      status: "done",
      invalid: 0,
      hasTest: true,
    });
    expect(getRestoreNotices().evidence.size).toBe(0);
  });

  it("keeps the chosen list title and the note of a title that was protected", async () => {
    await fill();
    selectListTitle("id");
    const id = getTaskNewDraft().files[0]?.id ?? "";
    changeClassification((state) => setColumnKind(state, id, "id", "other"));

    await reload();

    expect(getTaskNewDraft().listTitle).toEqual({ field: null, stale: true });
    expect(getTaskNewDraft().classification.revertedTitle).toBe("id");
  });

  it("瀏覽器存不下資料集時重選並重新分類: nothing filled in comes back", async () => {
    refuse("dataset");
    await fill();

    await reload();

    expect(getTaskNewDraft().step).toBe("classification");
    expect(getTaskNewDraft().files).toEqual([]);
    expect(getTaskNewDraft().classification.files.size).toBe(0);
    expect(getRestoreNotices()).toMatchObject({ dataset: true });
    expect(getRestoreNotices().evidence.size).toBe(0);
  });

  it("只有證明文件存不下: the rest is back, and the file is named", async () => {
    refuse("evidence");
    await fill();

    await reload();

    const second = getTaskNewDraft().files[1]?.id ?? "";
    expect(restored(1).kinds.get("note")).toBe("other");
    expect(restored(1).review).toMatchObject({
      outcome: "deidentified_before_upload",
      evidence: null,
    });
    expect(getRestoreNotices().evidence).toEqual(new Set([second]));
    expect(getRestoreNotices().dataset).toBe(false);
  });

  it("還原更新前畫面留下的內容: the four-step page's last step comes back on the classification", async () => {
    await fill();
    const before = saving();
    before.scheduleSave(getTaskNewSnapshot(), ACCOUNT);
    await before.flush();
    const entry = database.entries.get("tab-a");
    if (!isRecord(entry) || !isRecord(entry.draft)) throw new Error("no save");
    const { draft } = entry;
    const { dataset, annotator, reviewer } = Object(entry.fileCounts) as Record<string, number>;
    blank();
    database.entries.set("tab-a", {
      ...entry,
      fileCounts: { dataset, annotator, reviewer },
      draft: {
        ...draft,
        draft: { ...(draft.draft as Record<string, unknown>), step: 4, classification: undefined },
      },
    });
    await restore();

    expect(getTaskNewDraft().step).toBe("classification");
    expect(getTaskNewDraft().taskName).toBe("情感分類");
    expect(getTaskNewDraft().files).toHaveLength(2);
    expect(getTaskNewDraft().classification.files.size).toBe(0);
    expect(getRestoreNotices().evidence.size).toBe(0);
  });
});
