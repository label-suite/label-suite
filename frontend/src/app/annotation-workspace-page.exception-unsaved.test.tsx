/**
 * What a project leader has not confirmed, on the real route (final-exceptions
 * 7.6; spec 04-02 §例外處置畫面的外殼 第 8 條; spec 07-02 §未儲存保護).
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import {
  ENTITY,
  FREE_TEXT,
  RELATION,
  SCORE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  exceptionBackend,
  exceptionIdOf,
  exceptionUnit,
  exceptionUrl,
  left,
  type ExceptionBackend,
} from "@/features/annotation/annotation-workspace/exception/exception-fixtures.test-helper";
import {
  hasUnsavedExceptions,
  pruneUnsavedExceptions,
} from "@/features/annotation/annotation-workspace/exception/unsaved-exceptions";
import {
  ABSENT,
  TEXT,
  dispute,
  entity,
  relationTo,
  sideWith,
} from "@/features/annotation/annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import {
  reviewBackend,
  reviewUrl,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import { reviewed } from "@/features/annotation/annotation-workspace/review/review-unit-data.test-helper";
import { commitWorkspaceTabs, getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { DASHBOARD_PATH, currentQuery, currentRouter } from "./annotation-list-page.test-helper";
import {
  LANGUAGES,
  openException,
  press,
  settled,
} from "./annotation-workspace-page.exception.test-helper";

const WORDS = {
  "zh-TW": {
    title: "放棄還沒存下來的審核內容？",
    keep: "取消",
    discard: "放棄變更",
    says: (n: number, list: string) =>
      `還沒存下來的有 ${String(n)} 項例外：${list}。關閉後這些內容就沒了。`,
    separator: "、",
    more: " 等",
    next: "下一項",
  },
  en: {
    title: "Discard unsaved review changes?",
    keep: "Cancel",
    discard: "Discard changes",
    says: (n: number, list: string) =>
      `Exceptions with unsaved changes: ${String(n)} (${list}). These changes will be lost if you close this tab.`,
    separator: ", ",
    more: " and more",
    next: "Next exception",
  },
} as const;

let backend: ExceptionBackend;
/** A text of the first annotator, and an entity of the second. */
beforeEach(() => {
  const value = { text: "CANARY-標記員寫的" };
  backend = exceptionBackend([
    exceptionUnit({
      n: 1,
      answer: [reviewed(FREE_TEXT, value, { answerMark: null })],
      disputes: [{ ...dispute(FREE_TEXT, sideWith(value), ABSENT), isWhole: true }],
    }),
    exceptionUnit({
      n: 2,
      annotator: { annotatorId: "other", name: "李小華", code: null },
      disputes: [left("心房")],
    }),
  ]);
  backend.outputTypes = [FREE_TEXT, ENTITY];
});
afterEach(() => {
  pruneUnsavedExceptions([]);
});

const action = (name: string) => screen.getByTestId(`ws-exception-pool-action-${name}`);
const choose = (name: string) => userEvent.click(action(name));
const reason = () => screen.getByTestId("ws-exception-pool-reason");
const own = () =>
  within(screen.getByTestId("ws-exception-pool-custom-answer")).getByRole("textbox");
const pressed = (name: string) => action(name).getAttribute("aria-pressed");
const dialog = () => screen.queryByRole("alertdialog");
const tabOf = (role: string) =>
  getWorkspaceTabsSnapshot().state.tabs.find(({ url }) => url.includes(`role=${role}`)) ?? null;
const at = () => currentQuery().get("exception_id");
const closeTab = () =>
  userEvent.click(screen.getByRole("button", { name: /^(關閉|Close) .*CANARY-任務甲/ }));
const go = async (name: string, to: string) => {
  await press(name);
  await waitFor(() => {
    expect(at()).toBe(to);
  });
  await screen.findByTestId("ws-exception-pool-item-name");
  await settled();
};
/** Whether the browser would ask before a reload. */
const browserAsks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("[04-02-S476] 沒送出的選擇換單位還在", async () => {
  await openException(backend);
  const second = exceptionIdOf(2);
  await choose("adopt_reviewer");
  await userEvent.type(reason(), "CANARY-處置理由");
  await waitFor(() => {
    expect(tabOf("project_leader")?.unsaved).toBe(true);
  });
  expect(browserAsks()).toBe(true);
  await go("下一項", second);
  expect(dialog()).toBeNull();
  await choose("custom_answer");
  await go("上一項", exceptionIdOf(1));
  expect(dialog()).toBeNull();
  expect(pressed("adopt_reviewer")).toBe("true");
  expect(reason()).toHaveValue("CANARY-處置理由");
  await go("下一項", second);

  expect(pressed("custom_answer")).toBe("true");
  expect(backend.sent()).toEqual([]);
});

it.each(LANGUAGES)("[04-02-S477] 關閉頁籤先問沒送出的裁定與處置 (%s)", async (language) => {
  const words = WORDS[language];
  await openException(backend, exceptionUrl(), language);
  await choose("adopt_annotator");
  await closeTab();
  const one = await screen.findByRole("alertdialog", { name: words.title });
  expect(one).toHaveAccessibleDescription(words.says(1, "s-1 · 王小明 · 自由文字"));
  await userEvent.click(within(one).getByRole("button", { name: words.keep }));
  await waitFor(() => {
    expect(dialog()).toBeNull();
  });
  expect(pressed("adopt_annotator")).toBe("true");

  await go(words.next, exceptionIdOf(2));
  await choose("exclude_from_dataset");
  await closeTab();
  const both = await screen.findByRole("alertdialog", { name: words.title });
  expect(both).toHaveAccessibleDescription(
    words.says(2, ["s-1 · 王小明 · 自由文字", "s-2 · 李小華 · 實體辨識"].join(words.separator)),
  );
  await userEvent.click(within(both).getByRole("button", { name: words.discard }));
  await waitFor(() => {
    expect(tabOf("project_leader")).toBeNull();
  });

  expect(hasUnsavedExceptions()).toBe(false);
  expect(backend.sent()).toEqual([]);
});

it("six are counted and five are named", async () => {
  backend.units = Array.from({ length: 6 }, (_, index) => exceptionUnit({ n: index + 1 }));
  await openException(backend);
  for (let n = 1; n <= 6; n += 1) {
    await choose("exclude_from_dataset");
    if (n < 6) await go("下一項", exceptionIdOf(n + 1));
  }
  await closeTab();
  const list = [1, 2, 3, 4, 5].map((n) => `s-${String(n)} · 王小明 · 實體辨識`).join("、");

  expect(await screen.findByRole("alertdialog")).toHaveAccessibleDescription(
    WORDS["zh-TW"].says(6, `${list}${WORDS["zh-TW"].more}`),
  );
});

describe("關了不會不見的就不問", () => {
  it("one he only looked at", async () => {
    await openException(backend);
    expect(tabOf("project_leader")?.unsaved).toBe(false);
    await closeTab();
    await waitFor(() => {
      expect(tabOf("project_leader")).toBeNull();
    });

    expect(dialog()).toBeNull();
  });

  it("the reviewer's tab of the same task is not marked, and is not asked about", async () => {
    server.use(...reviewBackend(1).handlers);
    await openException(backend);
    await choose("exclude_from_dataset");
    await act(() => currentRouter().navigate(reviewUrl(1)));
    await screen.findByTestId("ws-review-card");
    await settled();

    expect(tabOf("reviewer")?.unsaved).toBe(false);
    expect(tabOf("project_leader")?.unsaved).toBe(true);
  });
});

describe("填到一半的也留著", () => {
  const custom = () => within(screen.getByTestId("ws-exception-pool-custom-answer"));

  it("an answer without a reason, after somebody was first: it is asked about and is still there", async () => {
    await openException(backend);
    await choose("custom_answer");
    await userEvent.type(own(), "自己寫的");
    backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
    await userEvent.click(screen.getByTestId("ws-exception-pool-confirm"));
    await userEvent.click(await screen.findByRole("button", { name: "重新載入" }));
    await waitFor(() => {
      expect(pressed("custom_answer")).toBe("false");
    });
    expect(tabOf("project_leader")?.unsaved).toBe(true);
    await go("下一項", exceptionIdOf(2));
    await go("上一項", exceptionIdOf(1));
    await closeTab();
    expect(await screen.findByRole("alertdialog")).toHaveAccessibleDescription(
      WORDS["zh-TW"].says(1, "s-1 · 王小明 · 自由文字"),
    );
    await press("取消");
    await waitFor(() => {
      expect(dialog()).toBeNull();
    });
    await choose("custom_answer");

    expect(own()).toHaveValue("自己寫的");
  });

  describe("a relation he has not added yet", () => {
    beforeEach(() => {
      const triples = [relationTo("左心房")];
      const relation = { ...dispute(RELATION, sideWith({ triples }), ABSENT), isWhole: true };
      const answer = [
        reviewed(
          ENTITY,
          { spans: ["左心耳", "左心房", "淤滯"].map((text) => entity(text)) },
          { answerMark: null },
        ),
        reviewed(RELATION, { triples }, { answerMark: null }),
      ];
      backend.outputTypes = [ENTITY, RELATION];
      backend.units = [1, 2].map((n) => exceptionUnit({ n, answer, disputes: [relation] }));
    });
    const slots = () =>
      custom()
        .getAllByText(/^(E1|Rel|E2)：/)
        .map(({ textContent }) => textContent);
    async function fill(text: string, step: string): Promise<void> {
      const paragraph = screen
        .getByTestId("ws-exception-pool-custom-answer")
        .querySelector<HTMLElement>("[data-testid=preview-segment] p, p");
      if (paragraph === null) throw new Error("no text");
      const from = TEXT.indexOf(text);
      dragSelect(paragraph, from, from + text.length);
      await userEvent.click(custom().getByRole("button", { name: step }));
    }

    it("stays with its item: another decision, another item, another tab, and back", async () => {
      await openException(backend);
      await choose("custom_answer");
      await fill("左心耳", "E1/Arg1");
      await fill("位於", "Relation");
      const filled = slots();
      expect(filled[0]).toContain("左心耳");
      expect(filled[1]).toContain("位於");
      await choose("adopt_annotator");
      await choose("custom_answer");
      expect(slots()).toEqual(filled);

      await go("下一項", exceptionIdOf(2));
      await choose("custom_answer");
      expect(slots().join()).not.toMatch(/左心耳|位於/);
      await go("上一項", exceptionIdOf(1));
      expect(slots()).toEqual(filled);
      await act(() => currentRouter().navigate(DASHBOARD_PATH));
      await waitFor(() => {
        expect(screen.queryByTestId("ws-root")).toBeNull();
      });
      await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
      await screen.findByTestId("ws-exception-pool-custom-answer");
      expect(slots()).toEqual(filled);
      await fill("淤滯", "E2/Arg2");
      await userEvent.click(custom().getByRole("button", { name: "新增" }));

      expect(custom().getAllByTestId("relation-triple-row")).toHaveLength(1);
      expect(slots().join()).not.toMatch(/左心耳|位於|淤滯/);
    });

    it("counts as something to lose, also when no decision is chosen", async () => {
      await openException(backend);
      await choose("custom_answer");
      await fill("左心耳", "E1/Arg1");
      backend.trouble.set("resolution", "EXCEPTION_ALREADY_RESOLVED");
      await choose("adopt_annotator");
      await userEvent.click(screen.getByTestId("ws-exception-pool-confirm"));
      await userEvent.click(await screen.findByRole("button", { name: "重新載入" }));
      await waitFor(() => {
        expect(pressed("adopt_annotator")).toBe("false");
      });
      await closeTab();

      expect(await screen.findByRole("alertdialog")).toBeVisible();
    });

    it("「無法判定」 takes it away, as it does for an annotator", async () => {
      await openException(backend);
      await choose("custom_answer");
      await fill("左心耳", "E1/Arg1");
      const tick = () => custom().getByRole("button", { name: "無法判定 (Bypass)" });
      await userEvent.click(tick());
      await userEvent.click(tick());

      expect(slots().join()).not.toContain("左心耳");
    });
  });

  it("a score that is still being typed when he moves with the keys counts as when he leaves the field", async () => {
    const value = { scores: [{ dimension: "score", value: 4 }] };
    backend.outputTypes = [SCORE];
    backend.units = [1, 2].map((n) =>
      exceptionUnit({
        n,
        answer: [reviewed(SCORE, value, { answerMark: null })],
        disputes: [{ ...dispute(SCORE, sideWith(value), ABSENT), isWhole: true }],
      }),
    );
    await openException(backend);
    await choose("custom_answer");
    await userEvent.type(custom().getByRole("spinbutton"), "9");
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    await waitFor(() => {
      expect(at()).toBe(exceptionIdOf(2));
    });
    await settled();
    await go("上一項", exceptionIdOf(1));

    expect(custom().getByRole("spinbutton")).toHaveValue(5);
  });
});

describe("留在頁籤裡", () => {
  it("another language, another tab and back leave it as it is", async () => {
    await openException(backend);
    await choose("custom_answer");
    await userEvent.type(own(), "自己寫的");
    await act(() => changeInterfaceLanguage("en"));
    await settled();
    expect(own()).toHaveValue("自己寫的");
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
    await screen.findByTestId("ws-exception-pool-custom-answer");
    await settled();

    expect(own()).toHaveValue("自己寫的");
  });

  it("登入結束時清掉", async () => {
    await openException(backend);
    await choose("exclude_from_dataset");
    act(() => {
      commitWorkspaceTabs({ ...getWorkspaceTabsSnapshot().state, tabs: [], activeId: null });
    });

    expect(hasUnsavedExceptions()).toBe(false);
  });

  it("nothing of it is in the address, the storage or the browser's history", async () => {
    await openException(backend);
    await choose("custom_answer");
    await userEvent.type(own(), "CANARY-自己寫的");
    await userEvent.type(reason(), "CANARY-處置理由");
    await go("下一項", exceptionIdOf(2));
    const written = JSON.stringify([
      window.location.href,
      window.history.state,
      currentRouter().state.location,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]);

    expect(written).not.toMatch(/自己寫的|處置理由|標記員寫的|心房/);
  });
});
