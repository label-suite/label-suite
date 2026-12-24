/**
 * What an annotator changed and has not saved (annotation-submission 8.5; spec
 * 04-02 §還沒儲存的內容; 07-02 §未儲存保護; ui-design §還沒存的內容): it stays in
 * the workspace tab, item by item, and is only given up when he says so or may
 * not have it any more.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  FREE_TEXT,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { hasUnsavedAnswers, unsavedAnswers } from "@/features/annotation";
import { closeAll, getWorkspaceTabsSnapshot, commitWorkspaceTabs } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { SAMPLE_ADMIN, signedInHandler } from "@/test/session-fixtures";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
} from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  choice,
  chosen,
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

const CHANGED = "尚未儲存的變更";
const NOT_STORED = "剛才的內容沒有存入。";
const LANGUAGES = ["zh-TW", "en"] as const;

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend(12);
});

const tabs = () => getWorkspaceTabsSnapshot().state.tabs;
const workspaceTab = () =>
  tabs().find(({ display }) => display.kind === "annotationWorkspace") ?? null;
const isMarked = () => workspaceTab()?.unsaved ?? null;
const dialog = () => screen.queryByRole("alertdialog");
const closeTab = () =>
  userEvent.click(screen.getByRole("button", { name: /^(關閉|Close) .*CANARY-任務甲/ }));

/** Whether the browser is made to ask before the page goes. */
function browserAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function changeItem(n: number): Promise<void> {
  if (currentQuery().get("sample_id") !== idOf(n)) {
    await userEvent.click(row(n));
    await screen.findByText(`CANARY-題目 ${String(n)}`);
  }
  await userEvent.click(choice("negative"));
}

async function goTo(path: string): Promise<void> {
  await act(() => currentRouter().navigate(path));
  await waitFor(() => {
    expect(screen.queryByTestId("ws-root")).toBeNull();
  });
}

const comeBack = async () => {
  await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
  await settled();
};

describe("[04-02-S397] 沒存的內容換筆還在", () => {
  it("another item, another tab and another way in: nothing is asked, nothing is lost", async () => {
    await open();
    await changeItem(1);
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);

    await goTo(DASHBOARD_PATH);
    await comeBack();
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);

    await act(() => currentRouter().navigate(workspaceUrl(3)));
    await screen.findByText("CANARY-題目 3");
    await act(() => currentRouter().navigate(workspaceUrl(1)));
    await screen.findByText("CANARY-題目 1");
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);
    expect(dialog()).toBeNull();
    expect(writesOf(backend)).toEqual([]);
  });

  it("keeps the trial and the official stage apart", async () => {
    await open();
    await changeItem(1);
    const official = workspaceUrl(1).replace("dry_run", "official_run");
    await act(() => currentRouter().navigate(official));
    await settled();

    expect([chosen(), status()]).toEqual([["positive"], "尚未儲存"]);
    await act(() => currentRouter().navigate(workspaceUrl(1)));
    await settled();
    expect(chosen()).toEqual(["negative"]);
  });
});

describe("打開一筆時依序用三種內容", () => {
  it("[04-02-S403] 存過草稿就整筆照草稿: what was emptied stays empty", async () => {
    withText(backend);
    backend.prefills = () => [
      { outputType: SINGLE.key, value: { shape: "label", value: "positive" } },
      { outputType: FREE_TEXT.key, value: { shape: "label", value: "CANARY-預填" } },
    ];
    await open();
    expect(textBox()).toHaveValue("CANARY-預填");
    await userEvent.click(choice("negative"));
    await userEvent.clear(textBox());
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    await settled();

    expect(chosen()).toEqual(["negative"]);
    expect(textBox()).toHaveValue("");
    expect(status()).toBe(savedAt(backend.now));
  });

  it("三種都有時: what is not saved, then the draft once that is given up", async () => {
    await open();
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await userEvent.click(choice("positive"));
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    expect([chosen(), status()]).toEqual([["positive"], CHANGED]);

    await closeTab();
    await userEvent.click(await screen.findByRole("button", { name: "放棄變更" }));
    await act(() => currentRouter().navigate(workspaceUrl(1)));
    await screen.findByText("CANARY-題目 1");
    await settled();
    expect([chosen(), status()]).toEqual([["negative"], savedAt(backend.now)]);
  });
});

describe("兩件事分開", () => {
  it("the tab is marked while any item is not saved; the line speaks of this one", async () => {
    await open();
    expect(isMarked()).toBe(false);
    await changeItem(1);
    expect(isMarked()).toBe(true);
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    expect(status()).toBe(savedAt(backend.now));
    expect(isMarked()).toBe(true);

    act(() => {
      commitWorkspaceTabs(
        closeAll(getWorkspaceTabsSnapshot().state, { now: 0, createId: () => "tab-x" }).state,
      );
    });
    expect(workspaceTab()).not.toBeNull();
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(isMarked()).toBe(false);
    });
  });

  it("the last submission does not close the tab over another item's changes", async () => {
    for (let n = 2; n <= 12; n += 1) backend.submitted.add(n);
    await open(2);
    await changeItem(2);
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");
    await settled();

    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    expect(status()).toBe(savedAt(backend.now));
    expect(isMarked()).toBe(true);
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    expect(chosen()).toEqual(["negative"]);
  });
});

describe("[04-02-S398] 關閉頁籤前列出沒存的幾筆", () => {
  const WORDS = {
    "zh-TW": {
      title: "放棄還沒儲存的標記？",
      buttons: ["取消", "放棄變更"],
      two: "還沒儲存的有 2 筆：樣本 3、樣本 12。關閉後這些內容就沒了。",
      six: "還沒儲存的有 6 筆：樣本 1、樣本 2、樣本 3、樣本 4、樣本 5 等。關閉後這些內容就沒了。",
      one: "還沒儲存的有 1 筆：樣本 3。關閉後這些內容就沒了。",
    },
    en: {
      title: "Discard unsaved annotations?",
      buttons: ["Cancel", "Discard changes"],
      two: "Unsaved items: 2 (Sample 3, Sample 12). They will be lost if you close this tab.",
      six: "Unsaved items: 6 (Sample 1, Sample 2, Sample 3, Sample 4, Sample 5 and more). They will be lost if you close this tab.",
      one: "Unsaved items: 1 (Sample 3). This will be lost if you close this tab.",
    },
  } as const;

  it.each(
    LANGUAGES.flatMap((language) =>
      (
        [
          ["two", [12, 3]],
          ["six", [6, 1, 2, 3, 4, 5]],
          ["one", [3]],
        ] as const
      ).map(([words, items]) => [language, words, items] as const),
    ),
  )("%s, %s: in the list's order, at most five", async (language, words, items) => {
    await open();
    for (const n of items) await changeItem(n);
    await act(() => changeInterfaceLanguage(language));
    await settled();
    await closeTab();

    const { title, buttons, ...texts } = WORDS[language];
    const asked = await screen.findByRole("alertdialog", { name: title });
    expect(asked).toHaveAccessibleDescription(texts[words]);
    expect(
      within(asked)
        .getAllByRole("button")
        .map((each) => each.textContent),
    ).toEqual(expect.arrayContaining([...buttons]));
    expect(within(asked).getByRole("button", { name: buttons[0] })).toHaveFocus();
  });

  it("(4) 已存成草稿: closes without a question", async () => {
    await open(3);
    await changeItem(3);
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await closeTab();

    expect(dialog()).toBeNull();
    expect(workspaceTab()).toBeNull();
  });
});

describe("外殼自己的通知", () => {
  const place = () =>
    document.querySelector("[data-slot=toast-viewport]")?.getAttribute("data-placement");

  it("stands at the top on this page, where it covers neither button, and at the bottom again on another", async () => {
    await open();
    await changeItem(1);
    await userEvent.click(screen.getByRole("button", { name: /^已開啟 \d+ 頁$/ }));
    await userEvent.click(await screen.findByRole("button", { name: "全部關閉" }));

    await noticed("1 個頁籤有未儲存變更，沒有關閉。", "info");
    expect(place()).toBe("top-center");
    await goTo(DASHBOARD_PATH);
    expect(place()).toBe("bottom-center");
  });
});

describe("取消就留著，放棄才關閉", () => {
  it("gives the focus back to the menu's button when it was closed from there", async () => {
    await open();
    await changeItem(1);
    const menu = screen.getByRole("button", { name: /^已開啟 \d+ 頁$/ });
    await userEvent.click(menu);
    const list = await screen.findByTestId("workspace-tab-overview-menu");
    await userEvent.click(within(list).getByRole("button", { name: /^關閉 .*CANARY-任務甲/ }));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");

    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(menu).toHaveFocus();
  });

  it.each([
    ["取消", () => userEvent.click(screen.getByRole("button", { name: "取消" }))],
    ["Esc", () => userEvent.keyboard("{Escape}")],
  ])("%s keeps the tab and what is in it", async (_name, answer) => {
    await open();
    await changeItem(1);
    await closeTab();
    await screen.findByRole("alertdialog");
    await answer();

    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(isMarked()).toBe(true);
    expect(chosen()).toEqual(["negative"]);
  });

  it("goes away when the browser's Back shows another item, and both keep their changes", async () => {
    await open();
    await changeItem(1);
    await act(() => currentRouter().navigate(workspaceUrl(2)));
    await screen.findByText("CANARY-題目 2");
    await userEvent.click(choice("negative"));
    await closeTab();
    await screen.findByRole("alertdialog");
    await act(() => currentRouter().navigate(-1));
    await screen.findByText("CANARY-題目 1");

    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(isMarked()).toBe(true);
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);
    // It can be asked again, and then does what it says.
    await closeTab();
    await userEvent.click(await screen.findByRole("button", { name: "放棄變更" }));
    expect(workspaceTab()).toBeNull();
  });

  it("goes away with any change of the address, for the shell takes its question back then", async () => {
    await open();
    await changeItem(1);
    await closeTab();
    await screen.findByRole("alertdialog");
    await act(() => currentRouter().navigate(`${currentUrl()}&page=2`, { replace: true }));

    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    // A dialog that stayed would clear this and still leave the tab open.
    expect(hasUnsavedAnswers()).toBe(true);
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);
  });

  it("the keys of the page do nothing while it is asked", async () => {
    await open();
    await changeItem(1);
    await closeTab();
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Control>}s{/Control}{Control>}{Enter}{/Control}");
    await settled();

    expect(writesOf(backend)).toEqual([]);
  });

  it("is not asked any more once it has all been saved meanwhile", async () => {
    await open();
    await changeItem(1);
    const release = backend.hold(({ part }) => part === "draft");
    await userEvent.click(saveButton());
    await closeTab();
    await screen.findByRole("alertdialog");
    act(release);

    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(workspaceTab()?.unsaved).toBe(false);
  });

  it("a write that comes back after 「放棄變更」 brings nothing back", async () => {
    await open();
    await changeItem(1);
    const release = backend.hold(({ part }) => part === "draft");
    await userEvent.click(saveButton());
    await userEvent.click(choice("positive"));
    await userEvent.click(choice("negative"));
    await closeTab();
    await userEvent.click(await screen.findByRole("button", { name: "放棄變更" }));
    act(release);
    await settled();

    expect(workspaceTab()).toBeNull();
    expect(hasUnsavedAnswers()).toBe(false);
  });

  it("關閉背景的頁籤: goes there and asks at once, before the item has been read", async () => {
    await open();
    await changeItem(1);
    await goTo(DASHBOARD_PATH);
    backend.hold(() => true);
    await closeTab();

    expect(await screen.findByRole("alertdialog")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(currentUrl()).toContain("/annotation/annotation-workspace");
    expect(isMarked()).toBe(true);
  });
});

describe("重新整理前由瀏覽器先問", () => {
  it("on this tab and on another one, and not when all is saved", async () => {
    await open();
    expect(browserAsks()).toBe(false);
    await changeItem(1);
    expect(browserAsks()).toBe(true);
    await goTo(DASHBOARD_PATH);
    expect(browserAsks()).toBe(true);
    await comeBack();
    // 「留在頁面上」 changes nothing: he goes on where he was.
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    expect(browserAsks()).toBe(false);
  });
});

describe("沒存的內容什麼時候清掉", () => {
  it.each(["notFound", "denied"] as const)(
    "[04-02-S410] 進不去的頁面不留沒存的內容: %s",
    async (access) => {
      await open();
      await changeItem(1);
      await goTo(DASHBOARD_PATH);
      backend.access = access;
      await comeBack();
      await waitFor(() => {
        expect(isMarked()).toBe(false);
      });
      expect(notice()).toBeNull();
      expect(browserAsks()).toBe(false);
      await closeTab();
      expect(dialog()).toBeNull();
      expect(workspaceTab()).toBeNull();

      backend.access = null;
      await act(() => currentRouter().navigate(workspaceUrl(1)));
      await screen.findByText("CANARY-題目 1");
      await settled();
      expect([chosen(), status()]).toEqual([["positive"], "尚未儲存"]);
    },
  );

  it("tells him when nothing of the stage is his any more", async () => {
    await open();
    await changeItem(1);
    await goTo(DASHBOARD_PATH);
    backend.share = [];
    await comeBack();

    await noticed(NOT_STORED, "warning");
    expect(currentUrl()).toContain("/annotation/annotation-list");
    expect(hasUnsavedAnswers()).toBe(false);
  });

  it("認得出是上一輪的內容: the same round with another window's draft keeps it, until it is saved", async () => {
    await open();
    await changeItem(1);
    await goTo(DASHBOARD_PATH);
    backend.stored.set(1, {
      status: "saved",
      savedAt: backend.now,
      version: 1,
      outputs: [
        { outputType: SINGLE.key, value: null, bypassed: true, bypassReason: "CANARY-other" },
      ],
    });
    await comeBack();

    expect(notice()).toBeNull();
    expect([chosen(), status()]).toEqual([["negative"], CHANGED]);
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(notice()).toHaveAttribute("data-variant", "error");
    });
    expect(chosen()).toEqual(["negative"]);
  });

  it("下一個人看不到: nothing is in the browser's storage, and the next person starts empty", async () => {
    withText(backend);
    await open();
    await userEvent.type(textBox(), "CANARY-甲的字");
    const stored = () => JSON.stringify([localStorage, sessionStorage]);
    expect(stored()).not.toContain("CANARY-甲的字");
    expect(currentUrl()).not.toContain("CANARY");
    cleanup();
    // The tabs go with the session; so does what was kept for them.
    server.use(signedInHandler(SAMPLE_ADMIN));
    openAt(workspaceUrl(1));
    await screen.findByTestId("ws-annotation-card");
    await settled();

    expect(textBox()).toHaveValue("");
    expect(status()).toBe("尚未儲存");
  });
});

describe("換了帳號就清掉", () => {
  const NOTICE = "已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。";
  let session = "session-1";

  beforeEach(() => {
    session = "session-1";
    vi.spyOn(document, "cookie", "get").mockImplementation(() => `__Host-ls_csrf=${session}`);
    return () => {
      vi.restoreAllMocks();
    };
  });

  function signInElsewhere(): void {
    session = "session-2";
    server.use(signedInHandler(SAMPLE_ADMIN));
  }

  const nothingOfHis = () => {
    expect(hasUnsavedAnswers()).toBe(false);
    expect(unsavedAnswers(workspaceTab()?.id ?? "")).toEqual([]);
  };

  it.each([
    ["改過沒有存，按送出", true, () => userEvent.click(submitButton())],
    ["改過沒有存，再讀取一次", true, () => userEvent.click(row(5))],
    ["沒有改過", false, () => userEvent.click(row(5))],
  ])("%s", async (_name, isChanged, act_) => {
    await open();
    if (isChanged) await changeItem(1);
    signInElsewhere();
    await act_();

    if (isChanged) await noticed(NOTICE, "warning");
    await settled();
    await settled();
    if (!isChanged) expect(notice()).toBeNull();
    nothingOfHis();
    expect(writesOf(backend)).toEqual([]);
    await waitFor(() => {
      expect(status()).toBe("尚未儲存");
    });
    expect(chosen()).toEqual(["positive"]);
  });

  it("寫入還沒回來: the result is neither told nor shown, and goes to nobody else", async () => {
    await open();
    await changeItem(1);
    const release = backend.hold(({ part }) => part === "submission");
    await userEvent.click(submitButton());
    signInElsewhere();
    await userEvent.click(row(5));
    await noticed(NOTICE, "warning");
    act(release);
    await settled();
    await settled();

    expect(notice()).toHaveTextContent(NOTICE);
    expect(notice()).not.toHaveTextContent(/標記已送出|沒有收到回應/);
    nothingOfHis();
    expect(writesOf(backend)).toHaveLength(1);
    expect(browserAsks()).toBe(false);
  });
});
