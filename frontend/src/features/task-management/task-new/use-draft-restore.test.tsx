/**
 * What ends a restore that is still reading (design D3; spec task-creation
 * 「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」): the page being
 * cleared, signing out, or another account. Nothing it read afterwards goes
 * into the page, and the next opening reads for itself. The save's reading is
 * held in the in-memory database, the files' reading in the Worker stand-ins.
 */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getCreateAttempt } from "./create/create-attempt-store";
import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "./dataset/worker-stand-in.test-helper";
import { getTaskNewSnapshot } from "./draft-later-steps";
import { createDraftPersistence, type DraftPersistence } from "./draft-persistence";
import { purgeTaskNewSavedDrafts, setDraftPersistence } from "./draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  memoryTabIds,
  tabDeps,
  type MemoryDatabase,
} from "./draft-persistence.test-helper";
import { ownerOf } from "./draft-saved";
import { getGuidelinesState, setGuidelineText } from "./guidelines/task-new-guidelines-store";
import { getRestoreNotices } from "./restore-notice-store";
import {
  addDatasetFiles,
  clearTaskNewDraft,
  getTaskNewDraft,
  isTaskNewDirty,
  resetTaskNewDraft,
  setTaskName,
  setTaskNewOptions,
  useTaskNewDraft,
  type TaskNewDraft,
} from "./task-new-draft-store";
import { OPTIONS_ZH } from "./task-new-fixtures.test-helper";
import { useDraftRestore } from "./use-draft-restore";

const A = "account-a";
const B = "account-b";
const NAME = "A 的任務";

let database: MemoryDatabase;
let tabIds: ReturnType<typeof memoryTabIds>;
let saving: DraftPersistence;
let standIns: WorkerStandIns;
/** The page's content before anything is put back. */
let blank: TaskNewDraft;
/** Every text the page has drawn since the reload. */
let drawn: string[];
let watching: MutationObserver;

/** The page: the skeleton while a save is put back, then the task name. */
function Page({ accountId }: { accountId: string | null }) {
  const pending = useDraftRestore(accountId);
  const { taskName } = useTaskNewDraft();
  return pending ? <p>讀取中</p> : <p>名稱「{taskName}」</p>;
}

/** Holds the database until the returned function is called. */
function holdDatabase(): () => void {
  const open = database.open;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  database.open = () => gate.then(open);
  return () => {
    database.open = open;
    release();
  };
}

/** Lets everything queued run, the files' Workers included. */
async function settle(): Promise<void> {
  for (let round = 0; round < 6; round += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await finishAll(standIns);
    });
  }
}

/** A blank page in the same browser tab, as after F5. */
function blankPage(): void {
  standIns = workerStandIns();
  setDraftPersistence(createDraftPersistence(tabDeps(memoryDatabase(), channelHub(), "elsewhere")));
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setTaskNewOptions(OPTIONS_ZH);
  clearTaskNewDraft();
  blank = getTaskNewDraft();
  saving = createDraftPersistence({ ...tabDeps(database, channelHub(), "tab-a"), tabIds });
  setDraftPersistence(saving);
}

beforeEach(async () => {
  database = memoryDatabase();
  tabIds = memoryTabIds();
  blankPage();
  setTaskName(NAME);
  setGuidelineText("annotator", NAME);
  addDatasetFiles([new File([JSON.stringify([{ id: 1, text: NAME }])], "a.json")]);
  await finishAll(standIns);
  saving.scheduleSave(getTaskNewSnapshot(), A);
  await saving.flush();
  blankPage();
  drawn = [];
  watching = new MutationObserver(() => {
    drawn.push(document.body.textContent);
  });
  watching.observe(document.body, { childList: true, subtree: true, characterData: true });
});

afterEach(() => {
  watching.disconnect();
  cleanup();
  resetTaskNewDraft();
  setDraftPersistence(null);
});

function expectNothingBack(): void {
  expect(isTaskNewDirty()).toBe(false);
  expect(getTaskNewDraft()).toEqual(blank);
  expect(getRestoreNotices().dataset).toBe(false);
  expect(getGuidelinesState().annotator.text).toBe("");
  expect(drawn.join("\n")).not.toContain(NAME);
}

describe("a restore nobody ends", () => {
  it("puts the save back, and the page is not shown before", async () => {
    render(<Page accountId={A} />);
    expect(screen.getByText("讀取中")).toBeInTheDocument();

    await settle();

    expect(screen.getByText(`名稱「${NAME}」`)).toBeInTheDocument();
  });
});

describe("the page is cleared while the restore is reading", () => {
  it("the tab is closed while the save is read: it ends later and changes nothing", async () => {
    const release = holdDatabase();
    const { unmount } = render(<Page accountId={A} />);
    await act(async () => {
      await Promise.resolve();
    });

    unmount();
    clearTaskNewDraft();
    release();
    await settle();

    expectNothingBack();
    expect(database.entries.size).toBe(0);
  });

  it("the tab is closed while the files are read: nothing is put back over the blank page", async () => {
    const { unmount } = render(<Page accountId={A} />);
    await waitFor(() => {
      expect(isTaskNewDirty()).toBe(true);
    });

    unmount();
    clearTaskNewDraft();
    await settle();

    expectNothingBack();
  });

  it("New Task opened again at once is a blank page that can be saved", async () => {
    const release = holdDatabase();
    render(<Page accountId={A} />).unmount();
    clearTaskNewDraft();

    render(<Page accountId={A} />);
    release();
    await settle();

    expect(screen.getByText("名稱「」")).toBeInTheDocument();
    expectNothingBack();
    act(() => {
      setTaskName("新的任務");
    });
    await act(async () => {
      await saving.flush();
    });
    expect(database.entries.size).toBeGreaterThan(0);
  });

  it("the page itself shows the blank first step when it stays open", async () => {
    const release = holdDatabase();
    render(<Page accountId={A} />);

    act(clearTaskNewDraft);
    release();
    await settle();

    expect(screen.getByText("名稱「」")).toBeInTheDocument();
    expectNothingBack();
  });
});

describe("the account changes while the restore is reading", () => {
  it("while the save is read: the page is blank for the new account and the save is gone", async () => {
    const release = holdDatabase();
    const { rerender } = render(<Page accountId={A} />);

    rerender(<Page accountId={B} />);
    release();
    await settle();

    expect(screen.getByText("名稱「」")).toBeInTheDocument();
    expectNothingBack();
    expect(database.entries.size).toBe(0);
  });

  it("while the files are read: what was already put back goes, the expected account with it", async () => {
    const { rerender } = render(<Page accountId={A} />);
    await waitFor(() => {
      expect(isTaskNewDirty()).toBe(true);
    });

    rerender(<Page accountId={B} />);
    await settle();

    expect(screen.getByText("名稱「」")).toBeInTheDocument();
    expectNothingBack();
    expect(getCreateAttempt().expectedAccountId).toBeNull();
  });

  it.each([B, null])("while New Task is not shown, and %s is signed in now", async (next) => {
    const release = holdDatabase();
    render(<Page accountId={A} />).unmount();

    purgeTaskNewSavedDrafts(next);
    release();
    await settle();

    expectNothingBack();
    expect(database.entries.size).toBe(0);
  });

  it("what the new account fills in is saved as its own", async () => {
    const release = holdDatabase();
    const { rerender } = render(<Page accountId={A} />);
    rerender(<Page accountId={B} />);
    release();
    await settle();

    act(() => {
      setTaskName("B 的任務");
    });
    await act(async () => {
      await saving.flush();
    });

    const owners = [...database.entries.values()].map((value) => ownerOf(value)?.ownerAccountId);
    expect(new Set(owners)).toEqual(new Set([B]));
  });
});

describe("the account changes after the restore", () => {
  it("clears the content from the page, the memory and the save", async () => {
    const { rerender } = render(<Page accountId={A} />);
    await settle();

    rerender(<Page accountId={B} />);
    purgeTaskNewSavedDrafts(B);
    await settle();

    expect(screen.getByText("名稱「」")).toBeInTheDocument();
    expect(isTaskNewDirty()).toBe(false);
    expect(getTaskNewDraft()).toEqual(blank);
    expect(database.entries.size).toBe(0);
  });

  it("clears content restored while New Task is not shown", async () => {
    render(<Page accountId={A} />).unmount();
    await settle();
    expect(isTaskNewDirty()).toBe(true);

    purgeTaskNewSavedDrafts(B);
    render(<Page accountId={B} />);
    await settle();

    expect(screen.getByText("名稱「」")).toBeInTheDocument();
    expect(database.entries.size).toBe(0);
  });

  it("keeps it for the same account", async () => {
    const { unmount } = render(<Page accountId={A} />);
    await settle();
    unmount();

    purgeTaskNewSavedDrafts(A);
    render(<Page accountId={A} />);
    await settle();

    expect(screen.getByText(`名稱「${NAME}」`)).toBeInTheDocument();
    expect(database.entries.size).toBeGreaterThan(0);
  });
});
