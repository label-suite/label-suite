/**
 * Saving New Task for a reload (design D3; clarification Q2, Q6; ui-design
 * §狀態管理「重新整理後還原用的保存」). The browser tab's id lives in
 * sessionStorage (it survives a reload, not a closed tab, and another tab has
 * its own); the content lives in IndexedDB under that id, for the account that
 * saved it only. The dataset and the attachments are kept as `File`s in their
 * own entries, written only when one is added or removed, so a group the
 * browser refuses to store is marked unsaved while the rest is kept.
 *
 * Only this file reaches browser storage, and only through the injected
 * database, tab-id storage and channel; `draft-persistence-browser.ts` gives
 * the real ones. A closed tab runs no code, so each New Task opening asks the
 * other tabs over a BroadcastChannel which saves are theirs and deletes the
 * rest; a page that starts with a tab id first asks whether an open tab holds
 * it, and starts empty when one does (draft-tabs.ts). Every step runs after
 * the one before it, and a clear ends whatever was asked for before it: a save
 * already under way writes nothing more, a read answers with nothing, and what
 * was written by then is deleted. A save the browser refuses to delete is
 * remembered by its tab id (draft-uncleared.ts) and deleted before anything is
 * read the next time; while that fails too, it is never read back.
 */
import {
  FILE_GROUPS,
  fileKey,
  filesOf,
  isFileList,
  isRecord,
  ownerOf,
  sameFiles,
  toSavedDraft,
  type FileGroup,
  type SavedEntry,
  type TaskNewSnapshot,
} from "./draft-saved";
import { DraftTabs } from "./draft-tabs";
import { rememberUncleared, unclearedTabs } from "./draft-uncleared";

export { toSavedDraft };
export type { FileGroup, SavedDraft, SavedEntry, TaskNewSnapshot } from "./draft-saved";

/** The sessionStorage key of this browser tab's id. */
export const TAB_ID_KEY = "labelSuite.taskNew.tabId";

/** The IndexedDB database's name, also the channel's. */
export const DRAFT_DATABASE_NAME = "label-suite-task-new";

/** How long changes wait before one write, and how long tabs have to answer. */
export const SAVE_DELAY_MS = 300;

/** The object store the entries live in. */
export interface DraftObjectStore {
  /** The entry under `key`, unchecked. */
  get: (key: string) => Promise<unknown>;
  /** Stores an entry; rejects when the browser refuses it. */
  put: (key: string, value: SavedEntry) => Promise<void>;
  /** Deletes an entry. */
  delete: (key: string) => Promise<void>;
  /** Every entry, unchecked. */
  list: () => Promise<{ key: string; value: unknown }[]>;
}

/** The database: opening it (null when the browser has none) and deleting it. */
export interface DraftDatabase {
  /** Opens the object store; null when the browser forbids it. */
  open: () => Promise<DraftObjectStore | null>;
  /** Deletes the whole database. */
  deleteDatabase: () => Promise<void>;
}

/** The part of sessionStorage the tab id needs. */
export interface TabIdStorage {
  /** Reads a key. */
  getItem: (key: string) => string | null;
  /** Writes a key. */
  setItem: (key: string, value: string) => void;
  /** Removes a key. */
  removeItem: (key: string) => void;
}

/** A BroadcastChannel as this file uses it. */
export interface ChannelPort {
  /** Sends to every other tab. */
  postMessage: (message: unknown) => void;
  /** Hears every other tab's messages. */
  listen: (handler: (message: unknown) => void) => void;
  /** Stops. */
  close: () => void;
}

/** What the saving goes through. */
export interface DraftPersistenceDeps {
  /** The database. */
  database: DraftDatabase;
  /** sessionStorage; null when the browser forbids it. */
  tabIds: TabIdStorage | null;
  /** localStorage, for the tab ids whose saves could not be deleted; null when forbidden. */
  marks: TabIdStorage | null;
  /** Opens a channel by name; null when the browser has none. */
  channel: (name: string) => ChannelPort | null;
  /** A new tab id. */
  makeId?: () => string;
  /** Now, in epoch milliseconds. */
  now?: () => number;
  /** Waits `ms`. */
  wait?: (ms: number) => Promise<void>;
  /** Calls `listener` when the page is being hidden for good. */
  onPageHide?: (listener: () => void) => void;
}

/** What a reload reads back. */
export interface LoadedDraft {
  /** When it was saved. */
  savedAt: number;
  /** The content, unchecked: the restoring side checks it. */
  draft: unknown;
  /** Each group's files; null when they were not stored or cannot be read. */
  files: Record<FileGroup, File[] | null>;
}

/** This browser tab's saving. */
export interface DraftPersistence {
  /** Saves `snapshot` for `ownerAccountId` once changes settle for 300 ms. */
  scheduleSave: (snapshot: TaskNewSnapshot, ownerAccountId: string) => void;
  /** Writes a waiting save now. */
  flush: () => Promise<void>;
  /** Reads this tab's save; another account's is deleted and nothing comes back. */
  load: (currentAccountId: string) => Promise<LoadedDraft | null>;
  /**
   * Deletes this tab's save and forgets the tab id; false when the browser
   * refused, so the save is still there until the platform is opened again.
   */
  clear: () => Promise<boolean>;
  /** Deletes saves no open tab answers for, and every other account's. */
  cleanOrphans: (currentAccountId: string) => Promise<void>;
  /** Deletes every save another account owns. */
  purgeOthers: (currentAccountId: string) => Promise<void>;
  /** Deletes the whole database and forgets the tab id. */
  deleteAll: () => Promise<void>;
}

type FileRecord<T> = Record<FileGroup, T>;

const NONE_UNSAVED: FileRecord<boolean> = {
  dataset: false,
  annotator: false,
  reviewer: false,
  evidence: false,
};

function flag(value: unknown, group: FileGroup): boolean {
  return isRecord(value) && value[group] === true;
}

/** One browser tab's saving; see the file comment. */
class TabDraftPersistence implements DraftPersistence {
  private queue: Promise<unknown> = Promise.resolve();
  private pending: { snapshot: TaskNewSnapshot; owner: string } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The files last written per group, so unchanged files are not written again. */
  private written: Partial<FileRecord<readonly File[]>> = {};
  /** Counts the clears; a step asked for before the last one changes nothing more. */
  private generation = 0;
  private readonly tabs: DraftTabs;
  /** The tab id this page started with, when another open tab turned out to hold it. */
  private notMine: string | null = null;

  constructor(private readonly deps: DraftPersistenceDeps) {
    this.tabs = new DraftTabs({
      openPort: () => deps.channel(DRAFT_DATABASE_NAME),
      tabId: () => this.tabId(),
      waitForAnswers: () => (deps.wait ?? wait)(SAVE_DELAY_MS),
    });
    // A tab with a save from before a reload answers for it at once, and
    // touches it only once it is known to be its own.
    const id = this.tabId();
    if (id !== null) this.queue = this.claim(id);
    deps.onPageHide?.(() => {
      void this.flush();
    });
  }

  scheduleSave(snapshot: TaskNewSnapshot, owner: string): void {
    this.pending = { snapshot, owner };
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush();
    }, SAVE_DELAY_MS);
  }

  flush(): Promise<void> {
    const waiting = this.pending;
    this.cancelPending();
    if (waiting === null) return this.settled();
    const { generation } = this;
    return this.enqueue(() => this.save(waiting.snapshot, waiting.owner, generation)).catch(
      () => undefined,
    );
  }

  load(currentAccountId: string): Promise<LoadedDraft | null> {
    const { generation } = this;
    return this.enqueue(() => this.read(currentAccountId))
      .then((loaded) => (generation === this.generation ? loaded : null))
      .catch(() => null);
  }

  clear(): Promise<boolean> {
    const id = this.forget();
    if (id === null) return this.settled().then(() => true);
    return this.enqueue(async () => {
      if (id === this.notMine) return true;
      const cleared = await this.deleteWhere((tab) => tab !== id).catch(() => false);
      if (!cleared) rememberUncleared(this.deps.marks, [...unclearedTabs(this.deps.marks), id]);
      return cleared;
    });
  }

  async cleanOrphans(currentAccountId: string): Promise<void> {
    // Without a database there is nothing to clean, and no channel is opened for it.
    if ((await this.deps.database.open().catch(() => null)) === null) return;
    const others = await this.tabs.others();
    // This tab's id is read as each entry is looked at: its first save may just have made it.
    const keep = (tab: string, owner: string) =>
      owner === currentAccountId && (tab === this.tabId() || others.has(tab));
    await this.enqueue(() => this.deleteWhere(keep)).catch(() => false);
  }

  purgeOthers(currentAccountId: string): Promise<void> {
    if (this.pending !== null && this.pending.owner !== currentAccountId) this.cancelPending();
    const keep = (_tab: string, owner: string) => owner === currentAccountId;
    return this.enqueue(async () => {
      await this.finishClears();
      await this.deleteWhere(keep);
    }).catch(() => undefined);
  }

  deleteAll(): Promise<void> {
    this.forget();
    return this.enqueue(() => this.deps.database.deleteDatabase()).catch(() => undefined);
  }

  /** Deletes the saves an earlier clear could not; the ones that stay are still remembered. */
  private async finishClears(): Promise<void> {
    const left = unclearedTabs(this.deps.marks);
    if (left.length === 0) return;
    const cleared = await this.deleteWhere((tab) => !left.includes(tab)).catch(() => false);
    if (cleared) rememberUncleared(this.deps.marks, []);
  }

  /** Keeps `id` unless another open tab holds it; then this tab has none yet. */
  private async claim(id: string): Promise<void> {
    if (await this.tabs.claim(id)) return;
    this.notMine = id;
    if (this.tabId() === id) this.deps.tabIds?.removeItem(TAB_ID_KEY);
  }

  private tabId(): string | null {
    return this.deps.tabIds?.getItem(TAB_ID_KEY) ?? null;
  }

  /** Ends what is waiting or under way and drops the tab id; returns the id it had. */
  private forget(): string | null {
    this.generation += 1;
    this.cancelPending();
    const id = this.tabId();
    this.written = {};
    this.deps.tabIds?.removeItem(TAB_ID_KEY);
    return id;
  }

  private cancelPending(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
  }

  private settled(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  /** Runs `step` after every earlier one; a failure never stops the next. */
  private enqueue<T>(step: () => Promise<T>): Promise<T> {
    const run = this.queue.then(step, step);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async save(snapshot: TaskNewSnapshot, owner: string, generation: number): Promise<void> {
    const store = await this.deps.database.open();
    if (store === null || this.deps.tabIds === null || generation !== this.generation) return;
    const id = this.tabId() ?? (this.deps.makeId ?? (() => crypto.randomUUID()))();
    this.deps.tabIds.setItem(TAB_ID_KEY, id);
    this.tabs.open();
    const files = filesOf(snapshot);
    const previous = await store.get(id);
    const unsaved = { ...NONE_UNSAVED };
    for (const group of FILE_GROUPS) {
      if (sameFiles(this.written[group], files[group])) {
        unsaved[group] = isRecord(previous) && flag(previous.unsaved, group);
        continue;
      }
      unsaved[group] = !(await writeGroup(store, { id, owner, group, files: files[group] }));
      if (generation !== this.generation) return;
      this.written = { ...this.written, [group]: files[group] };
    }
    if (generation !== this.generation) return;
    await store.put(id, {
      type: "draft",
      tabId: id,
      ownerAccountId: owner,
      savedAt: (this.deps.now ?? Date.now)(),
      draft: toSavedDraft(snapshot),
      fileCounts: {
        dataset: files.dataset.length,
        annotator: files.annotator.length,
        reviewer: files.reviewer.length,
        evidence: files.evidence.length,
      },
      unsaved,
    });
  }

  private async read(currentAccountId: string): Promise<LoadedDraft | null> {
    await this.finishClears();
    const id = this.tabId();
    const store = await this.deps.database.open();
    if (id === null || store === null || unclearedTabs(this.deps.marks).includes(id)) return null;
    const meta = await store.get(id);
    const owner = ownerOf(meta);
    if (!isRecord(meta) || owner === null || typeof meta.savedAt !== "number") return null;
    if (owner.ownerAccountId !== currentAccountId) {
      await this.deleteWhere((tab) => tab !== id);
      return null;
    }
    const files: FileRecord<File[] | null> = {
      dataset: null,
      annotator: null,
      reviewer: null,
      evidence: null,
    };
    for (const group of FILE_GROUPS) files[group] = await readGroup(store, id, meta, group);
    return { savedAt: meta.savedAt, draft: meta.draft, files };
  }

  /** Deletes every entry `keep` does not hold on to; false without a database to look in. */
  private async deleteWhere(keep: (tab: string, owner: string) => boolean): Promise<boolean> {
    const store = await this.deps.database.open();
    if (store === null) return false;
    for (const { key, value } of await store.list()) {
      const owner = ownerOf(value);
      if (owner === null || !keep(owner.tabId, owner.ownerAccountId)) await store.delete(key);
    }
    return true;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Writes one group's files (deletes the entry for none); false when the browser refused. */
async function writeGroup(
  store: DraftObjectStore,
  entry: { id: string; owner: string; group: FileGroup; files: File[] },
): Promise<boolean> {
  const { id, owner, group, files } = entry;
  const key = fileKey(id, group);
  try {
    if (files.length === 0) await store.delete(key);
    else await store.put(key, { type: "files", tabId: id, ownerAccountId: owner, group, files });
    return true;
  } catch {
    await store.delete(key).catch(() => undefined);
    return false;
  }
}

/** One group's files as saved; null when they were not stored or do not read back whole. */
async function readGroup(
  store: DraftObjectStore,
  id: string,
  meta: Readonly<Record<string, unknown>>,
  group: FileGroup,
): Promise<File[] | null> {
  const count = isRecord(meta.fileCounts) ? meta.fileCounts[group] : undefined;
  if (flag(meta.unsaved, group) || typeof count !== "number") return null;
  if (count === 0) return [];
  const entry = await store.get(fileKey(id, group)).catch(() => undefined);
  const files = isRecord(entry) ? entry.files : undefined;
  return isFileList(files) && files.length === count ? files : null;
}

/** Creates this tab's saving over `deps`. */
export function createDraftPersistence(deps: DraftPersistenceDeps): DraftPersistence {
  return new TabDraftPersistence(deps);
}
