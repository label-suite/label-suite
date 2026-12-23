/**
 * Saving and submitting in the workspace on its real route (annotation-submission
 * 8.1, 8.2; spec 04-02 §中欄下方：操作列, §自動儲存狀態, §鍵盤快捷鍵, §提交之後往哪).
 * What each refusal does is in the results' own tests. MSW only drives the
 * screen; that a write is stored, and for whom, is proved by the platform's.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  idOf,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { currentQuery, currentUrl, openAt } from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  choice,
  chosen,
  lastSent,
  notice,
  noticed,
  open,
  press,
  row,
  saveButton,
  savedAt,
  settled,
  status,
  submitButton,
  textBox,
  withText,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const SAVED_AT = "2026-12-23T06:05:00.000Z";
const NEVER = "尚未儲存";
const CHANGED = "尚未儲存的變更";
const N1 = "這一筆已經送出。要修改的話，改好之後再按一次「送出標記」。";

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
});

const progress = () => screen.getByTestId("ws-progress-text").textContent;

describe("儲存狀態只有三句", () => {
  it("[04-02-S161] 剛載入是尚未儲存: with a prefill and without one", async () => {
    await open();
    expect(status()).toBe(NEVER);
    expect(chosen()).toEqual(["positive"]);
    backend.prefills = () => [];
    await userEvent.click(row(4));
    await screen.findByText("CANARY-題目 4");
    await settled();

    expect(status()).toBe(NEVER);
    expect(chosen()).toEqual([]);
    expect(writesOf(backend)).toEqual([]);
  });

  it("[04-02-S162] 編輯後立刻變成有未儲存變更, and it is none once it is taken back", async () => {
    withText(backend);
    await open();
    await userEvent.type(textBox(), "字");
    expect(status()).toBe(CHANGED);
    await userEvent.type(textBox(), "{Backspace}");

    expect(status()).toBe(NEVER);
  });

  it("存了草稿顯示時間: the platform's time, and never that it is being saved", async () => {
    await open();
    await userEvent.click(choice("negative"));
    const release = backend.hold(({ part }) => part === "draft");
    await userEvent.click(saveButton());

    await waitFor(() => {
      expect(saveButton()).toHaveAttribute("aria-busy", "true");
    });
    expect(status()).toBe(CHANGED);
    expect(notice()).toBeNull();
    expect(document.body).not.toHaveTextContent(/儲存中|已自動儲存|上次儲存於/);
    act(release);
    await noticed("已儲存", "success");
    expect(status()).toBe(savedAt(SAVED_AT));
    await act(() => changeInterfaceLanguage("en"));
    expect(status()).toMatch(/^Last saved at \d\d\/\d\d \d\d:\d\d$/);
  });

  it("切換樣本不產生已儲存: the other one has its own state, and the row does not change", async () => {
    await open();
    await userEvent.click(choice("negative"));
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");

    expect(status()).toBe(NEVER);
    expect(row(1)).toHaveTextContent("待標記");
    expect(writesOf(backend)).toEqual([]);
  });

  it("[04-02-S166] 切回來不沿用前一筆狀態", async () => {
    await open();
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");

    expect(status()).toBe(NEVER);
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    expect(status()).toBe(savedAt(SAVED_AT));
  });

  it("[04-02-S167] 沒有操作時指示器不自行變動: half an hour changes nothing and sends nothing", async () => {
    await open();
    await userEvent.click(choice("negative"));
    vi.useFakeTimers();
    act(() => {
      vi.advanceTimersByTime(30 * 60_000);
    });
    vi.useRealTimers();

    expect(status()).toBe(CHANGED);
    expect(writesOf(backend)).toEqual([]);
  });
});

describe("存草稿", () => {
  it("[04-02-S10] 存檔後標籤即時更新: the row at once, the progress not, and he stays where he is", async () => {
    await open();
    await userEvent.click(choice("negative"));
    const url = currentUrl();
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    expect(row(1)).toHaveTextContent("已儲存");
    expect(progress()).toBe("0 / 5 已送出");
    expect(currentUrl()).toBe(url);
    expect(saveButton()).toHaveFocus();
    expect(lastSent(backend)).toEqual({ paths: [["negative"]] });
  });

  it("sends the revision it was given with the last one, and only once each", async () => {
    await open();
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(status()).toBe(savedAt(SAVED_AT));
    });

    expect(writesOf(backend).map(({ sent }) => sent?.revision)).toEqual([
      "round-1:1:0",
      "round-1:1:1",
    ]);
    const starts = writesOf(backend).map(({ sent }) => sent?.startedAt);
    expect(starts[0]).toBe(starts[1]);
  });

  it("[04-02-S33] 輸入框裡照常生效: Ctrl+S saves and leaves the focus; an input method keeps the key", async () => {
    withText(backend);
    await open();
    await userEvent.type(textBox(), "很好");
    fireEvent.keyDown(textBox(), { key: "s", code: "KeyS", ctrlKey: true, isComposing: true });
    await settled();
    expect(writesOf(backend)).toEqual([]);
    await userEvent.keyboard("{Control>}s{/Control}");

    await noticed("已儲存", "success");
    expect(textBox()).toHaveFocus();
    expect(textBox()).toHaveValue("很好");
    expect(writesOf(backend)).toHaveLength(1);
  });
});

describe("送出", () => {
  it("[04-02-S29] 四個快捷鍵真的有效: on, back, a draft and a submission", async () => {
    await open(2);
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await screen.findByText("CANARY-題目 3");
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await screen.findByText("CANARY-題目 2");
    await userEvent.click(choice("negative"));
    await userEvent.keyboard("{Meta>}s{/Meta}");
    await noticed("已儲存", "success");
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    await noticed("標記已送出", "success");

    expect(writesOf(backend).map(({ part, id }) => [part, id])).toEqual([
      ["draft", idOf(2)],
      ["submission", idOf(2)],
    ]);
  });

  it("寫入之後那一列立刻更新: the progress goes on by one, and the next one is read from its beginning", async () => {
    backend.submitted.add(3);
    await open(2);
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");

    await screen.findByText("CANARY-題目 4");
    expect(currentQuery().get("sample_id")).toBe(idOf(4));
    expect(progress()).toBe("2 / 5 已送出");
    expect(row(2)).toHaveTextContent("已送出");
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "原始文本" })).toHaveFocus();
    });
    expect(screen.getByTestId("ws-content-scroll")).toHaveTextContent("CANARY-題目 4");
    await settled();
    expect(progress()).toBe("2 / 5 已送出");
  });

  it("只有第一次送出才加一: submitting it again leaves the progress as it is", async () => {
    await open(2);
    await userEvent.click(submitButton());
    await screen.findByText("CANARY-題目 3");
    await press("上一筆");
    await screen.findByText("CANARY-題目 2");
    await settled();
    backend.now = "2026-12-24T01:00:00.000Z";
    await userEvent.click(choice("negative"));
    const release = backend.hold(({ part }) => part === "frame");
    await userEvent.click(submitButton());
    await screen.findByText("CANARY-題目 3");

    expect(progress()).toBe("1 / 5 已送出");
    act(release);
    await settled();
    expect(progress()).toBe("1 / 5 已送出");
  });

  it("送出最後一筆後從頭找, also when that one is on no page that is loaded", async () => {
    backend = answeringBackend(120);
    for (let n = 2; n < 120; n += 1) backend.submitted.add(n);
    await open(120);
    await userEvent.click(submitButton());

    await screen.findByText("CANARY-題目 1");
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    await waitFor(() => {
      expect(row(1)).toHaveTextContent("CANARY-摘要 1");
    });
  });

  it("全部送完就回清單, with the row's new state and no tab left behind", async () => {
    for (const n of [1, 2, 3, 4]) backend.submitted.add(n);
    openAt(
      `/annotation/annotation-workspace?task_id=5c1a9c34-2f7d-4e0b-8a6d-1b3f5d7e9a01&sample_id=${idOf(5)}&role=annotator&run_type=dry_run&status=pending&q=甲&page=2`,
    );
    await screen.findByTestId("ws-annotation-card");
    await settled();
    await userEvent.click(submitButton());

    await waitFor(() => {
      expect(currentUrl()).toContain("/annotation/annotation-list");
    });
    expect(currentQuery().get("status")).toBe("pending");
    expect(currentQuery().get("page")).toBe("2");
    await noticed("標記已送出", "success");
    expect(screen.queryByRole("tab", { name: /CANARY-任務甲/ })).toBeNull();
  });
});

describe("寫入期間不送第二次", () => {
  it("one press is one request, whatever is pressed; what is changed meanwhile stays unsaved", async () => {
    await open();
    const release = backend.hold(({ part }) => part === "draft");
    fireEvent.click(saveButton());
    fireEvent.click(saveButton());
    fireEvent.click(submitButton());
    await userEvent.keyboard("{Control>}s{/Control}{Control>}{Enter}{/Control}");
    await waitFor(() => {
      expect(writesOf(backend)).toHaveLength(1);
    });
    expect(submitButton()).toHaveAttribute("aria-disabled", "true");
    expect(submitButton()).not.toHaveAttribute("aria-busy");
    await userEvent.click(choice("negative"));
    act(release);
    await noticed("已儲存", "success");

    expect(status()).toBe(CHANGED);
    expect(chosen()).toEqual(["negative"]);
    expect(lastSent(backend)).toEqual({ paths: [["positive"]] });
    expect(writesOf(backend)).toHaveLength(1);
  });

  it("still waits when he comes back to the item before the answer does", async () => {
    await open();
    const release = backend.hold(({ part }) => part === "draft");
    await userEvent.click(saveButton());
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    expect(saveButton()).not.toHaveAttribute("aria-busy");
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");

    expect(saveButton()).toHaveAttribute("aria-busy", "true");
    await userEvent.click(saveButton());
    act(release);
    await waitFor(() => {
      expect(status()).toBe(savedAt(SAVED_AT));
    });
    expect(writesOf(backend)).toHaveLength(1);
  });

  it("a reading that is older than the write does not undo it", async () => {
    await open();
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await settled();
    // The item is read again as he comes back, and answers only after he has saved.
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(1));
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    act(release);
    await settled();

    expect(status()).toBe(savedAt(SAVED_AT));
    expect(chosen()).toEqual(["negative"]);
  });
});

describe("已送出的那一行", () => {
  it("says it above the buttons, turns the draft off and says why, in both languages", async () => {
    backend.submitted.add(1);
    backend.stored.set(1, {
      status: "submitted",
      savedAt: SAVED_AT,
      version: 1,
      outputs: [
        {
          outputType: "single_label",
          value: { paths: [["negative"]] },
          bypassed: false,
          bypassReason: "",
        },
      ],
    });
    await open();

    expect(screen.getByTestId("ws-action-note")).toHaveTextContent(N1);
    expect(chosen()).toEqual(["negative"]);
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(saveButton()).toHaveAccessibleDescription(`${savedAt(SAVED_AT)} ${N1}`);
    await userEvent.click(saveButton());
    await userEvent.keyboard("{Control>}s{/Control}");
    await settled();
    expect(writesOf(backend)).toEqual([]);

    await act(() => changeInterfaceLanguage("en"));
    expect(screen.getByTestId("ws-action-note")).toHaveTextContent(
      "This item has been submitted. To change it, edit your answer and press “Submit” again.",
    );
    await userEvent.click(submitButton());
    await noticed("Submitted", "success");
    await screen.findByText("CANARY-題目 2");
  });
});

describe("操作列在不在", () => {
  it("is not there while the question is read or could not be, and is a named part of the page", async () => {
    backend.trouble.set(idOf(1), "broken");
    openAt(
      `/annotation/annotation-workspace?task_id=t&sample_id=${idOf(1)}&role=annotator&run_type=dry_run`,
    );
    await screen.findByText("這一筆載入失敗");
    expect(screen.queryByTestId("ws-action-row")).toBeNull();
    backend.trouble.clear();
    await press("重試");

    const region = await screen.findByRole("region", { name: "儲存與送出" });
    expect(within(region).getAllByRole("button")).toEqual([saveButton(), submitButton()]);
    expect(card().compareDocumentPosition(region)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
