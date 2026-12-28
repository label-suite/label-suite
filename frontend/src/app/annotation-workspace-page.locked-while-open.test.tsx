/**
 * An answer that is locked while it is open (annotation-answer-lock 4.4; spec
 * 04-02 §作答被鎖住的兩種情況 第 14、17 條; ui-design §開著時才被鎖住): what he had
 * not saved of it goes and he is told once, the other items keep theirs, and a
 * round that has ended takes nothing away. MSW only drives the screen.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnnotationAnswerLock } from "@/api/generated/label-suite.schemas";
import {
  FREE_TEXT,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  DASHBOARD_PATH,
  currentQuery,
  currentRouter,
  openAt,
} from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  choice,
  notice,
  noticed,
  open,
  row,
  saveButton,
  settled,
  status,
  submitButton,
  textBox,
  withText,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";
import { createQueryClient } from "./query-client";

const LANGUAGES = ["zh-TW", "en"] as const;
type Language = (typeof LANGUAGES)[number];
const LOST = {
  in_review: {
    "zh-TW": "此標記已進入審核，無法再修改或送出。剛才的內容沒有存入。",
    en: "This annotation is under review and can no longer be edited or submitted. Your latest input was not saved.",
  },
  finalized: {
    "zh-TW": "此標記結果已定稿，無法再修改或送出。剛才的內容沒有存入。",
    en: "This annotation is finalized and can no longer be edited or submitted. Your latest input was not saved.",
  },
} as const;
const TITLE = {
  in_review: { "zh-TW": "此標記已進入審核", en: "This annotation is under review" },
  finalized: { "zh-TW": "此標記結果已定稿", en: "This annotation is finalized" },
} as const;
const ROUND_OVER = {
  "zh-TW": "這一回合已經結束，不能再修改或送出。",
  en: "This round has ended. You can no longer change or submit this item.",
} as const;
const BEFORE = "CANARY-先前送出的";

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  withText(backend);
  submitted(1);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function submitted(n: number): void {
  const output = (outputType: string, value: { paths: string[][] } | { text: string }) => ({
    ...{ outputType, value, bypassed: false, bypassReason: "" },
  });
  backend.submitted.add(n);
  backend.stored.set(n, {
    status: "submitted",
    savedAt: "2026-12-22T02:00:00.000Z",
    version: 1,
    outputs: [
      output(SINGLE.key, { paths: [["negative"]] }),
      output(FREE_TEXT.key, { text: BEFORE }),
    ],
  });
}

const toasts = () => document.querySelectorAll("[data-slot=toast]");
const lockNotice = () => screen.queryByTestId("ws-lock-notice");
const isMarked = () =>
  getWorkspaceTabsSnapshot().state.tabs.find(
    ({ display }) => display.kind === "annotationWorkspace",
  )?.unsaved;
const speak = async (language: Language) => {
  await act(() => changeInterfaceLanguage(language));
  await settled();
};
/** He opens the submitted item and changes it, and then its review is sent. */
async function changed(lock: AnnotationAnswerLock, language: Language = "zh-TW"): Promise<void> {
  await open();
  await speak(language);
  await userEvent.click(choice("positive"));
  expect(isMarked()).toBe(true);
  backend.locks.set(1, lock);
}
async function awayAndBack(): Promise<void> {
  await act(() => currentRouter().navigate(DASHBOARD_PATH));
  await waitFor(() => {
    expect(screen.queryByTestId("ws-root")).toBeNull();
  });
  await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
  await screen.findByText("CANARY-題目 1");
  await settled();
}
/** What he submitted before is there and can only be looked at; it is said in one notice. */
async function expectGivenUp(
  lock: "in_review" | "finalized",
  language: Language = "zh-TW",
): Promise<void> {
  await noticed(LOST[lock][language], lock === "finalized" ? "info" : "warning");
  await settled();
  expect(notice()?.querySelector("[data-slot=toast-text]")?.textContent).toBe(LOST[lock][language]);
  expect(toasts()).toHaveLength(1);
  expect(screen.getByRole("note", { name: TITLE[lock][language] })).toBeVisible();
  expect(within(card()).queryAllByRole("button")).toEqual([]);
  expect(within(card()).getByText("negative").textContent).toMatch(/已選取|Selected/);
  expect(textBox()).toHaveValue(BEFORE);
  expect(isMarked()).toBe(false);
  expect(backend.stored.get(1)?.version).toBe(1);
}

describe.each(LANGUAGES)("開著頁面時被鎖住會說明 (%s)", (language) => {
  it("(1) he changed it and submits", async () => {
    await changed("in_review", language);
    await userEvent.click(submitButton());

    await expectGivenUp("in_review", language);
    expect(submitButton()).toHaveFocus();
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
  });

  it("(2) he changed it, goes to another tab and comes back", async () => {
    await changed("in_review", language);
    await awayAndBack();

    await expectGivenUp("in_review", language);
    expect(writesOf(backend)).toEqual([]);
  });

  it("(3) he changed nothing and submits: the next one opens, and no lock is spoken of", async () => {
    await open();
    await speak(language);
    backend.locks.set(1, "in_review");
    await userEvent.click(submitButton());
    await screen.findByText("CANARY-題目 2");
    await settled();

    expect(backend.stored.get(1)?.version).toBe(1);
    expect(lockNotice()).toBeNull();
    expect(notice()?.textContent ?? "").not.toMatch(/審核|review/);
  });

  it("(4) an official answer that is finalized by then", async () => {
    await changed("finalized", language);
    await userEvent.click(submitButton());

    await expectGivenUp("finalized", language);
  });
});

describe("結果回來時已經換到別筆", () => {
  it("the notice names the item; what is not saved of the other stays, and so does the page", async () => {
    await changed("in_review");
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    await userEvent.type(textBox(), "別筆");
    release();

    await noticed(`樣本 1：${LOST.in_review["zh-TW"]}`, "warning");
    await settled();
    expect(currentQuery().get("sample_id")).toBe(idOf(2));
    expect(textBox()).toHaveValue("別筆");
    expect(status()).toBe("尚未儲存的變更");
    expect(lockNotice()).toBeNull();
    expect(isMarked()).toBe(true);
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");
    await settled();
    expect(textBox()).toHaveValue(BEFORE);
    expect(lockNotice()).not.toBeNull();
  });
});

describe("讀完之前不能改", () => {
  /** Holds back what is read of an item; what it returns lets it go. */
  const holdItem = (n: number) => backend.hold(({ part, id }) => part === "item" && id === idOf(n));

  /** Whatever he tries, the answer on the page stays and nothing is written. */
  async function expectNothingToChange(): Promise<void> {
    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(textBox()).toHaveAttribute("readonly");
    const before = card().textContent;
    const wrote = writesOf(backend).length;
    await userEvent.type(textBox(), "x");
    await userEvent.click(within(card()).getByText("positive"));
    for (const button of [saveButton(), submitButton()]) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
    }
    await userEvent.keyboard("{Control>}s{/Control}{Control>}{Enter}{/Control}");
    await settled();
    expect(card().textContent).toBe(before);
    expect(writesOf(backend)).toHaveLength(wrote);
    expect(notice()).toBeNull();
  }

  it("先讀好的那一份沒有鎖，之後才鎖住: it is there to be read at once, and to be changed never", async () => {
    submitted(2);
    await open(1);
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    await settled();
    backend.locks.set(2, "in_review");
    const release = holdItem(2);
    await userEvent.click(row(2));

    expect(screen.getByText("CANARY-題目 2")).toBeVisible();
    expect(textBox()).toHaveValue(BEFORE);
    await expectNothingToChange();
    release();
    expect(await screen.findByRole("note", { name: TITLE.in_review["zh-TW"] })).toBeVisible();
    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(submitButton()).toHaveAttribute("aria-disabled", "true");
  });

  it("換回這一筆: what he had changed is there, and goes on once the read has no lock", async () => {
    await open(1);
    await userEvent.type(textBox(), "改過");
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    await settled();
    const release = holdItem(1);
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");

    expect(textBox()).toHaveValue(`${BEFORE}改過`);
    await expectNothingToChange();
    release();
    await waitFor(() => {
      expect(textBox()).not.toHaveAttribute("readonly");
    });
    await userEvent.type(textBox(), "再改");
    expect(textBox()).toHaveValue(`${BEFORE}改過再改`);
    expect(submitButton()).toHaveAttribute("aria-disabled", "false");
  });

  it("下一筆還沒送出的不必等: it is answered and saved before its own read is back, and nothing typed is lost", async () => {
    await open(1);
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    await settled();
    const release = holdItem(2);
    await userEvent.click(row(2));
    await userEvent.type(textBox(), "先打");
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await userEvent.type(textBox(), "再打");
    release();
    await settled();

    expect(textBox()).toHaveValue("先打再打");
    expect(status()).toBe("尚未儲存的變更");
    expect(backend.stored.get(2)?.status).toBe("saved");
  });

  it("那一次讀取失敗: it says so and offers to read again, which then shows the lock", async () => {
    submitted(2);
    await open(1);
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    await settled();
    backend.trouble.set(idOf(2), "broken");
    await userEvent.click(row(2));
    await screen.findByText("這一筆載入失敗");
    expect(screen.queryByTestId("ws-annotation-card")).toBeNull();
    expect(screen.queryByTestId("ws-action-row")).toBeNull();

    backend.trouble.delete(idOf(2));
    backend.locks.set(2, "finalized");
    await userEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByRole("note", { name: TITLE.finalized["zh-TW"] })).toBeVisible();
  });

  it("已經讀過的不再等: another reading behind his back does not take the pen away", async () => {
    const client = createQueryClient();
    openAt(workspaceUrl(1), client);
    await screen.findByTestId("ws-annotation-card");
    await settled();
    const release = holdItem(1);
    const reads = backend.count("item", idOf(1));
    act(() => void client.invalidateQueries());
    await waitFor(() => {
      expect(backend.count("item", idOf(1))).toBe(reads + 1);
    });
    await userEvent.type(textBox(), "繼續");

    expect(textBox()).toHaveValue(`${BEFORE}繼續`);
    release();
    await settled();
    expect(textBox()).toHaveValue(`${BEFORE}繼續`);
  });
});

describe("其他時候", () => {
  it("只重讀到，沒有改過: it can only be looked at, and that is read out once without a notice", async () => {
    await open();
    expect(lockNotice()).toBeNull();
    backend.locks.set(1, "in_review");
    await awayAndBack();

    expect(lockNotice()).not.toBeNull();
    expect(notice()).toBeNull();
    expect(screen.getByTestId("ws-answer-status")).toHaveTextContent(TITLE.in_review["zh-TW"]);
  });

  it("存草稿被拒絕: a draft of an answer that was submitted and reviewed meanwhile", async () => {
    backend.submitted.delete(1);
    backend.stored.delete(1);
    await open();
    await userEvent.type(textBox(), "CANARY-草稿");
    submitted(1);
    backend.locks.set(1, "in_review");
    await userEvent.click(saveButton());

    await expectGivenUp("in_review");
  });

  it("重讀失敗: it stays locked with what was read before", async () => {
    await changed("in_review");
    backend.trouble.set(idOf(1), "broken");
    await userEvent.click(submitButton());

    await expectGivenUp("in_review");
  });

  it("回應遺失之後才被鎖住: what was stored without an answer is what he sees, not his change after it", async () => {
    await open();
    await userEvent.click(choice("positive"));
    backend.losesAnswers = true;
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(notice()).toHaveAttribute("data-variant", "error");
    });
    backend.losesAnswers = false;
    backend.locks.set(1, "in_review");
    await userEvent.type(textBox(), "再改");
    await userEvent.click(submitButton());

    await noticed(LOST.in_review["zh-TW"], "warning");
    await settled();
    expect(within(card()).getByText("positive")).toHaveTextContent("已選取");
    expect(textBox()).toHaveValue(BEFORE);
  });

  it.each(LANGUAGES)(
    "回合結束就不能再改 (2): what he changed stays to be read, and no notice (%s)",
    async (language) => {
      await changed("round_closed", language);
      await userEvent.click(submitButton());
      await waitFor(() => {
        expect(screen.getByTestId("ws-action-note")).toHaveTextContent(ROUND_OVER[language]);
      });

      expect(within(card()).getByText("positive").textContent).toMatch(/已選取|Selected/);
      expect(lockNotice()).toBeNull();
      expect(notice()).toBeNull();
      expect(isMarked()).toBe(true);
      expect(within(card()).queryAllByRole("button")).toEqual([]);
      expect(backend.stored.get(1)?.version).toBe(1);
    },
  );

  it.each([true, false])(
    "the round is over at the next reading: what he changed stays too (no other role: %s)",
    async (changeable) => {
      await changed("round_closed");
      backend.changeable = changeable;
      await awayAndBack();

      expect(screen.getByTestId("ws-action-note")).toHaveTextContent(ROUND_OVER["zh-TW"]);
      expect(within(card()).getByText("positive")).toHaveTextContent("已選取");
      expect(isMarked()).toBe(true);
      expect(notice()).toBeNull();
    },
  );

  it("不定時去問: nothing is asked while he only looks", async () => {
    await open();
    const asked = backend.asked.length;
    vi.useFakeTimers();
    await act(() => vi.advanceTimersByTimeAsync(30 * 60 * 1000));

    expect(backend.asked).toHaveLength(asked);
  });

  it("內容沒有出現在主控台", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    await changed("in_review");
    await userEvent.click(submitButton());
    await expectGivenUp("in_review");

    const said = JSON.stringify(spies.flatMap(({ mock }) => mock.calls.map(String)));
    expect(said).not.toMatch(/CANARY|positive|negative|審核/);
  });
});
