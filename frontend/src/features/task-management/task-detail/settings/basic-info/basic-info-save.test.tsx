/**
 * Saving the basics with files, and what happens when the result does not
 * arrive (ui-design §儲存與建立; spec task-dataset-replacement 「儲存前先說會重設
 * 什麼」, 「筆數以平台數的為準」, 「失敗不留半套而且可以再來一次」, 「沒收到結果時先
 * 重新讀取」). MSW stands in for the platform's half.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";
import { heldVariables } from "@/test/mutation-variables";

import { getTaskHandler, taskData } from "../../task-detail-fixtures.test-helper";
import { pruneSettingsEdits } from "../settings-edit-store";
import {
  REVISION,
  basicInfoHandler,
  datasetData,
  datasetImpactHandler,
  datasetSaveHandler,
  detailHandler,
  settingsBody,
  settingsData,
  settingsError,
  settingsUrl,
  type SettingsAnswer,
} from "../settings-fixtures.test-helper";
import {
  classifyFile,
  jsonFile,
  renderBasics,
  roleSelect,
  type BasicsSetup,
  type RenderedBasics,
} from "./basic-info.test-helper";

afterEach(() => {
  pruneSettingsEdits([]);
  vi.unstubAllGlobals();
});

const FAILED = "儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。";
const UNKNOWN = "還沒有收到儲存的結果，平台可能還在處理。請稍後再按一次「儲存」確認。";
const UNREADABLE = "沒有收到儲存的結果，也讀不到目前的設定。請確認網路後再按一次「儲存」。";

const RECORDS = [
  { id: "n-1", message: "一", channel: "app", intent: "" },
  { id: "n-2", message: "二", channel: "web", intent: "" },
];

/** The dataset bound after `b.json` was added: the next version, with the files sent. */
function replaced() {
  const base = datasetData();
  const added = { ordinal: 3, name: "b.json", byteSize: jsonFile("b.json", RECORDS).size };
  return datasetData({
    versionNo: 2,
    itemCount: 1700,
    sources: [...base.sources, { ...added, itemCount: 2 }],
  });
}

const CHANGED = settingsData({ revision: "r2", totalItemCount: 1700 });

/** The section in edit with `b.json` added and classified. */
async function withNewFile(setup: BasicsSetup = {}): Promise<RenderedBasics> {
  const view = renderBasics(setup);
  await view.edit();
  await view.upload(jsonFile("b.json", RECORDS));
  await classifyFile(view.user, "b.json", RECORDS);
  return view;
}

/** Presses 「儲存」 and confirms the impact question. */
async function saveAndConfirm({ user }: RenderedBasics): Promise<void> {
  await user.click(screen.getByRole("button", { name: "儲存" }));
  const dialog = await screen.findByRole("alertdialog", { name: "儲存會改變標記預覽" });
  await user.click(within(dialog).getByRole("button", { name: "儲存" }));
}

/** No answer of the platform: the connection drops. */
const DROPPED = HttpResponse.error();

function status(): HTMLElement {
  const [note] = screen.getAllByRole("status").filter((each) => each.tagName === "P");
  if (note === undefined) throw new Error("no wait note");
  return note;
}

describe("saving with files", () => {
  it("[03-03-S92] 改任務類型後儲存要先確認影響: with a file added too, nothing is sent until it is confirmed", async () => {
    const save = datasetSaveHandler(CHANGED);
    const impact = datasetImpactHandler([
      { setting: "samplingValue", current: 12, after: 204 },
      { setting: "agreementThreshold", outputType: "free_text", current: 0.9, after: 0.8 },
    ]);
    server.use(save.handler, impact.handler);
    const view = await withNewFile();
    await view.user.click(screen.getByRole("checkbox", { name: "生成" }));

    await view.user.click(screen.getByRole("button", { name: "儲存" }));

    const dialog = await screen.findByRole("alertdialog", { name: "儲存會重設抽樣設定" });
    expect(within(dialog).getAllByRole("row")).toHaveLength(3);
    expect(impact.requests()[0]?.body).toMatchObject({
      revision: REVISION,
      categories: ["classification"],
      rowSource: [],
      dataset: {
        keptSources: [1, 2],
        newFileCount: 1,
        newRecordCount: 2,
        newByteSize: jsonFile("b.json", RECORDS).size,
      },
    });
    await view.user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(save.requests()).toHaveLength(0);

    await view.user.click(screen.getByRole("button", { name: "儲存" }));
    await view.user.click(await screen.findByRole("button", { name: "儲存並重設" }));

    await waitFor(() => {
      expect(view.notify).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "基本資料已更新" }),
      );
    });
    expect(save.requests()).toHaveLength(1);
    expect(save.requests()[0]).toMatchObject({
      revision: REVISION,
      files: ["b.json"],
      payload: {
        acknowledgeResets: true,
        rowSource: [],
        dataset: {
          keptSources: [1, 2],
          files: [
            {
              classification: { public: ["id", "message", "channel", "intent"], answer: [] },
              review: { outcome: "deidentified_before_upload", evidenceIndex: null },
            },
          ],
        },
      },
    });
  });

  it("只移除檔案: no file goes out, the kept ones by their order", async () => {
    const save = datasetSaveHandler(settingsData({ revision: "r2", totalItemCount: 500 }));
    server.use(save.handler, datasetImpactHandler([]).handler);
    const view = renderBasics();
    await view.edit();
    await view.user.click(screen.getByRole("button", { name: "移除「complaints.json」" }));
    await view.user.selectOptions(roleSelect("message"), "input");

    await saveAndConfirm(view);

    await waitFor(() => {
      expect(save.requests()).toHaveLength(1);
    });
    expect(save.requests()[0]).toMatchObject({
      files: [],
      payload: { dataset: { keptSources: [2], files: [] } },
    });
  });

  it("上傳中的說明: said once in the status, nothing can be pressed, also after coming back to the tab", async () => {
    server.use(
      datasetImpactHandler([]).handler,
      http.put(settingsUrl("task-dataset"), async () => {
        await delay(300);
        return settingsError(500, "INTERNAL_ERROR");
      }),
      detailHandler().handler,
    );
    const view = await withNewFile();
    await saveAndConfirm(view);

    await waitFor(() => {
      expect(status()).toHaveTextContent("正在上傳並匯入資料集，檔案較大時可能要幾分鐘");
    });
    expect(screen.getByRole("button", { name: "儲存中…" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "取消" })).toHaveAttribute("aria-disabled", "true");
    view.unmount();
    renderBasics();
    expect(screen.getByRole("button", { name: "儲存中…" })).toBeInTheDocument();
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
  });

  it("[03-03-S383] 換檔案時筆數不同仍然照存: one warning with both counts", async () => {
    server.use(
      datasetImpactHandler([]).handler,
      datasetSaveHandler(settingsData({ revision: "r2", totalItemCount: 1650 })).handler,
    );
    const view = await withNewFile();

    await saveAndConfirm(view);

    await waitFor(() => {
      expect(view.notify).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          variant: "warning",
          message: "基本資料已更新",
          description: "實際匯入 1,650 筆，和剛才顯示的 1,700 筆不同。",
        }),
      );
    });
    expect(screen.queryByRole("button", { name: "儲存" })).toBeNull();
  });

  it("[03-03-S384] 平台數出來少於兩筆時不能換檔案: below the upload area, without a file name", async () => {
    server.use(
      datasetImpactHandler([]).handler,
      datasetSaveHandler(refused("datasetFiles", "too_few_records")).handler,
    );
    const view = await withNewFile();

    await saveAndConfirm(view);

    expect(await screen.findByTestId("dataset-error")).toHaveTextContent(
      /^資料集至少要 2 筆資料。$/,
    );
    expectKept();
  });
});

function refused(field: string, code: string, ...more: [string, string][]): Response {
  return settingsError(
    400,
    "TASK_SETTINGS_INVALID",
    "CANARY",
    [[field, code] as const, ...more].map(([name, rule]) => ({
      location: "body",
      field: name,
      code: rule,
      message: "CANARY",
    })),
  );
}

/** The new file, its classification and its review are all there, and 「儲存」 can be pressed. */
function expectKept(): void {
  expect(screen.getByTestId("dataset-file-row")).toHaveTextContent("b.json");
  expect(screen.getByRole("combobox", { name: "id 的分類" })).toHaveValue("public");
  expect(screen.getByRole("textbox", { name: "審查依據" })).toHaveValue("依程序檢查過");
  expect(screen.getByRole("button", { name: "儲存" })).not.toHaveAttribute("aria-disabled");
}

describe("what the platform refuses", () => {
  it.each<[string, Response, string, string]>([
    [
      "other columns than the imported files",
      refused("datasetFiles.0", "columns_differ"),
      "dataset-error",
      "「b.json」的欄位和已匯入的檔案不同，請確認後重新上傳。",
    ],
    [
      "a column that cannot be used",
      refused("payload.fieldRoles.1", "not_a_column"),
      "input-count-error",
      "「message」不是可以用的欄位，請改選其他欄位。",
    ],
    [
      "a missing value in an imported record",
      refused("payload.fieldRoles.2", "missing_value", [
        "dataset.files.1.records.900",
        "missing_value",
      ]),
      "input-count-error",
      "「channel」在已匯入的資料裡有缺值，例如「complaints.json」第 900 筆，不能當輸入或背景。請改成不使用。",
    ],
    [
      "a classification",
      refused("payload.dataset.files.0.classification", "unclassified_column"),
      "classification-error",
      "「b.json」沒有通過平台的檢查，請確認分類與檔案內容後再試一次。",
    ],
    [
      "a request that is too large",
      new HttpResponse("<html>", { status: 413 }),
      "dataset-error",
      "所有檔案合計超過 400 MB 上限。",
    ],
  ])("says %s below its field", async (_, answer, testId, sentence) => {
    server.use(datasetImpactHandler([]).handler, datasetSaveHandler(answer).handler);
    const view = await withNewFile();

    await saveAndConfirm(view);

    expect(await screen.findByTestId(testId)).toHaveTextContent(sentence);
    expect(document.body.textContent).not.toContain("CANARY");
    expectKept();
  });

  it("goes back to an automatic list title when the platform takes the chosen one no more", async () => {
    server.use(
      datasetImpactHandler([]).handler,
      datasetSaveHandler(refused("payload.listTitle", "list_title_column")).handler,
    );
    const view = await withNewFile({ detail: settingsData({ listTitle: "channel" }) });

    await saveAndConfirm(view);

    expect(
      await screen.findByText("原本選定的欄位已不可用，清單標題已改回自動。"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("list-title-field-select")).toHaveValue("");
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("檔案清單和平台上的不同: 儲存 is held until the edit is cancelled", async () => {
    server.use(datasetImpactHandler(refused("dataset.keptSources", "unknown_source")).handler);
    const view = await withNewFile();
    await view.user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("檔案清單和平台上的不同");
    expect(screen.getByRole("button", { name: "儲存" })).toHaveAttribute("aria-disabled", "true");
  });

  it("上傳之前就知道別人改過: the impact check says so, no file goes out", async () => {
    const save = datasetSaveHandler();
    server.use(
      save.handler,
      datasetImpactHandler(settingsError(409, "TASK_SETTINGS_CONFLICT")).handler,
    );
    const view = await withNewFile();
    await view.user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("這個區塊在你編輯時已經被更新");
    expect(save.requests()).toHaveLength(0);
    expect(screen.getByTestId("dataset-file-row")).toBeInTheDocument();
  });
});

/** Mounts the edit with a new file, saves, and answers reading again with these. */
async function loseSave(
  answers: SettingsAnswer[],
  detail: SettingsAnswer[],
  dataset: NonNullable<BasicsSetup["dataset"]> = [],
) {
  const save = datasetSaveHandler(...answers);
  const read = detailHandler(...detail);
  server.use(datasetImpactHandler([]).handler, save.handler, read.handler);
  const view = await withNewFile({ dataset: [datasetData(), ...dataset] });
  await saveAndConfirm(view);
  return { ...view, save, read };
}

describe("when the result does not arrive", () => {
  it("[03-03-S382] 換檔案匯入失敗時不影響任務: the platform's own error, the revision the same", async () => {
    await loseSave([settingsError(500, "INTERNAL_ERROR")], [settingsData()], [datasetData()]);

    expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
    expect(screen.getByRole("button", { name: "儲存" })).toHaveFocus();
    expectKept();
  });

  it("其實已經換好: back to the view with the notice, and no second request", async () => {
    const { notify, save } = await loseSave([DROPPED], [CHANGED], [replaced()]);

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "success", message: "基本資料已更新" }),
      );
    });
    expect(screen.getByRole("button", { name: "編輯基本資料" })).toHaveFocus();
    expect(save.requests()).toHaveLength(1);
  });

  it.each([
    ["斷線", DROPPED],
    ["502", new HttpResponse("bad gateway", { status: 502 })],
    ["503", new HttpResponse(null, { status: 503 })],
    ["504", new HttpResponse("<html>", { status: 504 })],
  ])("還沒換好, %s: may still be working, never that nothing took effect", async (_, answer) => {
    await loseSave([answer], [settingsData()], [datasetData()]);

    await waitFor(() => {
      expect(status()).toHaveTextContent(UNKNOWN);
    });
    expect(screen.queryByText(FAILED)).toBeNull();
    expect(screen.getByRole("button", { name: "儲存" })).toHaveFocus();
    expectKept();
  });

  it("再按「儲存」先重新讀取: already changed, so nothing is uploaded again", async () => {
    const { user, notify, save } = await loseSave(
      [DROPPED],
      [settingsData(), CHANGED],
      [datasetData(), replaced()],
    );
    await screen.findByText(UNKNOWN);

    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
    });
    expect(save.requests()).toHaveLength(1);
  });

  it("前一次沒有回答時不說沒有生效: the platform's own error the second time says the same", async () => {
    const view = await loseSave(
      [DROPPED, settingsError(500, "INTERNAL_ERROR")],
      [settingsData()],
      [datasetData()],
    );
    await screen.findByText(UNKNOWN);

    await saveAndConfirm(view);

    await waitFor(() => {
      expect(view.save.requests()).toHaveLength(2);
      expect(status()).toHaveTextContent(UNKNOWN);
    });
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("別人先存了: stays, with the stale line", async () => {
    await loseSave([DROPPED], [settingsData({ revision: "r9" })], [datasetData()]);

    expect(await screen.findByRole("alert")).toHaveTextContent("這個區塊在你編輯時已經被更新");
  });

  it("任務已經離開草稿: back to the view, the new files dropped, N28", async () => {
    const { notify } = await loseSave(
      [DROPPED],
      [settingsData({ revision: "r9" })],
      [settingsError(409, "TASK_NOT_DRAFT")],
    );

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "warning",
          message: "任務已經不是草稿，不能再編輯。這裡顯示目前存著的設定。",
        }),
      );
    });
    expect(screen.queryByTestId("dataset-file-row")).toBeNull();
  });

  it("失去權限: the page takes over when the settings cannot be read either", async () => {
    const { onAccessLoss } = await loseSave([DROPPED], [settingsError(404, "NOT_FOUND")]);

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalledOnce();
    });
  });

  it("只有資料集讀不到: back to the view, saying only that", async () => {
    const task = taskData();
    const viewer = { ...task.viewer, canViewDataset: false, canReplaceDataset: false };
    server.use(getTaskHandler({ ...task, viewer }).handler);
    const { notify } = await loseSave(
      [DROPPED],
      [settingsData({ revision: "r9" })],
      [settingsError(403, "PERMISSION_DENIED")],
    );

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "warning", message: "你沒有查看資料集的權限。" }),
      );
    });
  });

  it("上傳期間匯入的權限被關掉: the save's own 403 says so", async () => {
    const task = taskData();
    const viewer = { ...task.viewer, canReplaceDataset: false };
    server.use(getTaskHandler({ ...task, viewer }).handler);
    const { notify } = await loseSave([settingsError(403, "PERMISSION_DENIED")], [settingsData()]);

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ message: "你沒有匯入資料集的權限，不能追加或移除檔案。" }),
      );
    });
  });

  it("還是連不上: stays, and says that the settings cannot be read", async () => {
    await loseSave([DROPPED], [settingsError(500, "INTERNAL_ERROR")]);

    await waitFor(() => {
      expect(status()).toHaveTextContent(UNREADABLE);
    });
    expectKept();
  });
});

describe("a save with files belongs to its account and session", () => {
  /** Saves `b.json` with an answer that comes once the session is over. */
  async function saveAcrossSessions(answer: () => Response, reread: () => Response) {
    server.use(datasetImpactHandler([]).handler);
    const view = await withNewFile();
    let ended = 0;
    server.use(
      http.put(settingsUrl("task-dataset"), () => {
        if (ended === 0) endSession(view.client);
        ended += 1;
        return answer();
      }),
      http.get(settingsUrl("task-settings-detail"), reread),
    );
    await saveAndConfirm(view);
    await waitFor(() => {
      expect(ended).toBe(1);
      expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
    });
    return view;
  }

  it.each([
    ["saved", () => HttpResponse.json(settingsBody(CHANGED))],
    ["refused", () => settingsError(403, "PERMISSION_DENIED")],
    ["lost", () => HttpResponse.error()],
  ])("an answer after another account signed in changes nothing (%s)", async (_, answer) => {
    const reread = vi.fn(() => HttpResponse.json(settingsBody(CHANGED)));

    const { notify, onAccessLoss, client } = await saveAcrossSessions(answer, reread);

    expect(notify).not.toHaveBeenCalled();
    expect(onAccessLoss).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(UNKNOWN)).toBeNull();
    await waitFor(() => {
      expect(heldVariables(client)).toEqual([]);
    });
  });

  it("says nothing when the session ends while a lost save is looked up", async () => {
    server.use(datasetImpactHandler([]).handler);
    const view = await withNewFile();
    const looked = vi.fn();
    server.use(
      http.put(settingsUrl("task-dataset"), () => HttpResponse.error()),
      http.get(settingsUrl("task-settings-detail"), () => {
        endSession(view.client);
        looked();
        return HttpResponse.json(settingsBody(CHANGED));
      }),
    );

    await saveAndConfirm(view);

    await waitFor(() => {
      expect(looked).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
    });
    expect(screen.queryByText(UNREADABLE)).toBeNull();
    expect(view.notify).not.toHaveBeenCalled();
  });

  it("no mutation holds the files after a failure", async () => {
    const view = await loseSave(
      [settingsError(500, "INTERNAL_ERROR")],
      [settingsData()],
      [datasetData()],
    );
    await screen.findByRole("alert");

    await waitFor(() => {
      expect(heldVariables(view.client)).toEqual([]);
    });
  });
});

describe("a save without files whose result does not arrive", () => {
  async function loseName(answer: Response, detail: SettingsAnswer) {
    server.use(basicInfoHandler(answer).handler, detailHandler(detail).handler);
    const view = renderBasics();
    await view.edit();
    await view.user.type(screen.getByLabelText(/任務名稱/), "改");
    await view.user.click(screen.getByRole("button", { name: "儲存" }));
    return view;
  }

  it("compares what is stored with what was sent", async () => {
    const saved = settingsData({ name: `${settingsData().name}改`, revision: "r2" });
    const { notify } = await loseName(DROPPED, saved);

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
    });
  });

  it("tells the platform's own error from no answer", async () => {
    await loseName(settingsError(500, "INTERNAL_ERROR"), settingsData());
    expect(await screen.findByRole("alert")).toHaveTextContent(FAILED);
  });

  it("says that it may still be working without an answer", async () => {
    await loseName(DROPPED, settingsData());
    expect(await screen.findByText(UNKNOWN)).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).toBeNull();
  });
});

describe("how long a save is waited for", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Saves a new name under fake timers, the answer coming after `ms`. */
  async function saveAnsweredAfter(ms: number) {
    const saved = settingsData({ name: "新名稱", revision: "r2" });
    server.use(
      http.put(settingsUrl("task-basic-info"), async () => {
        await delay(ms);
        return HttpResponse.json(settingsBody(saved));
      }),
      detailHandler().handler,
    );
    const view = renderBasics();
    await view.edit();
    await view.user.type(screen.getByLabelText(/任務名稱/), "改");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(screen.getByRole("button", { name: "儲存" }));
    return view;
  }

  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it("超過五分鐘仍然等: files answered after 6 minutes are a success, with no failure meanwhile", async () => {
    server.use(
      datasetImpactHandler([]).handler,
      http.put(settingsUrl("task-dataset"), async () => {
        await delay(360_000);
        return HttpResponse.json(settingsBody(CHANGED));
      }),
      detailHandler().handler,
    );
    const { user, notify } = await withNewFile();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    const dialog = await screen.findByRole("alertdialog", { name: "儲存會改變標記預覽" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(within(dialog).getByRole("button", { name: "儲存" }));

    await advance(359_000);
    expect(status()).toHaveTextContent("正在上傳並匯入資料集");
    expect(screen.getByRole("button", { name: "儲存中…" })).toBeInTheDocument();
    expect(screen.queryByText(UNKNOWN)).toBeNull();
    expect(screen.queryByText(FAILED)).toBeNull();
    await advance(2_000);
    vi.useRealTimers();

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
    });
  });

  it("updateTaskBasicInfo waits 60 seconds: an answer after 20 is a success", async () => {
    const { notify } = await saveAnsweredAfter(20_000);
    await advance(19_000);
    expect(screen.getByRole("button", { name: "儲存中…" })).toBeInTheDocument();
    await advance(2_000);
    vi.useRealTimers();

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
    });
  });

  it("gives up after 60 seconds, without saying that nothing took effect", async () => {
    await saveAnsweredAfter(90_000);
    await advance(59_000);
    expect(screen.getByRole("button", { name: "儲存中…" })).toBeInTheDocument();
    await advance(2_000);
    vi.useRealTimers();

    expect(await screen.findByText(UNKNOWN)).toBeInTheDocument();
  });
});
