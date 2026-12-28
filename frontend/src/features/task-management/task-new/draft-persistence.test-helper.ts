/**
 * In-memory stand-ins for what `draft-persistence.ts` saves through (design
 * D3): jsdom has no IndexedDB and no BroadcastChannel, and no package is added
 * for them. Real IndexedDB, sessionStorage and F5 are checked end to end.
 */
import type {
  ChannelPort,
  DraftDatabase,
  DraftObjectStore,
  DraftPersistenceDeps,
  SavedEntry,
  TabIdStorage,
} from "./draft-persistence";

/** One in-memory database the test can look into. */
export interface MemoryDatabase extends DraftDatabase {
  /** The entries, by key. */
  entries: Map<string, unknown>;
  /** Called before each put; throw to fail it. */
  beforePut: (key: string, value: SavedEntry) => void;
  /** Called before each delete; throw to fail it. */
  beforeDelete: (key: string) => void;
  /** How many times the whole database was deleted. */
  deleted: number;
}

/** A database that keeps its entries in a map. */
export function memoryDatabase(): MemoryDatabase {
  const entries = new Map<string, unknown>();
  const store: DraftObjectStore = {
    get: (key) => Promise.resolve(entries.get(key)),
    put: (key, value) => {
      database.beforePut(key, value);
      entries.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      try {
        database.beforeDelete(key);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error("refused"));
      }
      entries.delete(key);
      return Promise.resolve();
    },
    list: () => Promise.resolve([...entries].map(([key, value]) => ({ key, value }))),
  };
  const database: MemoryDatabase = {
    entries,
    beforePut: () => undefined,
    beforeDelete: () => undefined,
    deleted: 0,
    open: () => Promise.resolve(store),
    deleteDatabase: () => {
      entries.clear();
      database.deleted += 1;
      return Promise.resolve();
    },
  };
  return database;
}

/** A sessionStorage stand-in for one browser tab. */
export function memoryTabIds(): TabIdStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

/**
 * A BroadcastChannel hub shared by the tabs of one test: a message reaches
 * every other port of the same name, never its sender, as the real one does.
 */
export function channelHub(): (name: string) => ChannelPort {
  const ports: { name: string; handlers: ((message: unknown) => void)[] }[] = [];
  return (name) => {
    const port = { name, handlers: [] as ((message: unknown) => void)[] };
    ports.push(port);
    return {
      postMessage: (message) => {
        for (const other of ports) {
          if (other === port || other.name !== name) continue;
          for (const handler of other.handlers) {
            queueMicrotask(() => {
              handler(message);
            });
          }
        }
      },
      listen: (handler) => {
        port.handlers.push(handler);
      },
      close: () => {
        ports.splice(ports.indexOf(port), 1);
      },
    };
  };
}

/** The pieces of one tab, with a wait that only lets queued messages through. */
export function tabDeps(
  database: MemoryDatabase,
  channel: (name: string) => ChannelPort,
  id: string,
): DraftPersistenceDeps & {
  tabIds: ReturnType<typeof memoryTabIds>;
  marks: ReturnType<typeof memoryTabIds>;
} {
  return {
    database,
    tabIds: memoryTabIds(),
    marks: memoryTabIds(),
    channel,
    makeId: () => id,
    now: () => 1_000,
    wait: () => new Promise((resolve) => setTimeout(resolve, 0)),
    onPageHide: () => undefined,
  };
}
