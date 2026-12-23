/**
 * The browser pieces of New Task's reload save (design D3; clarification Q2):
 * IndexedDB, this tab's sessionStorage, the BroadcastChannel and `pagehide`,
 * each also when the browser forbids it. jsdom has no IndexedDB and no
 * package is added for one, so a small stand-in below follows the
 * request/transaction events the adapter listens to; a real browser is the
 * end-to-end tests' to check.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BLANK_DRAFT } from "./draft-transitions";
import { createDraftPersistence, TAB_ID_KEY, type TaskNewSnapshot } from "./draft-persistence";
import {
  browserDraftPersistenceDeps,
  getDraftPersistence,
  purgeTaskNewSavedDrafts,
  setDraftPersistence,
} from "./draft-persistence-browser";
import { ownerOf } from "./draft-saved";

/** One request: its result or error arrives as an event on a later microtask. */
class StandInRequest {
  result: unknown = undefined;
  error: Error | null = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onupgradeneeded: (() => void) | null = null;
  onblocked: (() => void) | null = null;

  answer(result: unknown, error: Error | null = null): this {
    queueMicrotask(() => {
      this.result = result;
      this.error = error;
      if (error === null) this.onsuccess?.();
      else this.onerror?.();
    });
    return this;
  }
}

/** The IndexedDB stand-in: one database of one store, with switches to make it fail. */
class StandInIndexedDB {
  readonly records = new Map<string, unknown>();
  exists = false;
  failOpen = false;
  blockDelete = false;
  closed = 0;
  refusePut: (value: unknown) => boolean = () => false;
  refuseDelete = false;

  open(): StandInRequest {
    const request = new StandInRequest();
    if (this.failOpen) return request.answer(undefined, new Error("forbidden"));
    const database = {
      transaction: () => this.transaction(),
      close: () => {
        this.closed += 1;
      },
      onversionchange: null,
      createObjectStore: () => undefined,
    };
    queueMicrotask(() => {
      if (!this.exists) {
        this.exists = true;
        request.result = database;
        request.onupgradeneeded?.();
      }
    });
    return request.answer(database);
  }

  deleteDatabase(): StandInRequest {
    const request = new StandInRequest();
    queueMicrotask(() => {
      this.records.clear();
      this.exists = false;
      if (this.blockDelete) request.onblocked?.();
      else request.onsuccess?.();
    });
    return request;
  }

  private transaction() {
    const transaction = {
      error: null as Error | null,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      objectStore: () => store,
    };
    const finish = (request: StandInRequest, result: unknown, error: Error | null = null) => {
      request.answer(result, error);
      queueMicrotask(() => {
        queueMicrotask(() => {
          transaction.error = error;
          if (error === null) transaction.oncomplete?.();
          else transaction.onabort?.();
        });
      });
      return request;
    };
    const store = {
      get: (key: string) => finish(new StandInRequest(), this.records.get(key)),
      put: (value: unknown, key: string) => {
        if (this.refusePut(value)) {
          return finish(
            new StandInRequest(),
            undefined,
            new DOMException("full", "QuotaExceededError"),
          );
        }
        this.records.set(key, value);
        return finish(new StandInRequest(), key);
      },
      delete: (key: string) => {
        if (this.refuseDelete) {
          return finish(new StandInRequest(), undefined, new DOMException("no", "UnknownError"));
        }
        this.records.delete(key);
        return finish(new StandInRequest(), undefined);
      },
      getAllKeys: () => new StandInRequest().answer([...this.records.keys(), 7]),
      getAll: () => new StandInRequest().answer([...this.records.values(), "not mine"]),
    };
    return transaction;
  }
}

/** A BroadcastChannel stand-in: a message reaches every other channel of the same name. */
class StandInChannel extends EventTarget {
  static open: StandInChannel[] = [];

  constructor(readonly name: string) {
    super();
    StandInChannel.open.push(this);
  }

  postMessage(data: unknown): void {
    for (const other of StandInChannel.open) {
      if (other === this || other.name !== this.name) continue;
      queueMicrotask(() => other.dispatchEvent(new MessageEvent("message", { data })));
    }
  }

  close(): void {
    StandInChannel.open = StandInChannel.open.filter((channel) => channel !== this);
  }
}

const SNAPSHOT: TaskNewSnapshot = {
  draft: {
    ...BLANK_DRAFT,
    step: "labelConfig",
    taskName: "情感分類",
    files: [
      {
        id: "file-1",
        file: new File(["[{}]"], "data.json"),
        name: "data.json",
        size: 4,
        status: "ready",
        progress: 100,
        candidates: [],
        summaries: new Map(),
      },
    ],
  },
  startup: { samplingRaw: "", edited: false, prefilled: null, isolationEnabled: true },
  guidelines: {
    annotator: { text: "", files: [] },
    reviewer: { text: "", files: [] },
    forceDisplay: false,
  },
  attempt: {
    key: null,
    expectedAccountId: "account-a",
    phase: "idle",
    sent: false,
    lastError: null,
    lastProblem: null,
    lastRefusal: null,
    createdTaskId: null,
  },
};

let idb: StandInIndexedDB;

/** Lets the stand-ins' events run. */
async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
}

beforeEach(() => {
  idb = new StandInIndexedDB();
  vi.stubGlobal("indexedDB", idb);
  vi.stubGlobal("BroadcastChannel", StandInChannel);
  StandInChannel.open = [];
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setDraftPersistence(null);
  window.sessionStorage.clear();
});

describe("browserDraftPersistenceDeps", () => {
  it("saves into IndexedDB under this tab's sessionStorage id and reads it back", async () => {
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());

    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();
    const loaded = await persistence.load("account-a");

    expect(window.sessionStorage.getItem(TAB_ID_KEY)).toMatch(/^[0-9a-f-]{36}$/);
    expect(loaded?.files.dataset?.map((file) => file.name)).toEqual(["data.json"]);
    expect([...idb.records.values()].map((value) => ownerOf(value)?.ownerAccountId)).toEqual([
      "account-a",
      "account-a",
    ]);
  });

  it("資料集沒存下: a write the browser refuses (quota) leaves the rest saved", async () => {
    idb.refusePut = (value) =>
      ownerOf(value) !== null && Reflect.get(Object(value), "type") === "files";
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());

    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();

    expect((await persistence.load("account-a"))?.files.dataset).toBeNull();
  });

  it("does nothing without IndexedDB: no save, no tab id, nothing to read", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());

    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();
    await persistence.cleanOrphans("account-a");
    await persistence.deleteAll();

    expect(await persistence.load("account-a")).toBeNull();
    expect(window.sessionStorage.getItem(TAB_ID_KEY)).toBeNull();
  });

  it("a database the browser will not open saves nothing, and opening is tried again later", async () => {
    idb.failOpen = true;
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());
    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();
    expect(idb.records.size).toBe(0);

    idb.failOpen = false;
    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();

    expect(idb.records.size).toBeGreaterThan(0);
  });

  it("暫存清不掉: the browser refuses the delete, and the next opening of the platform clears it", async () => {
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());
    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();
    idb.refuseDelete = true;

    expect(await persistence.clear()).toBe(false);

    expect(idb.records.size).toBeGreaterThan(0);
    // Only the tab's id is remembered outside the database, never its content.
    expect(JSON.stringify(Object.entries(window.localStorage))).not.toMatch(/情感分類|data\.json/);

    // A new browser tab: sessionStorage is gone, localStorage is not.
    window.sessionStorage.clear();
    idb.refuseDelete = false;
    setDraftPersistence(createDraftPersistence(browserDraftPersistenceDeps()));
    purgeTaskNewSavedDrafts("account-a");

    expect(await getDraftPersistence().load("account-a")).toBeNull();
    expect(idb.records.size).toBe(0);
    expect(window.localStorage).toHaveLength(0);
  });

  it("skips entries it did not write when cleaning", async () => {
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());
    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();

    await persistence.purgeOthers("account-a");

    expect(idb.records.size).toBe(2);
  });

  it("登入狀態結束: deletes the whole database, closing this tab's connection, even when blocked", async () => {
    idb.blockDelete = true;
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());
    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();

    await persistence.deleteAll();

    expect(idb.records.size).toBe(0);
    expect(idb.closed).toBe(1);
    expect(window.sessionStorage.getItem(TAB_ID_KEY)).toBeNull();
  });

  it("works without sessionStorage where site data is turned off: nothing is saved", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());

    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();

    expect(idb.records.size).toBe(0);
  });

  it("keeps the save of another open tab that answers over the channel, and drops an unclaimed one", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const other = createDraftPersistence(browserDraftPersistenceDeps());
    other.scheduleSave(SNAPSHOT, "account-a");
    await other.flush();
    const otherTab = window.sessionStorage.getItem(TAB_ID_KEY);
    idb.records.set("gone-tab", { type: "draft", tabId: "gone-tab", ownerAccountId: "account-a" });
    // This tab has its own id; the other tab keeps answering with its own.
    window.sessionStorage.setItem(TAB_ID_KEY, "this-tab");
    const otherTabIds = {
      getItem: () => otherTab,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    createDraftPersistence({ ...browserDraftPersistenceDeps(), tabIds: otherTabIds });
    const mine = createDraftPersistence(browserDraftPersistenceDeps());

    const cleaning = mine.cleanOrphans("account-a");
    await settle();
    await vi.advanceTimersByTimeAsync(300);
    await cleaning;
    vi.useRealTimers();

    const tabs = [...idb.records.values()].map((value) => ownerOf(value)?.tabId);
    expect(tabs).toContain(otherTab);
    expect(tabs).not.toContain("gone-tab");
  });

  it("cleans without a channel where the browser has none: only this tab's own save stays", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());
    persistence.scheduleSave(SNAPSHOT, "account-a");
    await persistence.flush();
    idb.records.set("gone-tab", { type: "draft", tabId: "gone-tab", ownerAccountId: "account-a" });

    const cleaning = persistence.cleanOrphans("account-a");
    await settle();
    await vi.advanceTimersByTimeAsync(300);
    await cleaning;
    vi.useRealTimers();

    expect([...idb.records.keys()]).not.toContain("gone-tab");
    expect(idb.records.size).toBe(2);
  });

  it("writes a waiting save at once when the page is hidden for good", async () => {
    const persistence = createDraftPersistence(browserDraftPersistenceDeps());
    persistence.scheduleSave(SNAPSHOT, "account-a");

    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() => {
      expect(idb.records.size).toBeGreaterThan(0);
    });
    await persistence.flush();
  });
});

describe("getDraftPersistence", () => {
  it("makes this tab's saving once and gives the same one after", () => {
    setDraftPersistence(null);

    expect(getDraftPersistence()).toBe(getDraftPersistence());
  });
});
