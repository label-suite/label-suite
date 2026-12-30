/**
 * Sending a review on the real route (annotation-review-submission 7.2, 7.3;
 * spec 04-02 §審核員送出, §審核員送出被擋時, §審核員送出之後往哪): what is told when it
 * cannot go out, what is sent, and where he is afterwards. The real router,
 * guards and shell are rendered; MSW only drives the screen states, and what
 * the platform makes of a review is proved by its own tests.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  taskBody,
  taskData,
  taskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  reviewSummaryDataHandler,
  unitsPageHandler,
} from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import {
  FREE_TEXT,
  MULTI,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  TASK_ID,
  annotatorIdOf,
  itemIdOf,
  reviewBackend,
  reviewUrl,
  unitIdOf,
  type ReviewBackend,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import { pruneUnsavedReviews } from "@/features/annotation/annotation-workspace/review/unsaved-reviews";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentQuery,
  currentRouter,
  currentUrl,
  openAt,
} from "./annotation-list-page.test-helper";

type Language = "zh-TW" | "en";
const LANGUAGES: readonly Language[] = ["zh-TW", "en"];
const WORDS = {
  "zh-TW": { submit: "送出審核", accept: "通過", modify: "修正", bypass: "無法裁決" },
  en: { submit: "Submit review", accept: "Approve", modify: "Modify", bypass: "Cannot adjudicate" },
} as const;
const SUBMIT = WORDS["zh-TW"].submit;

let backend: ReviewBackend;

beforeEach(() => {
  backend = reviewBackend(3, 2);
  server.use(
    ...backend.handlers,
    taskHandler(() =>
      HttpResponse.json(
        taskBody(
          taskData({
            actingRole: "reviewer",
            itemCount: null,
            workStats: null,
            resumeDatasetItemId: null,
          }),
        ),
      ),
    ),
    unitsPageHandler({ items: [] }),
    reviewSummaryDataHandler(),
  );
});
afterEach(async () => {
  pruneUnsavedReviews([]);
  await changeInterfaceLanguage("zh-TW");
});

/** The task has these output types, each of them answered. */
function answered(...outputs: { key: string }[]): void {
  const values = {
    [SINGLE.key]: { paths: [["negative"]] },
    [MULTI.key]: { paths: [["surprise"]] },
    [FREE_TEXT.key]: { text: "CANARY-原來的回答" },
  };
  backend.outputTypes = [SINGLE, MULTI, FREE_TEXT].filter(({ key }) =>
    outputs.some((each) => each.key === key),
  );
  for (const unit of backend.units) {
    unit.outputs = backend.outputTypes.map(({ key }) => ({
      outputType: key,
      value: values[key] ?? null,
      bypassed: false,
      bypassReason: "",
    }));
  }
}

async function settled(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}
async function open(item = 1, who = 1, language: Language = "zh-TW"): Promise<void> {
  await changeInterfaceLanguage(language);
  openAt(reviewUrl(item, who));
  await screen.findAllByTestId("ws-review-card");
  await screen.findByTestId("ws-unit-list");
  await settled();
}

const card = (index: number) => screen.getAllByTestId("ws-review-card")[index] ?? document.body;
const press = (name: string, index = 0) =>
  userEvent.click(within(card(index)).getByRole("button", { name }));
const submit = (name: string = SUBMIT) => userEvent.click(screen.getByRole("button", { name }));
const notices = () =>
  [...document.querySelectorAll("[data-slot=toast]")].map(({ textContent }) => textContent).join();
/** Empties the text of the free text's card. */
const clearText = (index: number) =>
  userEvent.clear(within(within(card(index)).getByTestId("ws-correction")).getByRole("textbox"));
const crumb = () =>
  within(screen.getByTestId("entry-breadcrumb")).getAllByRole("listitem")[2]?.textContent;

describe("被擋下時指名", () => {
  it("[04-02-S174] 審核送出指名未決策的, and the focus is on its decisions", async () => {
    answered(SINGLE, MULTI, FREE_TEXT);
    await open();
    await press("通過");
    await press("通過", 2);
    await submit();

    expect(await screen.findByText(`請完成以下輸出類型的審核決策：${MULTI.name}`)).toBeVisible();
    expect(within(card(1)).getByTestId("ws-decision-approve")).toHaveFocus();
    expect(backend.count("review")).toBe(0);
    expect(crumb()).toBe("審核單位 s-1 · 標記員1");
  });

  it("[04-02-S176] 被擋時按鈕仍可點, and looks as if it can be", async () => {
    await open();
    const button = screen.getByRole("button", { name: SUBMIT });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-disabled", "true");
    await submit();

    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-disabled", "true");
    expect(card(0).querySelector("[aria-invalid=true], [data-fault]")).toBeNull();
  });

  describe.each(LANGUAGES)("%s", (language) => {
    const words = WORDS[language];
    const empty =
      language === "en"
        ? "The following output types have no answer. Fill in the answer: "
        : "以下輸出類型的答案是空的，請填寫答案：";
    const unchanged =
      language === "en"
        ? "The following output types are marked Modify but the answer has not changed. Change the answer or choose another decision: "
        : "以下輸出類型選了「修正」但答案沒有改過，請修改答案或改選其他決策：";
    const undecided =
      language === "en"
        ? "Please decide on the following output types before submitting: "
        : "請完成以下輸出類型的審核決策：";

    it.each([["modify"], ["accept"]] as const)(
      "[04-02-S175] 審核送出指名空答案的: emptied and %s",
      async (made) => {
        await open(1, 1, language);
        // Pressed once more, the only label goes.
        await press("negative");
        await press(words[made]);
        await submit(words.submit);

        expect(await screen.findByText(`${empty}${SINGLE.name}`)).toBeVisible();
        expect(notices()).not.toContain(undecided);
        expect(within(card(0)).getByTestId("ws-correction").contains(document.activeElement)).toBe(
          true,
        );
        expect(backend.count("review")).toBe(0);
      },
    );

    it("[04-02-S175] 審核送出指名空答案的: emptied and what cannot be decided goes out", async () => {
      answered(SINGLE, FREE_TEXT);
      await open(1, 1, language);
      await press("negative");
      await press(words.bypass);
      await press(words.accept, 1);
      await submit(words.submit);
      await waitFor(() => {
        expect(backend.count("review")).toBe(1);
      });

      expect(backend.unit(1).state).toBe("disputed");
    });

    it.each([
      ["(1) not changed", false, "accept", unchanged, SINGLE],
      ["(2) changed and changed back", true, "accept", unchanged, SINGLE],
      ["(3) the other is not decided", false, null, undecided, FREE_TEXT],
      ["(4) the other is emptied", false, "empty", empty, FREE_TEXT],
    ] as const)(
      "[04-02-S430] 選了修正卻沒改答案要擋: %s",
      async (_what, isBackAgain, other, sentence, named) => {
        answered(SINGLE, FREE_TEXT);
        await open(1, 1, language);
        if (isBackAgain) {
          await press("positive");
          await press("negative");
        }
        await press(words.modify);
        if (other === "empty") await clearText(1);
        if (other !== null) await press(words.accept, 1);
        await submit(words.submit);

        expect(await screen.findByText(`${sentence}${named.name}`)).toBeVisible();
        const all = [empty, unchanged, undecided].filter((each) => notices().includes(each));
        expect(all).toEqual([sentence]);
        expect(backend.count("review")).toBe(0);
        expect(screen.getAllByTestId("ws-review-card")).toHaveLength(2);
      },
    );
  });

  it("the platform finds what the browser had not seen: the same words, and all stays", async () => {
    backend.invalid = [{ field: "outputs.0", code: "answer_required" }];
    await open();
    await press("通過");
    await submit();

    expect(
      await screen.findByText(`以下輸出類型的答案是空的，請填寫答案：${SINGLE.name}`),
    ).toBeVisible();
    expect(within(card(0)).getByRole("button", { name: "通過" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("送出", () => {
  it("[04-02-S32] 提交鍵依角色分流: the key is the button, also from the field of a reason", async () => {
    answered(SINGLE, FREE_TEXT);
    await open();
    await press("修正");
    await press("positive");
    const reason = within(card(0)).getByRole("textbox", { name: "理由（選填）" });
    await userEvent.type(reason, "CANARY-理由{Control>}{Enter}{/Control}");
    expect(
      await screen.findByText(`請完成以下輸出類型的審核決策：${FREE_TEXT.name}`),
    ).toBeVisible();
    expect(backend.count("review")).toBe(0);

    await press("通過", 1);
    await userEvent.click(reason);
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    await settled();
    expect(backend.reviews()).toHaveLength(1);
    expect(backend.reviews()[0]?.outputs[0]).toMatchObject({
      decision: "modify",
      reason: "CANARY-理由",
      value: { paths: [["positive"]] },
    });
  });

  it("[04-02-S32] 提交鍵依角色分流: on a finalized unit it only stops the browser", async () => {
    const unit = backend.unit(1);
    Object.assign(unit, { branch: "finalized", state: "finalized" });
    openAt(reviewUrl(1));
    await screen.findByTestId("ws-unit-list");
    await settled();
    const before = backend.asked.length;
    let isStopped = false;
    const watch = (event: KeyboardEvent) => {
      if (event.key === "Enter") isStopped = event.defaultPrevented;
    };
    window.addEventListener("keydown", watch);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    window.removeEventListener("keydown", watch);
    await settled();

    expect(isStopped).toBe(true);
    expect(backend.asked).toHaveLength(before);
    expect(notices()).toBe("");
  });

  it("the time he looked at the unit goes along, and a second try begins at the same moment", async () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    backend.losesReviews = true;
    await open();
    await press("無法裁決");
    await settled();
    await submit();
    await screen.findByText(/^沒有收到回應/);
    backend.losesReviews = false;
    await submit();
    await screen.findByText("審核已送出");
    focus.mockRestore();

    const [first, second] = backend.reviews();
    expect(first?.leadTimeMs).toBeGreaterThan(0);
    expect(second?.startedAt).toBe(first?.startedAt);
    expect(second?.leadTimeMs).toBeGreaterThan(first?.leadTimeMs ?? 0);
  });

  it("連按只送一次, and until the answer is there the cards can only be read", async () => {
    await open();
    await press("通過");
    await settled();
    const release = backend.hold(({ part }) => part === "review");
    const button = screen.getByRole("button", { name: SUBMIT });
    act(() => {
      button.click();
      button.click();
    });
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => {
      expect(backend.count("review")).toBe(1);
    });

    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    // Neither the buttons, the controls nor the keys change what is on its way.
    await press("修正");
    expect(within(card(0)).queryByRole("button", { name: "positive" })).toBeNull();
    await userEvent.keyboard("b");
    expect(within(card(0)).getByRole("button", { name: "通過" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    release();
    await settled();
    expect(backend.count("review")).toBe(1);
  });

  it("no draft goes out behind the review: a reason he was still writing is in the review alone", async () => {
    await open();
    await press("無法裁決");
    await settled();
    const drafts = backend.count("draft");
    await userEvent.type(
      within(card(0)).getByRole("textbox", { name: "理由（選填）" }),
      "CANARY-最後一句{Control>}{Enter}{/Control}",
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));

    expect(backend.reviews()[0]?.outputs[0]?.reason).toBe("CANARY-最後一句");
    expect(backend.count("draft")).toBe(drafts);
  });

  it("a draft that is refused because the review stands says nothing and reads nothing", async () => {
    await open();
    backend.trouble.set("draft", "REVIEW_UNIT_NOT_REVIEWABLE");
    const release = backend.hold(({ part }) => part === "draft");
    await press("無法裁決");
    await submit();
    await screen.findByText("審核已送出");
    await settled();
    const reads = backend.count("unit");
    release();
    await settled();

    expect(backend.count("unit")).toBe(reads);
    expect(notices()).toContain("審核已送出");
  });

  it("沒有收到回應時可以再按: all is as it was, and the same again stands once", async () => {
    backend.losesReviews = true;
    await open();
    await press("無法裁決");
    await settled();
    await submit();
    expect(
      await screen.findByText("沒有收到回應，不確定有沒有存入。你填的內容還在，請再按一次。"),
    ).toBeVisible();
    expect(within(card(0)).getByRole("button", { name: "無法裁決" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    backend.losesReviews = false;
    await submit();
    await screen.findByText("審核已送出");

    expect(backend.reviews()).toHaveLength(2);
    expect(backend.reviews()[1]?.outputs).toEqual(backend.reviews()[0]?.outputs);
    expect(backend.unit(1).review?.version).toBe(1);
  });

  describe("a lost answer, and then another decision: he sees what was kept", () => {
    /** His first review stands, and he does not know. */
    async function loseTheAnswer(): Promise<void> {
      backend.losesReviews = true;
      await open();
      await press("無法裁決");
      await settled();
      await submit();
      await screen.findByText(/^沒有收到回應/);
      backend.losesReviews = false;
    }
    /** The card of what he sent first, with the way to change it. */
    async function expectTheFirst(): Promise<void> {
      const card = await screen.findByTestId("ws-review-submitted-card");
      expect(within(card).getByTestId("ws-review-submitted-decision")).toHaveTextContent(
        "單一標籤：無法裁決",
      );
      expect(card).not.toHaveTextContent("positive");
      expect(within(card).getByRole("heading", { level: 3 })).toHaveFocus();
      expect(within(card).getByRole("button", { name: "修改我的審核" })).toBeVisible();
      expect(backend.unit(1).review?.version).toBe(1);
    }

    it("as soon as the draft of it is refused", async () => {
      await loseTheAnswer();
      await press("修正");

      await expectTheFirst();
    });

    it("or when he sends it, with the words that this one was not kept", async () => {
      await loseTheAnswer();
      backend.trouble.set("draft", "offline");
      await press("修正");
      await press("positive");
      await submit();

      expect(
        await screen.findByText("這個單位已經在其他分頁送出審核，這次沒有寫入。"),
      ).toBeVisible();
      await expectTheFirst();
    });
  });

  it("標記員剛改了答案: nothing is sent or lost, and the words stay until he closes them", async () => {
    await open();
    await press("修正");
    await press("positive");
    await settled();
    backend.answerAnew(1, SINGLE.key, { paths: [["positive"]] });
    await submit();

    expect(
      await screen.findByText("標記員剛才改了答案，這次沒有送出。請重新載入，看過新的答案再決定。"),
    ).toBeVisible();
    expect(within(card(0)).getByRole("button", { name: "positive" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("ws-original-answer")).toHaveTextContent("negative");
    expect(backend.unit(1).review).toBeNull();
  });

  it("別的視窗已經送出，內容不同: what is there now, and what he held is gone", async () => {
    await open();
    await press("修正");
    await press("positive");
    await settled();
    backend.reviewElsewhere(1, [{ decision: "accept" }]);
    await submit();

    expect(await screen.findByText("這個單位已經在其他分頁送出審核，這次沒有寫入。")).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByTestId("ws-review-card")).toBeNull();
    });
    expect(screen.queryByRole("button", { name: SUBMIT })).toBeNull();
    expect(backend.unit(1).review?.version).toBe(1);
  });

  it("不再歸他: what is there now, without a notice", async () => {
    await open();
    await press("通過");
    await settled();
    Object.assign(backend.unit(1), { branch: "not_assigned" });
    await submit();

    expect(await screen.findByTestId("ws-cannot-review")).toBeVisible();
    expect(notices()).toBe("");
  });
});

const units = () => within(screen.getByTestId("ws-unit-list"));
const progress = () => screen.getByTestId("ws-content-scroll").textContent;
/** Decides on the one output type and sends it. */
async function review(name: string): Promise<void> {
  await press(name);
  await settled();
  await submit();
  await screen.findByText(/審核已送出/);
}
/** The title that has the focus. */
function focusedTitle(): HTMLElement {
  const { activeElement: element } = document;
  if (!(element instanceof HTMLElement) || !element.matches("h1, h2, h3"))
    throw new Error("no title has the focus");
  return element;
}
/** Only this unit is left for him to review. */
function onlyUnit(n: number): void {
  for (const unit of backend.units)
    if (unit.n !== n) Object.assign(unit, { state: "finalized", branch: "finalized" });
}

describe("送出之後", () => {
  it("[04-02-S179] 前進時帶上受審標記員: in the same page, the address and the focus go along", async () => {
    await open(1, 1);
    const length = window.history.length;
    await review("無法裁決");
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-1 · 標記員2");
    });
    await screen.findByTestId("ws-review-card");
    await settled();

    expect(currentQuery().get("annotator_id")).toBe(annotatorIdOf(2));
    expect(currentQuery().get("sample_id")).toBe(itemIdOf(1));
    // Nothing of what he sent goes into the address, and going back does not lead to it.
    expect(window.history.length).toBe(length);
    expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
    expect(units().getAllByText("爭議中")).toHaveLength(1);
    expect(screen.getByTestId("ws-content-scroll")).toContainElement(focusedTitle());
    expect(screen.getByTestId("ws-status")).toHaveTextContent("審核單位 s-1 · 標記員2");
    // The new unit holds nothing of the one before.
    expect(within(card(0)).queryAllByRole("button", { pressed: true })).toHaveLength(1);
  });

  it("[04-02-S180] 前進可以往前: the next one stands before this one, and need not be in the loaded rows", async () => {
    backend = reviewBackend(120, 1);
    for (const unit of backend.units)
      if (unit.n !== 2 && unit.n !== 119)
        Object.assign(unit, { state: "finalized", branch: "finalized" });
    server.use(...backend.handlers);
    await open(119);
    await review("無法裁決");
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-2 · 標記員1");
    });

    expect(await screen.findByTestId("ws-review-card")).toBeVisible();
    expect(currentQuery().get("sample_id")).toBe(itemIdOf(2));
  });

  it("[04-02-S181] 定稿的送出停在原地: the row, the progress, and nothing to decide any more", async () => {
    await open();
    const url = currentUrl();
    const release = backend.hold(({ part }) => part === "queue" || part === "frame");
    await review("通過");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: SUBMIT })).toBeNull();
    });
    await settled();

    // Shown at once, before anything of the frame or the column was read again.
    expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
    expect(units().getAllByText("已定稿")).toHaveLength(1);
    const final = within(screen.getByTestId("ws-review-finalized-card"));
    expect(final.getByRole("heading", { name: "審核已定稿" })).toHaveFocus();
    expect(final.getByText("本任務你還有 5 個可處理的審核單位。")).toBeVisible();
    expect(currentUrl()).toBe(url);
    expect(crumb()).toBe("審核單位 s-1 · 標記員1");
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    release();
    await settled();
    expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
  });

  it("成立之後重讀失敗: the load error with 「重試」, never the cards again", async () => {
    await open();
    await press("通過");
    await settled();
    backend.trouble.set("unit", "broken");
    await submit();
    await screen.findByText("審核已送出");
    expect(await screen.findByText("這一筆載入失敗")).toBeVisible();
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    backend.trouble.clear();
    await userEvent.click(
      within(screen.getByTestId("ws-question-card")).getByRole("button", { name: "重試" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("這一筆載入失敗")).toBeNull();
    });

    expect(screen.queryByTestId("ws-review-card")).toBeNull();
  });

  it("[04-02-S182] 沒有可處理單位時導回清單: with the filter and who he is, without the item", async () => {
    onlyUnit(1);
    openAt(`${reviewUrl(1)}&status=pending`);
    await screen.findByTestId("ws-review-card");
    await settled();
    await review("無法裁決");
    await waitFor(() => {
      expect(currentUrl()).toContain(LIST_PATH);
    });

    const query = currentQuery();
    expect(query.get("sample_id")).toBeNull();
    expect(query.get("status")).toBe("pending");
    expect(query.get("role")).toBe("reviewer");
    expect(query.get("task_id")).toBe(TASK_ID);
    expect((await screen.findAllByText("這個任務沒有待你處理的審核"))[0]).toBeVisible();
  });

  it("[04-02-S182] 沒有可處理單位時導回清單: only his own item is left", async () => {
    onlyUnit(1);
    Object.assign(backend.unit(3), { state: "pending", branch: "reviewable" });
    backend.owed = new Set([2]);
    await open(1, 1);
    await review("無法裁決");
    await waitFor(() => {
      expect(currentUrl()).toContain(LIST_PATH);
    });

    expect((await screen.findAllByText("先送出自己的標記，才能審核這一筆"))[0]).toBeVisible();
    expect(screen.queryByText("這個任務沒有待你處理的審核")).toBeNull();
  });

  it("[04-02-S183] 不回退到唯讀單位: none of them is even read", async () => {
    onlyUnit(1);
    await open(1, 1);
    await review("無法裁決");
    await waitFor(() => {
      expect(currentUrl()).toContain(LIST_PATH);
    });
    await settled();

    expect(backend.asked.filter(({ part, id }) => part === "unit" && id !== unitIdOf(1))).toEqual(
      [],
    );
  });

  it("結果回來時已經換到別的單位: he stays where he is, and only the other one changes", async () => {
    await open(1, 1);
    await press("無法裁決");
    await settled();
    const release = backend.hold(({ part }) => part === "review");
    await submit();
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-2 · 標記員1");
    });
    await screen.findByTestId("ws-review-card");
    await settled();
    await press("修正");
    release();
    expect(await screen.findByText("審核單位 s-1 · 標記員1：審核已送出")).toBeVisible();
    await settled();

    expect(crumb()).toBe("審核單位 s-2 · 標記員1");
    expect(currentQuery().get("annotator_id")).toBe(annotatorIdOf(1));
    expect(within(card(0)).getByRole("button", { name: "修正" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(units().getAllByText("爭議中")).toHaveLength(1);
    expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
    // He goes back to it: what was sent is not there to be decided again.
    await userEvent.click(screen.getByRole("button", { name: "上一筆" }));
    await userEvent.click(screen.getByRole("button", { name: "上一筆" }));
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-1 · 標記員1");
    });
    await settled();
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
  });

  it("he comes back to the unit a review led to: the focus stays where he pressed", async () => {
    await open(1, 1);
    await review("無法裁決");
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-1 · 標記員2");
    });
    await screen.findByTestId("ws-review-card");
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await screen.findByTestId("ws-review-card");
    const back = screen.getByRole("button", { name: "上一筆" });
    await userEvent.click(back);
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-1 · 標記員2");
    });
    await screen.findByTestId("ws-review-card");
    await settled();

    expect(back).toHaveFocus();
  });

  it("結果回來時人在另一個頁籤: nothing of it can be decided when he comes back", async () => {
    await open(1, 1);
    await press("無法裁決");
    await settled();
    const release = backend.hold(({ part }) => part === "review");
    await submit();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    release();
    expect(await screen.findByText("審核單位 s-1 · 標記員1：審核已送出")).toBeVisible();
    expect(currentUrl()).toContain(DASHBOARD_PATH);
    await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
    await screen.findByTestId("ws-unit-list");
    await settled();

    expect(crumb()).toBe("審核單位 s-1 · 標記員1");
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
  });

  describe("he leaves the workspace and is back before the answer", () => {
    /** Presses 「送出審核」, holds the answer back, goes away and comes back; the unit was read again. */
    async function leaveAndReturn(): Promise<() => void> {
      const release = backend.hold(({ part }) => part === "review");
      await submit();
      await act(() => currentRouter().navigate(DASHBOARD_PATH));
      await waitFor(() => {
        expect(screen.queryByTestId("ws-root")).toBeNull();
      });
      await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
      await screen.findByTestId("ws-unit-list");
      await settled();
      return release;
    }

    it.each([
      ["通過", "ws-review-finalized-card"],
      ["無法裁決", "ws-review-submitted-card"],
    ])("the page that is there now shows what came of it: %s", async (decision, card) => {
      await open(1, 1);
      await press(decision);
      await settled();
      const release = await leaveAndReturn();
      release();
      await screen.findByText("審核單位 s-1 · 標記員1：審核已送出");

      expect(await screen.findByTestId(card)).toBeVisible();
      expect(screen.queryByTestId("ws-unit-skeleton")).toBeNull();
      expect(screen.queryByTestId("ws-review-card")).toBeNull();
      expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
      await settled();
      expect(progress()).toContain("我已送出審核 1 / 6 個審核單位");
    });

    it("another window had sent another one, which that page has read already", async () => {
      await open(1, 1);
      await press("無法裁決");
      await settled();
      backend.reviewElsewhere(1, [{ decision: "accept" }]);
      const release = await leaveAndReturn();
      release();
      await screen.findByText(/這個單位已經在其他分頁送出審核/);
      await settled();

      expect(screen.getByTestId("ws-review-finalized-card")).toBeVisible();
    });

    it.each(["conflict", "standing"])(
      "an older reading that comes last changes nothing: after a %s",
      async (kind) => {
        await open(1, 1);
        await press("通過");
        await settled();
        await act(() => currentRouter().navigate(DASHBOARD_PATH));
        await waitFor(() => {
          expect(screen.queryByTestId("ws-root")).toBeNull();
        });
        // The next reading of the unit is answered as it is now, and comes last of all.
        const before = backend.count("unit");
        const release = backend.hold(
          ({ part }) => part === "unit" && backend.count("unit") === before + 1,
        );
        await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
        await screen.findByTestId("ws-review-card");
        await waitFor(() => {
          expect(backend.count("unit")).toBe(before + 1);
        });
        if (kind === "conflict") backend.reviewElsewhere(1, [{ decision: "bypass" }]);
        await submit();
        const card = kind === "conflict" ? "ws-review-submitted-card" : "ws-review-finalized-card";
        expect(await screen.findByTestId(card)).toBeVisible();
        release();
        await settled();

        expect(screen.getByTestId(card)).toBeVisible();
        expect(screen.queryByTestId("ws-review-card")).toBeNull();
        // Nor does it come out of what was read once he goes on and is back.
        await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
        await screen.findByTestId("ws-review-card");
        await userEvent.click(screen.getByRole("button", { name: "上一筆" }));
        expect(await screen.findByTestId(card)).toBeVisible();
      },
    );

    it("the unit is not his any more", async () => {
      await open(1, 1);
      await press("通過");
      await settled();
      Object.assign(backend.unit(1), { branch: "not_assigned" });
      const release = await leaveAndReturn();
      release();
      await settled();

      expect(screen.getByTestId("ws-cannot-review")).toBeVisible();
      expect(screen.queryByTestId("ws-review-card")).toBeNull();
    });
  });

  it("a review of a unit he has left that did not arrive stays with that unit", async () => {
    await open(1, 1);
    await press("無法裁決");
    await settled();
    const release = backend.hold(({ part }) => part === "review");
    backend.trouble.set("review", "offline");
    await submit();
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-1 · 標記員2");
    });
    release();
    expect(await screen.findByText(/^審核單位 s-1 · 標記員1：沒有收到回應/)).toBeVisible();
    await screen.findByTestId("ws-review-card");
    await userEvent.click(screen.getByRole("button", { name: "上一筆" }));
    await waitFor(() => {
      expect(crumb()).toBe("審核單位 s-1 · 標記員1");
    });

    expect(
      within(await screen.findByTestId("ws-review-card")).getByRole("button", { name: "無法裁決" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("another language while it is on its way: the notice and the unit are in the new one", async () => {
    await open();
    await press("通過");
    await settled();
    const release = backend.hold(({ part }) => part === "review");
    await submit();
    await act(() => changeInterfaceLanguage("en"));
    release();

    expect(await screen.findByText("Review submitted")).toBeVisible();
    await settled();
    expect(progress()).toContain("1 / 6");
    expect(screen.queryByTestId("ws-review-card")).toBeNull();
  });

  it("nothing of the review is kept in the browser's storage, before or after", async () => {
    const stored = () =>
      JSON.stringify(
        [window.localStorage, window.sessionStorage].map((each) => Object.entries(each)),
      );
    await open();
    await press("無法裁決");
    await userEvent.type(
      within(card(0)).getByRole("textbox", { name: "理由（選填）" }),
      "CANARY-理由",
    );
    expect(stored()).not.toContain("CANARY-理由");
    await submit();
    await screen.findByText("審核已送出");
    await settled();

    expect(stored()).not.toContain("CANARY-理由");
    expect(currentUrl()).not.toContain("CANARY");
  });
});
