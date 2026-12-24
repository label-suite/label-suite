/**
 * Saving New Task for a reload (design D3; clarification Q2, Q6; spec
 * task-creation 「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」「重新整理後
 * 還原到原本那一步」, saving half). The storage, the tab id and the channel are
 * the in-memory stand-ins; a real browser is the end-to-end tests' to check.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BLANK_CLASSIFICATION,
  setReviewEvidence,
  startSplitCheck,
} from "../dataset-classification/classification-state";
import { classified, reviewed } from "../dataset-classification/classification.test-helper";
import { startTaskNewAutosave } from "./draft-autosave";
import type { CreateAttempt } from "./create/create-attempt-store";
import {
  SAVE_DELAY_MS,
  TAB_ID_KEY,
  createDraftPersistence,
  toSavedDraft,
  type DraftPersistence,
  type TaskNewSnapshot,
} from "./draft-persistence";
import { purgeTaskNewSavedDrafts, setDraftPersistence } from "./draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  tabDeps,
  type MemoryDatabase,
} from "./draft-persistence.test-helper";
import { ownerOf, type SavedEntry } from "./draft-saved";
import { getTaskNewDraft, resetTaskNewDraft, setTaskName } from "./task-new-draft-store";
import { BLANK_DRAFT, type DraftFile } from "./draft-transitions";
import type { GuidelinesState } from "./guidelines/task-new-guidelines-store";
import type { StartupState } from "./startup/task-new-startup-store";

const OWNER = "account-a";
const OTHER = "account-b";

const dataset = new File(["[{}]"], "data.json");
const guide = new File(["%PDF-"], "guide.pdf");
const rubric = new File(["# r"], "rubric.md");

const proof = new File(["%PDF-p"], "proof.pdf");

const datasetRow: DraftFile = {
  id: "file-1",
  file: dataset,
  name: "data.json",
  size: dataset.size,
  status: "ready",
  progress: 100,
  candidates: [],
  summaries: new Map(),
};

const STARTUP: StartupState = {
  samplingRaw: "13",
  edited: true,
  prefilled: 12,
  isolationEnabled: false,
};

const GUIDELINES: GuidelinesState = {
  annotator: { text: "先讀完整句", files: [{ id: "g-1", file: guide, kind: "pdf" }] },
  reviewer: { text: "", files: [{ id: "g-2", file: rubric, kind: "markdown" }] },
  forceDisplay: true,
};

const ATTEMPT: CreateAttempt = {
  key: "key-1",
  expectedAccountId: OWNER,
  phase: "submitting",
  sent: true,
  lastError: "failed",
  lastProblem: null,
  lastRefusal: null,
  createdTaskId: null,
};

const SNAPSHOT: TaskNewSnapshot = {
  draft: {
    ...BLANK_DRAFT,
    step: "startup",
    taskName: "情感分類",
    files: [datasetRow],
    classification: setReviewEvidence(
      startSplitCheck(
        reviewed(classified(BLANK_CLASSIFICATION, "file-1", { split: "split" }), "file-1"),
        { fileId: "file-1", column: "split" },
        7,
      ),
      "file-1",
      { id: "evidence", file: proof, kind: "pdf" },
    ),
  },
  startup: STARTUP,
  guidelines: GUIDELINES,
  attempt: ATTEMPT,
};

let database: MemoryDatabase;
let channel: ReturnType<typeof channelHub>;

function tab(id: string): { persistence: DraftPersistence; deps: ReturnType<typeof tabDeps> } {
  const deps = tabDeps(database, channel, id);
  return { persistence: createDraftPersistence(deps), deps };
}

async function saveNow(persistence: DraftPersistence, owner = OWNER): Promise<void> {
  persistence.scheduleSave(SNAPSHOT, owner);
  await persistence.flush();
}

beforeEach(() => {
  database = memoryDatabase();
  channel = channelHub();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saving and reading back", () => {
  it("reads back what was saved, with the dataset and both groups' files", async () => {
    const { persistence, deps } = tab("tab-a");

    await saveNow(persistence);
    const loaded = await persistence.load(OWNER);

    expect(deps.tabIds.getItem(TAB_ID_KEY)).toBe("tab-a");
    expect(loaded).toEqual({
      savedAt: 1_000,
      draft: toSavedDraft(SNAPSHOT),
      files: { dataset: [dataset], annotator: [guide], reviewer: [rubric], evidence: [proof] },
    });
  });

  it("keeps the File objects out of the saved draft and the sending state out entirely", () => {
    const saved = toSavedDraft(SNAPSHOT);

    expect(saved.attempt).toEqual({ key: "key-1", expectedAccountId: OWNER });
    expect(JSON.stringify(saved.attempt)).not.toContain("submitting");
    expect(saved.guidelines.annotator).toEqual({
      text: "先讀完整句",
      files: [{ id: "g-1", kind: "pdf", name: "guide.pdf" }],
    });
  });

  it("keeps only what was chosen and typed: no record value the Worker derived is saved", () => {
    const withViews: TaskNewSnapshot = {
      ...SNAPSHOT,
      draft: {
        ...SNAPSHOT.draft,
        dataset: {
          ...SNAPSHOT.draft.dataset,
          objectArrayColumns: ["SECRET-VALUE-COLUMN"],
          filesWithoutRecords: ["SECRET-VALUE-FILE"],
        },
        prefill: { ...SNAPSHOT.draft.prefill, basis: "basis-1", fileIds: ["SECRET-VALUE-ID"] },
      },
    };

    const saved = toSavedDraft(withViews);

    expect(JSON.stringify(saved)).not.toContain("SECRET-VALUE");
    expect(Object.keys(saved.draft).sort()).toEqual([
      "categoryKeys",
      "classification",
      "configEditor",
      "dialogue",
      "inputTypeKey",
      "itemNames",
      "itemNamesBasis",
      "listTitle",
      "outputSettings",
      "outputTypeKeys",
      "prefill",
      "sourcePath",
      "sourceRoles",
      "step",
      "taskName",
    ]);
    expect(saved.draft.prefill).toEqual({ basis: "basis-1" });
  });

  it("keeps each file's classification by position, its document apart and no check of the split", () => {
    const second = { ...datasetRow, id: "file-2" };
    const saved = toSavedDraft({
      ...SNAPSHOT,
      draft: { ...SNAPSHOT.draft, files: [second, datasetRow] },
    });

    expect(saved.draft.classification).toEqual({
      files: [
        null,
        {
          kinds: new Map([["split", "split"]]),
          outcome: "deidentified_before_upload",
          basis: "依 2026-11 的去識別化程序檢查過",
          evidence: 0,
        },
      ],
      sourceChanged: false,
      revertedTitle: null,
    });
  });

  it("只有證明文件存不下 (saving half): the refused documents leave everything else saved", async () => {
    database.beforePut = (_key, value) => {
      if (value.type === "files" && value.group === "evidence") {
        throw new DOMException("full", "QuotaExceededError");
      }
    };
    const { persistence } = tab("tab-a");

    await saveNow(persistence);

    expect((await persistence.load(OWNER))?.files).toEqual({
      dataset: [dataset],
      annotator: [guide],
      reviewer: [rubric],
      evidence: null,
    });
  });

  it("is nothing for a tab that never saved", async () => {
    const { persistence } = tab("tab-a");

    expect(await persistence.load(OWNER)).toBeNull();
  });

  it("換了帳號後重新整理從空白開始 (saving half): another owner's save is deleted and nothing comes back", async () => {
    const { persistence } = tab("tab-a");
    await saveNow(persistence);

    expect(await persistence.load(OTHER)).toBeNull();
    expect(database.entries.size).toBe(0);
  });

  it("資料集沒存下時其餘照常還原 (saving half): a QuotaExceededError on the dataset keeps the rest", async () => {
    database.beforePut = (_key, value) => {
      if (value.type === "files" && value.group === "dataset") {
        throw new DOMException("full", "QuotaExceededError");
      }
    };
    const { persistence } = tab("tab-a");

    await saveNow(persistence);
    const loaded = await persistence.load(OWNER);

    expect(loaded?.draft).toEqual(toSavedDraft(SNAPSHOT));
    expect(loaded?.files).toEqual({
      dataset: null,
      annotator: [guide],
      reviewer: [rubric],
      evidence: [proof],
    });
  });

  it("writes only once for changes within 300 ms, and at once on pagehide", async () => {
    vi.useFakeTimers();
    let pageHide: () => void = () => undefined;
    const deps = {
      ...tabDeps(database, channel, "tab-a"),
      onPageHide: (listener: () => void) => {
        pageHide = listener;
      },
    };
    const persistence = createDraftPersistence(deps);
    const puts = vi.fn<(key: string, value: SavedEntry) => void>();
    database.beforePut = puts;

    persistence.scheduleSave(SNAPSHOT, OWNER);
    persistence.scheduleSave({ ...SNAPSHOT, startup: { ...STARTUP, samplingRaw: "14" } }, OWNER);
    await vi.advanceTimersByTimeAsync(299);
    expect(puts).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const drafts = puts.mock.calls.filter(
      ([, value]: [string, SavedEntry]) => value.type === "draft",
    );
    expect(drafts).toHaveLength(1);

    puts.mockClear();
    persistence.scheduleSave(SNAPSHOT, OWNER);
    pageHide();
    await vi.advanceTimersByTimeAsync(0);
    expect(puts).toHaveBeenCalled();
  });

  it("writes the files again only when a file was added or removed", async () => {
    const { persistence } = tab("tab-a");
    const groups: string[] = [];
    database.beforePut = (_key, value) => {
      if (value.type === "files") groups.push(value.group);
    };

    await saveNow(persistence);
    persistence.scheduleSave({ ...SNAPSHOT, startup: { ...STARTUP, samplingRaw: "9" } }, OWNER);
    await persistence.flush();

    expect(groups).toEqual(["dataset", "annotator", "reviewer", "evidence"]);
  });
});

describe("clearing", () => {
  it("清除後讀不到: clearing deletes this tab's save and its tab id", async () => {
    const { persistence, deps } = tab("tab-a");
    await saveNow(persistence);

    await persistence.clear();

    expect(await persistence.load(OWNER)).toBeNull();
    expect(database.entries.size).toBe(0);
    expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
  });

  it("says whether the save is gone, and that there was none to clear", async () => {
    const { persistence } = tab("tab-a");
    expect(await persistence.clear()).toBe(true);
    await saveNow(persistence);

    expect(await persistence.clear()).toBe(true);
  });

  describe("a save the browser refuses to delete", () => {
    const refuse = () => {
      throw new DOMException("refused", "UnknownError");
    };

    /** Tab A's save after a clear the browser refused; the marks outlive the tab. */
    async function leftOver() {
      const a = tab("tab-a");
      await saveNow(a.persistence);
      database.beforeDelete = refuse;
      expect(await a.persistence.clear()).toBe(false);
      expect(database.entries.size).toBeGreaterThan(0);
      return a.deps.marks;
    }

    /** The platform opened again with the marks, optionally as a copy of the old tab. */
    function reopened(marks: ReturnType<typeof tabDeps>["marks"], tabId?: string) {
      const deps = { ...tabDeps(database, channel, "tab-b"), marks };
      if (tabId !== undefined) deps.tabIds.setItem(TAB_ID_KEY, tabId);
      return createDraftPersistence(deps);
    }

    it("暫存清不掉: it goes the next time the platform is opened", async () => {
      const marks = await leftOver();
      database.beforeDelete = () => undefined;

      await reopened(marks).purgeOthers(OWNER);

      expect(database.entries.size).toBe(0);
      expect(marks.values.size).toBe(0);
    });

    it("下次仍然清不掉: it is not read, not even under the same tab id", async () => {
      const marks = await leftOver();

      const again = reopened(marks, "tab-a");
      await again.purgeOthers(OWNER);

      expect(await again.load(OWNER)).toBeNull();
      expect(marks.values.size).toBe(1);
    });

    it("is deleted before anything is read when New Task is opened first", async () => {
      const marks = await leftOver();
      database.beforeDelete = () => undefined;

      expect(await reopened(marks, "tab-a").load(OWNER)).toBeNull();

      expect(database.entries.size).toBe(0);
    });

    it("leaves the saves of this account's other tabs alone", async () => {
      const marks = await leftOver();
      database.beforeDelete = () => undefined;
      await saveNow(tab("tab-c").persistence);

      await reopened(marks).purgeOthers(OWNER);

      expect([...database.entries.keys()].every((key) => key.startsWith("tab-c"))).toBe(true);
      expect(database.entries.size).toBeGreaterThan(0);
    });
  });

  it("a save still waiting is dropped by clearing", async () => {
    vi.useFakeTimers();
    const { persistence } = tab("tab-a");

    persistence.scheduleSave(SNAPSHOT, OWNER);
    await persistence.clear();
    await vi.advanceTimersByTimeAsync(300);

    expect(database.entries.size).toBe(0);
  });

  describe("while a save is under way", () => {
    /** Holds one database step until the returned function is called. */
    function hold(step: "open" | "put"): { reached: Promise<void>; release: () => void } {
      let release: () => void = () => undefined;
      let reach: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const reached = new Promise<void>((resolve) => {
        reach = resolve;
      });
      const wait = async () => {
        reach();
        await gate;
      };
      const open = database.open;
      database.open = async () => {
        if (step === "open") await wait();
        const store = await open();
        if (store === null || step === "open") return store;
        return {
          ...store,
          put: async (key, value) => {
            await wait();
            await store.put(key, value);
          },
        };
      };
      return { reached, release };
    }

    it.each(["open", "put"] as const)(
      "clearing leaves neither a save nor a tab id when it was held at %s",
      async (step) => {
        const { persistence, deps } = tab("tab-a");
        const { reached, release } = hold(step);
        persistence.scheduleSave(SNAPSHOT, OWNER);
        const saving = persistence.flush();
        await reached;

        const clearing = persistence.clear();
        release();

        expect(await clearing).toBe(true);
        expect(database.entries.size).toBe(0);
        expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
        await saving;
        expect(database.entries.size).toBe(0);
        expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
      },
    );

    it("signing out leaves neither a save nor a tab id", async () => {
      const { persistence, deps } = tab("tab-a");
      const { reached, release } = hold("open");
      persistence.scheduleSave(SNAPSHOT, OWNER);
      const saving = persistence.flush();
      await reached;

      const deleting = persistence.deleteAll();
      release();
      await Promise.all([deleting, saving]);

      expect(database.entries.size).toBe(0);
      expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
    });

    it("what is filled in after the clearing is saved whole, its files included", async () => {
      const { persistence } = tab("tab-a");
      const { reached, release } = hold("put");
      persistence.scheduleSave(SNAPSHOT, OWNER);
      void persistence.flush();
      await reached;
      void persistence.clear();
      release();

      await saveNow(persistence);

      expect((await persistence.load(OWNER))?.files).toEqual({
        dataset: [dataset],
        annotator: [guide],
        reviewer: [rubric],
        evidence: [proof],
      });
    });

    it("a read that ends after the clearing answers with nothing", async () => {
      const { persistence } = tab("tab-a");
      await saveNow(persistence);
      const { reached, release } = hold("open");

      const loading = persistence.load(OWNER);
      await reached;
      void persistence.clear();
      release();

      expect(await loading).toBeNull();
    });
  });

  it("orphan cleanup keeps this tab's first save, made while it waited for the answers", async () => {
    const { persistence, deps } = tab("tab-a");
    let answer: () => void = () => undefined;
    deps.wait = () =>
      new Promise((resolve) => {
        answer = resolve;
      });

    const cleaning = persistence.cleanOrphans(OWNER);
    await Promise.resolve();
    await Promise.resolve();
    persistence.scheduleSave(SNAPSHOT, OWNER);
    const saving = persistence.flush();
    answer();
    await Promise.all([cleaning, saving]);

    expect(await persistence.load(OWNER)).not.toBeNull();
  });

  it("deletes another tab's save that no tab answers for within 300 ms, keeping the one that answers", async () => {
    const a = tab("tab-a");
    const b = tab("tab-b");
    const c = tab("tab-c");
    await saveNow(a.persistence);
    await saveNow(b.persistence);
    await saveNow(c.persistence);
    // Closing tab C's browser tab runs no code; its port simply goes away.
    c.deps.tabIds.values.clear();

    await a.persistence.cleanOrphans(OWNER);

    const tabs = new Set([...database.entries.values()].map((value) => ownerOf(value)?.tabId));
    expect(tabs).toEqual(new Set(["tab-a", "tab-b"]));
  });

  it("orphan cleanup also deletes a save of another account", async () => {
    const a = tab("tab-a");
    const b = tab("tab-b");
    await saveNow(a.persistence);
    await saveNow(b.persistence, OTHER);

    await a.persistence.cleanOrphans(OWNER);

    expect(await b.persistence.load(OTHER)).toBeNull();
    expect(await a.persistence.load(OWNER)).not.toBeNull();
  });

  it("登入狀態結束時整個資料庫刪掉: signing out deletes the whole database and the tab id", async () => {
    const { persistence, deps } = tab("tab-a");
    await saveNow(persistence);

    await persistence.deleteAll();

    expect(database.deleted).toBe(1);
    expect(database.entries.size).toBe(0);
    expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
  });

  it("purgeOthers deletes only saves another account owns", async () => {
    const a = tab("tab-a");
    const b = tab("tab-b");
    await saveNow(a.persistence, OWNER);
    await saveNow(b.persistence, OTHER);

    await a.persistence.purgeOthers(OTHER);

    expect(await a.persistence.load(OWNER)).toBeNull();
    expect(await b.persistence.load(OTHER)).not.toBeNull();
  });

  it("a save still waiting for the earlier account is not written once another one is signed in", async () => {
    const { persistence } = tab("tab-a");
    persistence.scheduleSave(SNAPSHOT, OWNER);

    await persistence.purgeOthers(OTHER);
    await persistence.flush();

    expect(database.entries.size).toBe(0);
  });

  it("does nothing when the browser has no database", async () => {
    const { persistence, deps } = tab("tab-a");
    database.open = () => Promise.resolve(null);

    await saveNow(persistence);

    expect(await persistence.load(OWNER)).toBeNull();
    expect(deps.tabIds.getItem(TAB_ID_KEY)).toBeNull();
  });
});

describe("另開的瀏覽器分頁讀不到保存: a browser tab opened as a copy of another", () => {
  /** A page starting in a browser tab whose sessionStorage already holds `id`. */
  function opened(id: string, makes: string) {
    const deps = tabDeps(database, channel, makes);
    deps.tabIds.setItem(TAB_ID_KEY, id);
    return { persistence: createDraftPersistence(deps), deps };
  }

  it("starts empty under an id of its own, and neither overwrites the other", async () => {
    const original = tab("tab-a");
    await saveNow(original.persistence);

    const copy = opened("tab-a", "tab-copy");
    expect(await copy.persistence.load(OWNER)).toBeNull();
    copy.persistence.scheduleSave(
      { ...SNAPSHOT, draft: { ...SNAPSHOT.draft, taskName: "另一個" } },
      OWNER,
    );
    await copy.persistence.flush();

    expect(copy.deps.tabIds.getItem(TAB_ID_KEY)).toBe("tab-copy");
    expect(original.deps.tabIds.getItem(TAB_ID_KEY)).toBe("tab-a");
    expect((await original.persistence.load(OWNER))?.draft).toEqual(toSavedDraft(SNAPSHOT));
    expect((await copy.persistence.load(OWNER))?.draft).toMatchObject({
      draft: { taskName: "另一個" },
    });
  });

  it("clearing the copy leaves the original's save alone, even at once", async () => {
    const original = tab("tab-a");
    await saveNow(original.persistence);

    expect(await opened("tab-a", "tab-copy").persistence.clear()).toBe(true);

    expect(await original.persistence.load(OWNER)).not.toBeNull();
  });

  it("the original still restores after a reload while the copy is open", async () => {
    const original = tab("tab-a");
    await saveNow(original.persistence);
    const copy = opened("tab-a", "tab-copy");
    await saveNow(copy.persistence);
    // The reload ends the old page: it answers nobody any more.
    original.deps.tabIds.values.clear();

    expect(await opened("tab-a", "unused").persistence.load(OWNER)).not.toBeNull();
  });

  it("two copies starting at the same moment: exactly one keeps the save", async () => {
    const original = tab("tab-a");
    await saveNow(original.persistence);
    original.deps.tabIds.values.clear();

    const loaded = await Promise.all(
      [opened("tab-a", "one"), opened("tab-a", "two")].map(({ persistence }) =>
        persistence.load(OWNER),
      ),
    );

    expect(loaded.filter((entry) => entry !== null)).toHaveLength(1);
  });

  it("a reload nobody answers restores after 300 ms, and at once without a channel", async () => {
    const waits: number[] = [];
    await saveNow(tab("tab-a").persistence);
    const reloaded = (port: typeof channel | (() => null)) => {
      const deps = { ...tabDeps(database, channelHub(), "unused"), channel: port };
      deps.tabIds.setItem(TAB_ID_KEY, "tab-a");
      deps.wait = (ms) => {
        waits.push(ms);
        return Promise.resolve();
      };
      return createDraftPersistence(deps);
    };

    expect(await reloaded(channelHub()).load(OWNER)).not.toBeNull();
    expect(waits).toEqual([SAVE_DELAY_MS]);
    expect(await reloaded(() => null).load(OWNER)).not.toBeNull();
    expect(waits).toHaveLength(1);
  });
});

describe("purgeTaskNewSavedDrafts", () => {
  afterEach(() => {
    setDraftPersistence(null);
  });

  it("deletes only the saves another account owns, through this tab's saving", async () => {
    const a = tab("tab-a");
    const b = tab("tab-b");
    await saveNow(a.persistence, OWNER);
    await saveNow(b.persistence, OTHER);
    setDraftPersistence(b.persistence);

    purgeTaskNewSavedDrafts(OTHER);
    await b.persistence.flush();

    expect(await a.persistence.load(OWNER)).toBeNull();
    expect(await b.persistence.load(OTHER)).not.toBeNull();
  });

  it("clears the content in memory of another account, and leaves the current one's alone", async () => {
    const { persistence } = tab("tab-a");
    setDraftPersistence(persistence);
    resetTaskNewDraft();
    startTaskNewAutosave(OWNER);
    setTaskName("情感分類");

    purgeTaskNewSavedDrafts(OWNER);
    expect(getTaskNewDraft().taskName).toBe("情感分類");

    purgeTaskNewSavedDrafts(OTHER);
    await persistence.flush();
    expect(getTaskNewDraft().taskName).toBe("");
  });

  it("deletes the whole database when nobody is signed in", async () => {
    const { persistence } = tab("tab-a");
    await saveNow(persistence);
    setDraftPersistence(persistence);

    purgeTaskNewSavedDrafts(null);
    await persistence.flush();

    expect(database.deleted).toBe(1);
  });
});

describe("when the browser's storage fails", () => {
  /** A database whose every operation is refused. */
  function brokenDatabase(): MemoryDatabase {
    const broken = memoryDatabase();
    const refuse = () => Promise.reject(new Error("refused"));
    broken.open = () => Promise.resolve({ get: refuse, put: refuse, delete: refuse, list: refuse });
    broken.deleteDatabase = refuse;
    return broken;
  }

  it("never fails the page: saving, clearing, cleaning and deleting all settle", async () => {
    database = brokenDatabase();
    const { persistence } = tab("tab-a");

    await saveNow(persistence);
    await expect(persistence.clear()).resolves.toBe(false);
    await expect(persistence.purgeOthers(OWNER)).resolves.toBeUndefined();
    await expect(persistence.cleanOrphans(OWNER)).resolves.toBeUndefined();
    await expect(persistence.deleteAll()).resolves.toBeUndefined();
    expect(await persistence.load(OWNER)).toBeNull();
  });

  it("cleans nothing when the database cannot be opened", async () => {
    const { persistence } = tab("tab-a");
    await saveNow(persistence);
    const opened = database.open;
    database.open = () => Promise.resolve(null);

    await persistence.purgeOthers(OTHER);

    database.open = opened;
    expect(await persistence.load(OWNER)).not.toBeNull();
  });

  it("附件讀不回: a group whose files entry is gone, unreadable or short reads back as null", async () => {
    const { persistence } = tab("tab-a");
    await saveNow(persistence);

    database.entries.delete("tab-a/annotator");
    database.entries.delete("tab-a/evidence");
    database.entries.set("tab-a/reviewer", { type: "files", files: [] });
    const store = await database.open();
    const read = store?.get;
    if (store === null || read === undefined) throw new Error("no store");
    store.get = (key) =>
      key === "tab-a/dataset" ? Promise.reject(new Error("unreadable")) : read(key);
    database.open = () => Promise.resolve(store);

    expect((await persistence.load(OWNER))?.files).toEqual({
      dataset: null,
      annotator: null,
      reviewer: null,
      evidence: null,
    });
  });

  it("reads a save without its file counts as having no files back", async () => {
    const { persistence } = tab("tab-a");
    await saveNow(persistence);
    const meta = database.entries.get("tab-a");
    database.entries.set("tab-a", { ...Object(meta), fileCounts: null });

    expect((await persistence.load(OWNER))?.files).toEqual({
      dataset: null,
      annotator: null,
      reviewer: null,
      evidence: null,
    });
  });
});

describe("the browser's defaults", () => {
  it("makes a UUID tab id, stamps the time, and waits 300 ms for other tabs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-12-16T08:00:00Z"));
    const { tabIds, marks } = tabDeps(database, channel, "unused");
    const persistence = createDraftPersistence({ database, tabIds, marks, channel });

    persistence.scheduleSave(SNAPSHOT, OWNER);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await persistence.flush();
    const cleaning = persistence.cleanOrphans(OWNER);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await cleaning;

    expect(tabIds.getItem(TAB_ID_KEY)).toMatch(/^[0-9a-f-]{36}$/);
    expect((await persistence.load(OWNER))?.savedAt).toBe(
      Date.parse("2026-12-16T08:00:00Z") + SAVE_DELAY_MS,
    );
  });
});
