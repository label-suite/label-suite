/**
 * Bringing New Task back after a reload (design D3; ui-design §重新整理後的還原,
 * E7, E11, C3; clarification Q2; spec task-creation 「重新整理後還原原本那一步與全部內容」
 * 「同一次建立帶同一個識別」). The save goes into an in-memory database through
 * the real saving; a reload is a fresh mount on a blank store over the same
 * database and tab id. A real browser's IndexedDB and F5 are the end-to-end
 * tests' to check.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import {
  setColumnKind,
  setReviewBasis,
  setReviewEvidence,
  setReviewOutcome,
} from "../dataset-classification/classification-state";
import { changeClassification } from "./classification/classification-store";
import { getCreateAttempt } from "./create/create-attempt-store";
import {
  createdResponse,
  createErrorResponse,
  createTaskHandler,
} from "./create/create-task.test-helper";
import { finishAll } from "./dataset/worker-stand-in.test-helper";
import { createDraftPersistence, type DraftPersistence } from "./draft-persistence";
import { setDraftPersistence } from "./draft-persistence-browser";
import {
  channelHub,
  memoryDatabase,
  memoryTabIds,
  tabDeps,
  type MemoryDatabase,
} from "./draft-persistence.test-helper";
import {
  addGuidelineFiles,
  setForceDisplay,
  setGuidelineText,
} from "./guidelines/task-new-guidelines-store";
import { setSamplingRaw } from "./startup/task-new-startup-store";
import { getTaskNewDraft, setStep } from "./task-new-draft-store";
import { optionsHandler } from "./task-new-fixtures.test-helper";
import {
  reachStep,
  recordsFile,
  renderTaskNewHost,
  type TaskNewHost,
} from "./task-new-host.test-helper";

const ACCOUNT = "account-a";

let database: MemoryDatabase;
let hub: ReturnType<typeof channelHub>;
let tabIds: ReturnType<typeof memoryTabIds>;

/** This browser tab's saving over the shared database and tab id. */
function saving(): DraftPersistence {
  return createDraftPersistence({ ...tabDeps(database, hub, "tab-a"), tabIds });
}

/** Fills the page, then saves what the autosave queued. */
async function fillAndSave(fill: (host: TaskNewHost) => Promise<void>): Promise<void> {
  const before = saving();
  setDraftPersistence(before);
  const host = await renderTaskNewHost(ACCOUNT);
  await fill(host);
  await act(async () => {
    await before.flush();
  });
}

/** Unmounts and mounts again on a blank store, as F5 does; the save is left alone. */
async function reload(account = ACCOUNT): Promise<TaskNewHost> {
  cleanup();
  // The old page is gone with F5: it answers no other tab any more.
  hub = channelHub();
  setDraftPersistence(createDraftPersistence(tabDeps(memoryDatabase(), hub, "elsewhere")));
  const host = await renderTaskNewHost(account, {
    beforeRender: () => {
      setDraftPersistence(saving());
    },
    waitForStepOne: false,
  });
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await finishAll(host.standIns);
    });
  }
  await waitFor(() => {
    expect(screen.queryByTestId("task-new-skeleton")).toBeNull();
  });
  return host;
}

async function startupWith13(host: TaskNewHost): Promise<void> {
  await reachStep(host, "startup");
  act(() => {
    setSamplingRaw("13");
  });
}

/** On the classification with `text` public, the review filled in and a.pdf attached. */
async function classificationHalfDone(host: TaskNewHost): Promise<void> {
  await reachStep(host, "classification");
  act(() => {
    const id = getTaskNewDraft().files[0]?.id ?? "";
    changeClassification((state) => setColumnKind(state, id, "text", "public"));
    changeClassification((state) => setReviewOutcome(state, id, "no_sensitive_content"));
    changeClassification((state) => setReviewBasis(state, id, "逐筆看過"));
    changeClassification((state) =>
      setReviewEvidence(state, id, {
        id: "evidence",
        file: new File(["%PDF-1"], "a.pdf"),
        kind: "pdf",
      }),
    );
  });
}

/** Makes the browser refuse one group's files. */
function refuse(group: string): void {
  database.beforePut = (_key, value) => {
    if (value.type === "files" && value.group === group) {
      throw new DOMException("full", "QuotaExceededError");
    }
  };
}

async function guidelinesFilled(host: TaskNewHost): Promise<void> {
  await reachStep(host, "guidelines");
  act(() => {
    setGuidelineText("annotator", "先讀完整句");
    addGuidelineFiles("annotator", [new File(["%PDF-1"], "guide.pdf")]);
    setForceDisplay(true);
  });
}

beforeEach(() => {
  database = memoryDatabase();
  hub = channelHub();
  tabIds = memoryTabIds();
  server.use(optionsHandler());
});

afterEach(() => {
  setDraftPersistence(null);
});

describe("重新整理後還原原本那一步與全部內容", () => {
  it("重新整理後還原到原本那一步: 啟動設定 with the count, and step one is back with its name, count and file", async () => {
    await fillAndSave(startupWith13);

    const host = await reload();

    expect(screen.getByRole("heading", { level: 2, name: "啟動設定" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toHaveValue(13);
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
    act(() => {
      setStep("basicInfo");
    });
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("任務");
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveAccessibleDescription(
      "2 / 100",
    );
    expect(screen.getAllByTestId("dataset-file-row")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "單一標籤" })).toHaveAttribute("aria-checked", "true");
    expect(getTaskNewDraft().dataset.profile?.total).toBe(100);
    expect(host.notices).toEqual([]);
  });

  it("標記說明的內容也還原: the guideline, guide.pdf and force display", async () => {
    await fillAndSave(guidelinesFilled);

    await reload();

    expect(screen.getByRole("heading", { level: 2, name: "標記說明" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
    const group = screen.getByRole("region", { name: "提供給標記員" });
    expect(within(group).getByText("guide.pdf")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "開始標記前強制顯示" })).toBeChecked();
  });

  it("資料集沒存下時其餘照常還原: the note above the card, and Next held", async () => {
    refuse("dataset");
    await fillAndSave(startupWith13);

    await reload();

    expect(screen.getByRole("spinbutton", { name: "每回合抽樣筆數" })).toHaveValue(13);
    expect(screen.getByTestId("dataset-restore-notice")).toHaveTextContent(
      "重新整理後需要重新選擇資料集檔案。",
    );
    expect(screen.getByTestId("step-one-banner")).toHaveTextContent(
      "重新整理後需要重新選擇資料集檔案。",
    );
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
  });

  it("附件沒存下時其餘照常還原: the group's note, and Create task can still be pressed", async () => {
    refuse("annotator");
    await fillAndSave(guidelinesFilled);

    await reload();

    const group = screen.getByRole("region", { name: "提供給標記員" });
    expect(within(group).getByTestId("attachment-restore-notice")).toHaveTextContent(
      "重新整理後需要重新上傳這一組的附件。",
    );
    expect(screen.getByRole("textbox", { name: "標記說明內容" })).toHaveValue("先讀完整句");
    expect(screen.getByRole("button", { name: "建立任務" })).toBeEnabled();
  });

  it("重新整理後分類還在: the kinds, the review and a.pdf; what was not chosen is still 請選擇", async () => {
    await fillAndSave(classificationHalfDone);

    await reload();

    expect(screen.getByRole("heading", { level: 2, name: "欄位分類" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "text 的分類" })).toHaveValue("public");
    expect(screen.getByRole("combobox", { name: "id 的分類" })).toHaveDisplayValue("請選擇");
    expect(screen.getByRole("radio", { name: "這個檔案沒有個資或敏感內容" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "審查依據" })).toHaveValue("逐筆看過");
    expect(screen.getByText("a.pdf")).toBeInTheDocument();
  });

  it("瀏覽器存不下資料集時重選並重新分類: the upload area is on this step, all unclassified", async () => {
    refuse("dataset");
    await fillAndSave(classificationHalfDone);

    const host = await reload();

    expect(screen.getByRole("heading", { level: 2, name: "欄位分類" })).toBeInTheDocument();
    expect(screen.getByTestId("dataset-restore-notice")).toHaveTextContent(
      "重新整理後需要重新選擇資料集檔案。",
    );
    expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
    expect(screen.queryByTestId("dataset-classification")).toBeNull();

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await host.user.upload(input, recordsFile(3));
    await act(async () => {
      await finishAll(host.standIns);
    });

    expect(screen.getByTestId("dataset-file-row")).toHaveTextContent("rows-3.json");
    expect(screen.getByRole("combobox", { name: "text 的分類" })).toHaveDisplayValue("請選擇");
    expect(screen.getByRole("textbox", { name: "審查依據" })).toHaveValue("");
    expect(screen.queryByTestId("dataset-restore-notice")).toBeNull();
  });

  it("只有證明文件存不下: the note names the file, and Next can be pressed", async () => {
    refuse("evidence");
    await fillAndSave(async (host) => {
      await classificationHalfDone(host);
      act(() => {
        const id = getTaskNewDraft().files[0]?.id ?? "";
        changeClassification((state) => setColumnKind(state, id, "id", "public"));
      });
    });

    await reload();

    expect(
      screen.getByText("重新整理後需要重新附上「rows-100.json」的證明文件。不附也可以繼續。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "審查依據" })).toHaveValue("逐筆看過");
    expect(screen.getByRole("button", { name: "下一步" })).toBeEnabled();
  });

  it("保存讀不回時從空白開始: no message", async () => {
    await fillAndSave(startupWith13);
    database.open = () => Promise.reject(new Error("broken"));

    await reload();

    expect(await screen.findByRole("heading", { level: 2, name: "基本資料" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("dataset-restore-notice")).toBeNull();
  });

  it("換了帳號後重新整理從空白開始", async () => {
    await fillAndSave(startupWith13);

    await reload("account-b");

    expect(await screen.findByRole("heading", { level: 2, name: "基本資料" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "任務名稱" })).toHaveValue("");
    expect(database.entries.size).toBe(0);
  });
});

describe("同一次建立帶同一個識別", () => {
  it("重新整理後再按仍是同一次: the restored key goes out again", async () => {
    const { handler, seen } = createTaskHandler((n) =>
      n === 1 ? createErrorResponse("INTERNAL_ERROR", 500) : createdResponse("T-1"),
    );
    server.use(handler);
    await fillAndSave(async (host) => {
      await reachStep(host, "guidelines");
      await host.user.click(screen.getByRole("button", { name: "建立任務" }));
      await screen.findByRole("alert");
    });
    const first = seen[0]?.key;

    const host = await reload();
    await host.user.click(screen.getByRole("button", { name: "建立任務" }));

    await waitFor(() => {
      expect(seen).toHaveLength(2);
    });
    expect(first).toBeTruthy();
    expect(seen[1]?.key).toBe(first);
    expect(getCreateAttempt().phase).not.toBe("submitting");
  });
});
