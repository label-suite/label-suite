/**
 * What New Task keeps in the browser for a reload, as a journey reads it: this
 * tab's sessionStorage and the IndexedDB saves; and the browser's own question
 * before a changed page is left.
 */
import type { Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";

/** The sessionStorage key of a browser tab's id. */
export const TAB_ID_KEY = "labelSuite.taskNew.tabId";

/** Waits until the reload save, written 300 ms after the last change, holds `text`. */
export async function saveHolds(page: Page, text: string): Promise<void> {
  await expect.poll(() => browserStorage(page)).toContain(text);
}

/** Every value of this tab's sessionStorage and of every IndexedDB store, as one text. */
export async function browserStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    // JSON leaves out what a Map holds and a File's name.
    const readable = (_key: string, value: unknown): unknown => {
      if (value instanceof Map) return [...value.entries()];
      return value instanceof File ? value.name : value;
    };
    const dump = (name: string) =>
      new Promise<string[]>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => {
          reject(opening.error ?? new Error(`cannot open ${name}`));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          const stores = Array.from(db.objectStoreNames);
          if (stores.length === 0) {
            db.close();
            resolve([]);
            return;
          }
          const transaction = db.transaction(stores, "readonly");
          const values: string[] = [];
          for (const store of stores) {
            const all = transaction.objectStore(store).getAll();
            all.onsuccess = () => {
              values.push(JSON.stringify(all.result, readable));
            };
          }
          transaction.oncomplete = () => {
            db.close();
            resolve(values);
          };
          transaction.onerror = () => {
            reject(transaction.error ?? new Error(`cannot read ${name}`));
          };
        };
      });
    const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
    const contents = await Promise.all(
      databases.flatMap((database) => (database.name === undefined ? [] : [dump(database.name)])),
    );
    return [JSON.stringify({ ...window.sessionStorage }), ...contents.flat()].join("\n");
  });
}

/** How many records the reload database holds; 0 when it does not exist. */
export async function savedRecords(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
    if (!databases.some((database) => database.name === "label-suite-task-new")) return 0;
    return new Promise<number>((resolve, reject) => {
      const opening = indexedDB.open("label-suite-task-new");
      opening.onerror = () => {
        reject(opening.error ?? new Error("cannot open"));
      };
      opening.onsuccess = () => {
        const db = opening.result;
        const stores = Array.from(db.objectStoreNames);
        if (stores.length === 0) {
          db.close();
          resolve(0);
          return;
        }
        const counting = db
          .transaction(stores, "readonly")
          .objectStore(stores[0] ?? "")
          .count();
        counting.onsuccess = () => {
          db.close();
          resolve(counting.result);
        };
      };
    });
  });
}

/** Answers every `beforeunload` question with continue and records that one was asked. */
export function answerUnload(page: Page): { asked: () => number } {
  let asked = 0;
  page.on("dialog", (dialog) => {
    if (dialog.type() === "beforeunload") asked += 1;
    void dialog.accept();
  });
  return { asked: () => asked };
}
