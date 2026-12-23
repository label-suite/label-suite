/**
 * Saving New Task as it changes, bound to the account that owns the content
 * in memory (design D3; clarification Q6; Hard Rule 6): when another account
 * signs in while that content is still on the page, nothing more is saved
 * until the content is cleared, so the next person can never restore it.
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beginCreateAttempt, succeedCreateAttempt } from "./create/create-attempt-store";
import { pauseTaskNewAutosave, startTaskNewAutosave } from "./draft-autosave";
import { createDraftPersistence, type DraftPersistence } from "./draft-persistence";
import { purgeTaskNewSavedDrafts, setDraftPersistence } from "./draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  memoryTabIds,
  tabDeps,
  type MemoryDatabase,
} from "./draft-persistence.test-helper";
import { restoreTaskNew } from "./draft-restore";
import { ownerOf } from "./draft-saved";
import {
  clearTaskNewDraft,
  getTaskNewDraft,
  resetTaskNewDraft,
  setTaskName,
} from "./task-new-draft-store";

let database: MemoryDatabase;
let tabIds: ReturnType<typeof memoryTabIds>;
let saving: DraftPersistence;

/** The owners of every stored entry. */
function owners(): (string | undefined)[] {
  return [...database.entries.values()].map((value) => ownerOf(value)?.ownerAccountId);
}

/** Lets the 300 ms debounce run and the write finish. */
async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
    await saving.flush();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  database = memoryDatabase();
  tabIds = memoryTabIds();
  saving = createDraftPersistence({ ...tabDeps(database, channelHub(), "tab-a"), tabIds });
  setDraftPersistence(saving);
  resetTaskNewDraft();
  pauseTaskNewAutosave(false);
});

afterEach(() => {
  setDraftPersistence(null);
  vi.useRealTimers();
});

describe("startTaskNewAutosave", () => {
  it("saves a changed page for the account that started it", async () => {
    startTaskNewAutosave("account-a");
    setTaskName("A 的任務");
    await settle();

    expect(owners()).toContain("account-a");
  });

  it("另一個分頁換了帳號: A's content in memory is never saved for B, and B's reload is blank", async () => {
    startTaskNewAutosave("account-a");
    setTaskName("A 的任務");
    await settle();

    // Another tab signed in as B: this tab reads B, deletes A's saves, keeps memory (Q6).
    startTaskNewAutosave("account-b");
    purgeTaskNewSavedDrafts("account-b");
    setTaskName("A 的任務，B 改過");
    await settle();

    expect(owners()).not.toContain("account-b");
    expect(JSON.stringify([...database.entries.values()])).not.toContain("A 的任務");
    resetTaskNewDraft();
    await act(async () => {
      await restoreTaskNew("account-b", saving);
    });
    expect(getTaskNewDraft().taskName).toBe("");
  });

  it("saves nothing once the task is created, though the page still shows its content", async () => {
    startTaskNewAutosave("account-a");
    setTaskName("A 的任務");
    beginCreateAttempt();
    await settle();
    await saving.clear();

    succeedCreateAttempt("T-1");
    await settle();

    expect(database.entries.size).toBe(0);
  });

  it("saves for B again once A's content has been cleared", async () => {
    startTaskNewAutosave("account-a");
    setTaskName("A 的任務");
    await settle();
    startTaskNewAutosave("account-b");

    clearTaskNewDraft();
    setTaskName("B 的任務");
    await settle();

    expect(owners()).toEqual(expect.arrayContaining(["account-b"]));
    expect(owners()).not.toContain("account-a");
  });
});
