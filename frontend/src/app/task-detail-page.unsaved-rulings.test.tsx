/**
 * What a project leader has not confirmed (spec 03-03 §負責人裁定 第 16、20、21 條;
 * leader-rulings specs leader-dispute-blocks 「還沒確認的裁定留在頁籤裡」), through
 * the real router and shell: it stays while he goes about, there is one question
 * before it goes, and he is told when it went by itself.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasUnsavedLeaderRulings, pruneUnsavedLeaderRulings } from "@/features/annotation";
import {
  leaderBackend,
  leaderUnit,
  removed,
  unitIdOf,
  type LeaderAsked,
  type LeaderBackend,
} from "@/features/annotation/leader-rulings/leader-fixtures.test-helper";
import {
  clearWorkspaceTabs,
  commitWorkspaceTabs,
  getWorkspaceTabsSnapshot,
} from "@/features/app-shell";
import { settingsEditKey, pruneUnsavedWork } from "@/features/task-management";
import { updatePublishWork } from "@/features/task-management/task-detail/overview/publish-store";
import { storedDataset } from "@/features/task-management/task-detail/settings/basic-info/basic-dataset";
import { settingsData } from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import { startSettingsEdit } from "@/features/task-management/task-detail/settings/settings-edit-store";
import {
  TASK_ID,
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  DETAIL_URL,
  answerTask,
  currentRouter,
  currentUrl,
  openAt,
} from "./task-detail-page.test-helper";

const LANGUAGES = [
  ["zh-TW", true],
  ["en", false],
] as const;
const PROGRESS_URL = `${DETAIL_URL}&tab=annotation-progress`;
const RUNNING = { status: "official_run_in_progress" } as const;

let backend: LeaderBackend;
beforeEach(() => {
  backend = leaderBackend([
    leaderUnit({ n: 1, items: [removed("心房"), removed("淤滯")] }),
    leaderUnit({ n: 2 }),
  ]);
  server.use(...backend.handlers);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  act(() => {
    pruneUnsavedLeaderRulings([]);
    pruneUnsavedWork([]);
  });
});

const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const tab = () =>
  getWorkspaceTabsSnapshot().state.tabs.find(({ display }) => display.kind === "taskDetail");
const dialog = () => screen.queryByRole("alertdialog");
const question = () => screen.findByRole("alertdialog");
const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));
const closeTab = () => press(/^(關閉|Close) .*客服對話意圖標記/);
const goTo = (path: string) => act(() => currentRouter().navigate(path));
const notice = () => document.querySelector("[data-slot=toast-text]")?.textContent ?? "";
const unit = (name: RegExp) => screen.queryByRole("button", { name });
const choice = async (item = 0, which = "a") => {
  const found = (await screen.findAllByTestId(`ws-arbitration-choose-${which}`))[item];
  if (found === undefined) throw new Error("no such choice");
  return found;
};
const reason = () => {
  const [field] = within(screen.getByTestId("leader-ruling-open")).getAllByRole("textbox");
  if (field === undefined) throw new Error("no field");
  return field;
};

/** Opens the tab, chooses for the first item of the first unit and says why. */
async function begin(): Promise<void> {
  answerTask(taskData(RUNNING));
  openAt(PROGRESS_URL);
  await userEvent.click(await choice());
  await userEvent.type(reason(), "範圍對");
}
async function expectKept(): Promise<void> {
  expect(await choice()).toHaveAttribute("aria-pressed", "true");
  expect(reason()).toHaveValue("範圍對");
}
/** Goes to another tab of the task, or back. */
const inner = (zh: string, en: string) =>
  userEvent.click(screen.getByRole("tab", { name: new RegExp(`^(${zh}|${en})$`) }));
const toOverview = () => inner("概覽", "Overview");
const toProgress = () => inner("標記進度", "Annotation progress");

describe.each(LANGUAGES)("%s", (language, isZh) => {
  beforeEach(async () => {
    await changeInterfaceLanguage(language);
  });

  it("[03-03-S513] 還沒確認的負責人裁定會留著也會先問: (1) another tab of the task", async () => {
    await begin();
    await toOverview();
    expect(dialog()).toBeNull();
    await toProgress();

    await expectKept();
    expect(backend.count("ruling")).toBe(0);
  });

  it("[03-03-S513] 還沒確認的負責人裁定會留著也會先問: (2) a ninth workspace tab", async () => {
    await begin();
    const { state } = getWorkspaceTabsSnapshot();
    const [own] = state.tabs;
    if (own === undefined) throw new Error("no tab");
    const others = Array.from({ length: 7 }, (_, index) => ({
      ...own,
      id: `other-${String(index)}`,
      url: DETAIL_URL.replace(TASK_ID, `other-${String(index)}`),
      taskName: `other-${String(index)}`,
      lastActiveAt: own.lastActiveAt + 1 + index,
      unsaved: index !== 3,
    }));
    act(() => {
      commitWorkspaceTabs({ ...state, tabs: [own, ...others] });
    });
    await goTo("/dashboard/dashboard");
    const names = () => getWorkspaceTabsSnapshot().state.tabs.map(({ taskName }) => taskName);
    await waitFor(() => {
      expect(names()).not.toContain("other-3");
    });
    expect(names()).toHaveLength(8);
    await userEvent.click(screen.getByRole("tab", { name: new RegExp(TASK_NAME) }));

    await expectKept();
    expect(dialog()).toBeNull();
    expect(backend.count("ruling")).toBe(0);
  });

  it("[03-03-S513] 還沒確認的負責人裁定會留著也會先問: (3) closing the tab", async () => {
    await begin();
    await closeTab();

    expect(await question()).toHaveAccessibleName(
      isZh ? "放棄還沒存下來的審核內容？" : "Discard unsaved review changes?",
    );
    expect(dialog()).toHaveAccessibleDescription(
      isZh
        ? "還沒存下來的有 1 個審核單位：s-1 · 王小明。關閉後這些內容就沒了。"
        : "Review units with unsaved changes: 1 (s-1 · 王小明). These changes will be lost if you close this tab.",
    );
    await press(isZh ? "取消" : "Cancel");
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    await expectKept();
    await closeTab();
    await question();
    await press(isZh ? "放棄變更" : "Discard changes");
    await waitFor(() => {
      expect(tab()).toBeUndefined();
    });
    expect(hasUnsavedLeaderRulings()).toBe(false);
    expect(backend.count("ruling")).toBe(0);
  });

  it.each([
    ["(1) the settings", "settings"],
    ["(2) revision notes", "work"],
  ] as const)("[03-03-S521] 設定與裁定都沒存時關頁籤只問一次: %s", async (_name, other) => {
    await begin();
    const key = settingsEditKey(tab()?.id ?? "", TASK_ID);
    const leaveSomething = () => {
      act(() => {
        if (other === "work") updatePublishWork(key, (work) => ({ ...work, unanswered: true }));
        else {
          const values = {
            ...{ name: "任務", categoryKeys: [], inputTypeKey: null, outputTypeKeys: [] },
            data: storedDataset(settingsData()),
          };
          startSettingsEdit(key, {
            ...{ section: "basic", revision: "r1", outcome: null, base: values },
            draft: { ...values, name: "乙" },
          });
        }
      });
    };
    leaveSomething();
    await closeTab();

    expect(await question()).toHaveAccessibleName(
      isZh ? "放棄未儲存的變更？" : "Discard unsaved changes?",
    );
    const zh = other === "work" ? "任務有尚未完成的變更" : "設定有尚未儲存的變更";
    const en =
      other === "work" ? "The task has unfinished changes." : "Settings have unsaved changes.";
    expect(dialog()).toHaveAccessibleDescription(
      isZh
        ? `${zh}；另有 1 個審核單位的裁定還沒確認：s-1 · 王小明。關閉後這些內容就沒了。`
        : `${en} Review units with unconfirmed rulings: 1 (s-1 · 王小明). All of this will be lost if you close this tab.`,
    );
    await press(isZh ? "取消" : "Cancel");
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    await expectKept();
    expect(tab()?.unsaved).toBe(true);
    await closeTab();
    await question();
    await press(isZh ? "放棄變更" : "Discard changes");
    await waitFor(() => {
      expect(tab()).toBeUndefined();
    });
    expect(dialog()).toBeNull();
  });

  describe("[03-03-S525] 選過的單位後來變了", () => {
    const GONE = isZh
      ? "s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。"
      : "s-1 · 王小明 no longer needs your ruling, so your choices were not saved.";
    /** Opens the first unit, does something with it, closes it and goes to another tab. */
    async function leaveClosed(chooses: boolean): Promise<void> {
      answerTask(taskData(RUNNING));
      openAt(PROGRESS_URL);
      const button = await choice();
      if (chooses) await userEvent.click(button);
      await userEvent.click(screen.getByRole("button", { name: /^s-1/, expanded: true }));
      await toOverview();
    }

    it("(1) the change settled it: he is told that what he chose is not stored", async () => {
      await leaveClosed(true);
      backend.drop(1);
      await toProgress();

      expect(await screen.findByText(GONE)).toBeInTheDocument();
      expect(unit(/^s-1/)).toBeNull();
      expect(hasUnsavedLeaderRulings()).toBe(false);
    });

    it("(2) he had chosen nothing: nothing is told", async () => {
      await leaveClosed(false);
      backend.drop(1);
      await toProgress();

      expect(await screen.findByRole("button", { name: /^s-2/ })).toBeVisible();
      await settled();
      expect(unit(/^s-1/)).toBeNull();
      expect(notice()).toBe("");
    });

    it("(3) it is still his: he has to load the new review before he sees its items", async () => {
      await leaveClosed(true);
      Object.assign(backend.unit(1), {
        revision: "2",
        arbitration: { items: [removed("左心耳")], agreedRelations: [] },
      });
      await toProgress();
      const line = await screen.findByRole("button", {
        name: isZh ? /^s-1.*已選 1 項/ : /^s-1.*1 chosen/,
      });
      await userEvent.click(line);

      const open = screen.getByTestId("leader-ruling-open");
      expect(await within(open).findByTestId("leader-ruling-changed")).toHaveTextContent(
        isZh ? "內容有變動，重新載入後再確認。" : "Something changed. Reload before you confirm.",
      );
      expect(within(open).getByTestId("leader-ruling-reviewer")).toBeVisible();
      expect(within(open).getByTestId("ws-question-card")).toBeVisible();
      expect(within(open).queryByTestId("ws-arbitration-item")).toBeNull();
      await press(isZh ? "重新載入" : "Reload");
      expect(await screen.findAllByTestId("ws-arbitration-item")).toHaveLength(1);
      expect(open).toHaveTextContent("左心耳");
      expect(await choice()).toHaveAttribute("aria-pressed", "false");
    });

    it("(4) it has moved to another page: nothing is told, and it is still asked about", async () => {
      backend.units = Array.from({ length: 21 }, (_, index) => leaderUnit({ n: 21 - index }));
      answerTask(taskData(RUNNING));
      openAt(`${PROGRESS_URL}&ap_ruling_page=2`);
      await userEvent.click(await choice());
      await userEvent.click(screen.getByRole("button", { name: /^s-1 /, expanded: true }));
      await toOverview();
      backend.drop(21);
      await toProgress();

      expect(
        await screen.findByRole("button", {
          name: isZh ? /^s-1 .*已選 1 項/ : /^s-1 .*1 chosen/,
        }),
      ).toBeVisible();
      await settled();
      expect(notice()).toBe("");
      await closeTab();
      expect(await question()).toHaveAccessibleDescription(/s-1 · 王小明/);
    });

    it("(5) nobody answers for it: nothing is told, and it is still asked about", async () => {
      await leaveClosed(true);
      backend.drop(1);
      backend.trouble.set(unitIdOf(1), "offline");
      await toProgress();
      await waitFor(() => {
        expect(unit(/^s-1/)).toBeNull();
        expect(unit(/^s-2/)).toBeVisible();
      });
      await settled();

      expect(notice()).toBe("");
      await closeTab();
      expect(await question()).toHaveAccessibleDescription(/s-1 · 王小明/);
    });
  });
});

describe("晚到的結果只動它自己的單位", () => {
  const isRuling = ({ part }: LeaderAsked) => part === "ruling";
  /** Confirms the first unit; its answer waits. */
  async function confirmFirst(): Promise<() => void> {
    await begin();
    await userEvent.click(await choice(1));
    const release = backend.hold(isRuling);
    await userEvent.click(screen.getByTestId("leader-ruling-confirm"));
    await waitFor(() => {
      expect(backend.count("ruling")).toBe(1);
    });
    return release;
  }

  it("the question is open and names both: it stays with the other one, and is answered once", async () => {
    const release = await confirmFirst();
    await userEvent.click(screen.getByRole("button", { name: /^s-2/ }));
    await waitFor(async () => {
      expect(await screen.findAllByTestId("ws-arbitration-item")).toHaveLength(1);
    });
    await userEvent.click(await choice());
    await closeTab();
    expect(await question()).toHaveAccessibleDescription(
      /2 個審核單位：s-1 · 王小明、s-2 · 王小明/,
    );
    release();

    await waitFor(() => {
      expect(dialog()).toHaveAccessibleDescription(/1 個審核單位：s-2 · 王小明/);
    });
    expect(notice()).toBe("已完成裁定：s-1 · 王小明");
    await press("放棄變更");
    await waitFor(() => {
      expect(tab()).toBeUndefined();
    });
  });

  it("the question is open and names only that one: it goes by itself, and the tab stays", async () => {
    const release = await confirmFirst();
    await closeTab();
    await question();
    release();

    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    expect(tab()).toBeDefined();
    expect(notice()).toBe("已完成裁定：s-1 · 王小明");
  });

  it("the list becomes shorter while he is asked: the page number waits for his answer", async () => {
    backend.units = Array.from({ length: 21 }, (_, index) => leaderUnit({ n: index + 1 }));
    answerTask(taskData(RUNNING));
    openAt(`${PROGRESS_URL}&ap_ruling_page=2`);
    await userEvent.click(await choice());
    // Something of another unit is unconfirmed, too, so there is still something to ask about.
    const release = backend.hold(isRuling);
    await userEvent.click(screen.getByTestId("leader-ruling-confirm"));
    const key = settingsEditKey(tab()?.id ?? "", TASK_ID);
    act(() => {
      updatePublishWork(key, (work) => ({ ...work, unanswered: true }));
    });
    await closeTab();
    await question();
    release();
    await waitFor(() => {
      expect(backend.ruled.size).toBe(1);
    });
    await settled();

    expect(dialog()).toBeInTheDocument();
    expect(currentUrl()).toBe(`${PROGRESS_URL}&ap_ruling_page=2`);
    await press("取消");
    await waitFor(() => {
      expect(currentUrl()).toBe(PROGRESS_URL);
    });
  });

  it("he closed the tab: nothing is told", async () => {
    const release = await confirmFirst();
    await goTo("/dashboard/dashboard");
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await userEvent.click(screen.getByRole("tab", { name: new RegExp(TASK_NAME) }));
    await screen.findByTestId("leader-ruling-card");
    await closeTab();
    await question();
    await press("放棄變更");
    await waitFor(() => {
      expect(tab()).toBeUndefined();
    });
    release();
    await settled();

    expect(notice()).toBe("");
  });
});

describe("重新整理之前先問，不論在哪一個工作頁籤", () => {
  /** How often the page asks to stay when the browser is about to load it anew. */
  const asks = () => {
    const event = new Event("beforeunload", { cancelable: true });
    const prevent = vi.spyOn(event, "preventDefault");
    window.dispatchEvent(event);
    return prevent.mock.calls.length;
  };
  const toDashboard = async () => {
    await goTo("/dashboard/dashboard");
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
  };

  it("he is at another workspace tab, and the page of the task is gone: once", async () => {
    await begin();
    expect(asks()).toBe(1);
    await toDashboard();
    expect(screen.queryByTestId("leader-ruling-card")).toBeNull();

    expect(asks()).toBe(1);
    await userEvent.click(screen.getByRole("tab", { name: new RegExp(TASK_NAME) }));
    await expectKept();
  });

  it("nothing is asked once he has given it up, wherever he does", async () => {
    await begin();
    await toDashboard();
    await closeTab();
    await question();
    await press("放棄變更");
    await waitFor(() => {
      expect(tab()).toBeUndefined();
    });

    expect(asks()).toBe(0);
    expect(hasUnsavedLeaderRulings()).toBe(false);
  });

  it("signing out takes it away, also while the page of the task is not shown", async () => {
    await begin();
    await toDashboard();
    // What the end of a sign-in does to the tabs, whoever ended it (app-root.tabs.test).
    act(() => {
      clearWorkspaceTabs();
    });

    expect(hasUnsavedLeaderRulings()).toBe(false);
    expect(asks()).toBe(0);
  });
});

it("two units are not his any more: he is told of both, though each is found out about by itself", async () => {
  await begin();
  await userEvent.click(screen.getByRole("button", { name: /^s-2/ }));
  await waitFor(async () => {
    expect(await screen.findAllByTestId("ws-arbitration-item")).toHaveLength(1);
  });
  await userEvent.click(await choice());
  await toOverview();
  backend.drop(1);
  backend.drop(2);
  const release = backend.hold(({ part, id }) => part === "unit" && id === unitIdOf(1));
  await toProgress();
  // The answer about the first is late, and holds the other one back by nothing.
  await waitFor(() => {
    expect(notice()).toBe("s-2 · 王小明現在不用由你裁定了，剛才選的沒有存入。");
  });
  release();

  await waitFor(() => {
    expect(notice()).toBe("s-2 · 王小明、s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。");
  });
  expect(hasUnsavedLeaderRulings()).toBe(false);
});

describe("沒有收到回應之後又改選", () => {
  /** Confirms A, whose answer never comes, and chooses B. */
  async function chooseAnother(isStored: boolean): Promise<void> {
    backend.units = [leaderUnit({ n: 1 }), leaderUnit({ n: 2 })];
    answerTask(taskData(RUNNING));
    openAt(PROGRESS_URL);
    await userEvent.click(await choice());
    if (isStored) backend.losesAnswers = true;
    else backend.trouble.set("ruling", "offline");
    await userEvent.click(screen.getByTestId("leader-ruling-confirm"));
    await waitFor(() => {
      expect(notice()).toMatch(/^沒有收到回應/);
    });
    backend.losesAnswers = false;
    backend.trouble.clear();
    await userEvent.click(await choice(0, "b"));
  }

  it("the unit is away for a moment: what he does not choose any more is never stored", async () => {
    await chooseAnother(false);
    await toOverview();
    const [unitOne] = backend.units;
    if (unitOne === undefined) throw new Error("no unit");
    backend.drop(1);
    const release = backend.hold(({ part }) => part === "unit");
    await toProgress();
    // Once by the block, which still has it from before, and once because the list has not.
    await waitFor(() => {
      expect(backend.count("unit", unitIdOf(1))).toBe(3);
    });
    // The arbiter who was enabled is disabled again.
    backend.units = [unitOne, ...backend.units];
    release();

    await waitFor(() => {
      expect(notice()).toBe(
        "s-1 · 王小明：沒有收到回應，不確定有沒有存入。s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。",
      );
    });
    expect(backend.count("ruling")).toBe(1);
    expect(backend.ruled.size).toBe(0);
  });

  it("he goes to another page before it is found out: he is told there", async () => {
    await chooseAnother(false);
    await toOverview();
    backend.drop(1, "LEADER_RULING_NOT_OPEN");
    const release = backend.hold(({ part, id }) => part === "unit" && id === unitIdOf(1));
    await toProgress();
    await waitFor(() => {
      expect(backend.count("unit", unitIdOf(1))).toBe(3);
    });
    await goTo("/dashboard/dashboard");
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    expect(screen.queryByTestId("leader-ruling-card")).toBeNull();
    release();

    await waitFor(() => {
      expect(notice()).toBe(
        "s-1 · 王小明：沒有收到回應，不確定有沒有存入。s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。",
      );
    });
    expect(hasUnsavedLeaderRulings()).toBe(false);
  });

  it("the check whether he had ruled fails: nothing false is said, and it is asked again", async () => {
    await chooseAnother(true);
    const release = backend.hold(({ part }) => part === "ruling");
    await userEvent.click(screen.getByTestId("leader-ruling-confirm"));
    await waitFor(() => {
      expect(backend.count("ruling")).toBe(2);
    });
    backend.trouble.set("ruling", "offline");
    release();
    await waitFor(() => {
      expect(backend.count("ruling")).toBe(3);
    });
    await settled();

    expect(notice()).toMatch(/^沒有收到回應，不確定有沒有存入。你填的內容還在/);
    expect(await choice(0, "b")).toHaveAttribute("aria-pressed", "true");
    expect(hasUnsavedLeaderRulings()).toBe(true);
    backend.trouble.clear();
    await toOverview();
    await toProgress();
    await waitFor(() => {
      expect(notice()).toBe(
        "s-1 · 王小明：沒有收到回應，不確定有沒有存入。s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。",
      );
    });
    // Finding out only reads: nothing was sent but by his own two presses.
    expect(backend.count("ruling")).toBe(3);
    expect(backend.ruled.get(1)?.items[0]?.choice).toBe("annotator");
    expect(hasUnsavedLeaderRulings()).toBe(false);
  });
});

it("nothing of it is in the address or in the browser's storage", async () => {
  await begin();
  await userEvent.type(reason(), "CANARY-裁定理由");

  const stored = [window.sessionStorage, window.localStorage].flatMap((storage) =>
    Object.keys(storage).map((key) => storage.getItem(key)),
  );
  expect(`${stored.join()}${window.location.href}${currentUrl()}`).not.toContain("CANARY");
});

it.each(["notFound", "reviewer"] as const)(
  "the task or the role is gone (%s): it goes",
  async (how) => {
    await begin();
    expect(hasUnsavedLeaderRulings()).toBe(true);
    answerTask(how === "reviewer" ? taskData({ ...RUNNING, roles: ["reviewer"] }) : "NOT_FOUND");
    await toOverview();

    await waitFor(() => {
      expect(hasUnsavedLeaderRulings()).toBe(false);
    });
  },
);
