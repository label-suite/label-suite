/**
 * The real browser pieces `draft-persistence.ts` saves through (design D3):
 * IndexedDB `label-suite-task-new` with one object store, this tab's
 * sessionStorage, localStorage, a BroadcastChannel and `pagehide`. Each one the browser
 * forbids (a private window, site data turned off) is left out, and saving
 * quietly does nothing, as when a save cannot be read back. Checked end to
 * end in a real browser; jsdom has none of them.
 *
 * Also the one saving this tab uses, and the app's way to delete the saves of
 * an account no longer signed in.
 */
import {
  DRAFT_DATABASE_NAME,
  createDraftPersistence,
  type ChannelPort,
  type DraftDatabase,
  type DraftObjectStore,
  type DraftPersistence,
  type DraftPersistenceDeps,
  type TabIdStorage,
} from "./draft-persistence";
import { clearContentOfOthers } from "./draft-autosave";
import { endRestoreOfOthers } from "./draft-restore-run";

const OBJECT_STORE = "drafts";

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB request failed"));
    };
  });
}

/** Resolves once the transaction commits; a refused write (quota) rejects. */
function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    const fail = () => {
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    };
    transaction.onerror = fail;
    transaction.onabort = fail;
  });
}

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(DRAFT_DATABASE_NAME, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(OBJECT_STORE);
  };
  return settle(request).then((database) => {
    // Another tab deleting the database must not wait on this connection.
    database.onversionchange = () => {
      database.close();
    };
    return database;
  });
}

function objectStore(database: IDBDatabase): DraftObjectStore {
  const run = async <T>(
    mode: IDBTransactionMode,
    pick: (store: IDBObjectStore) => IDBRequest<T>,
  ) => {
    const transaction = database.transaction(OBJECT_STORE, mode);
    const [result] = await Promise.all([
      settle(pick(transaction.objectStore(OBJECT_STORE))),
      committed(transaction),
    ]);
    return result;
  };
  return {
    get: (key) => run<unknown>("readonly", (store) => store.get(key)),
    put: async (key, value) => {
      await run("readwrite", (store) => store.put(value, key));
    },
    delete: (key) => run("readwrite", (store) => store.delete(key)),
    list: async () => {
      const transaction = database.transaction(OBJECT_STORE, "readonly");
      const store = transaction.objectStore(OBJECT_STORE);
      const [keys, values] = await Promise.all([
        settle(store.getAllKeys()),
        settle<unknown[]>(store.getAll()),
      ]);
      return keys.flatMap((key, i) => (typeof key === "string" ? [{ key, value: values[i] }] : []));
    },
  };
}

function browserDatabase(): DraftDatabase {
  let opening: Promise<IDBDatabase> | null = null;
  return {
    open: async () => {
      if (typeof indexedDB === "undefined") return null;
      opening ??= openDatabase();
      try {
        return objectStore(await opening);
      } catch {
        opening = null;
        return null;
      }
    },
    deleteDatabase: async () => {
      if (typeof indexedDB === "undefined") return;
      const open = opening;
      opening = null;
      (await open?.catch(() => null))?.close();
      await new Promise<void>((resolve) => {
        const request = indexedDB.deleteDatabase(DRAFT_DATABASE_NAME);
        request.onsuccess = () => {
          resolve();
        };
        request.onerror = () => {
          resolve();
        };
        request.onblocked = () => {
          resolve();
        };
      });
    },
  };
}

function browserStorage(name: "sessionStorage" | "localStorage"): TabIdStorage | null {
  try {
    return typeof window === "undefined" ? null : window[name];
  } catch {
    // Reading the storage itself throws where site data is turned off.
    return null;
  }
}

function browserChannel(name: string): ChannelPort | null {
  if (typeof BroadcastChannel === "undefined") return null;
  const channel = new BroadcastChannel(name);
  return {
    postMessage: (message) => {
      channel.postMessage(message);
    },
    listen: (handler) => {
      channel.addEventListener("message", (event: MessageEvent<unknown>) => {
        handler(event.data);
      });
    },
    close: () => {
      channel.close();
    },
  };
}

/** The browser's pieces. */
export function browserDraftPersistenceDeps(): DraftPersistenceDeps {
  return {
    database: browserDatabase(),
    tabIds: browserStorage("sessionStorage"),
    marks: browserStorage("localStorage"),
    channel: browserChannel,
    onPageHide: (listener) => {
      window.addEventListener("pagehide", listener);
    },
  };
}

let current: DraftPersistence | null = null;

/** This tab's saving, made on first use. */
export function getDraftPersistence(): DraftPersistence {
  current ??= createDraftPersistence(browserDraftPersistenceDeps());
  return current;
}

/** For tests: another saving in place of the browser's; null goes back to it. */
export function setDraftPersistence(persistence: DraftPersistence | null): void {
  current = persistence;
}

/**
 * Deletes the saves of every account but `currentAccountId`, or every save
 * when nobody is signed in (design D3; Hard Rule 6). The content in memory
 * goes with them, as does a save still being put back for another account. The
 * app calls it as it opens, so a save an earlier clear could not delete goes
 * now, before anything is read.
 */
export function purgeTaskNewSavedDrafts(currentAccountId: string | null): void {
  endRestoreOfOthers(currentAccountId);
  clearContentOfOthers(currentAccountId);
  const persistence = getDraftPersistence();
  void (currentAccountId === null
    ? persistence.deleteAll()
    : persistence.purgeOthers(currentAccountId));
}
