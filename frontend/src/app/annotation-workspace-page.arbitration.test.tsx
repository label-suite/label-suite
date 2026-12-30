/**
 * Ruling on a unit in dispute on the real route (annotation-arbitration 7.3;
 * spec 04-02 §仲裁版面, §跨回合、凍結與併發 第 5 條, §審核員送出之後往哪): what is
 * told when it cannot go out, what is sent, and where he is afterwards. The real
 * router, guards and shell are rendered; MSW only drives the screen states, and
 * who may rule and what becomes of it is proved by the platform's own tests.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ArbitrationData } from "@/api/generated/label-suite.schemas";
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
  ENTITY,
  MULTI,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  ABSENT,
  FIELDS,
  LONGER,
  REMOVED_ONE,
  RELATED,
  UNDECIDED_ENTITIES,
  dispute,
  entity,
  sideWith,
} from "@/features/annotation/annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import {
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
  currentRouter,
  currentUrl,
  openAt,
} from "./annotation-list-page.test-helper";

const LANGUAGES = ["zh-TW", "en"] as const;
type Language = (typeof LANGUAGES)[number];
const WORDS = {
  "zh-TW": {
    submit: "送出仲裁",
    submitted: "仲裁已送出",
    incomplete: "請完成所有爭議項目的裁定",
    taken: "這個單位已經有人裁定，這次沒有送出。",
    changed: "審核員剛才改了審核，這次沒有送出。請重新載入，看過新的審核再裁定。",
    overlap: "這幾項合起來不符合作答規則：選的範圍互相重疊。請改選其中一項。",
    tooMany: "這幾項合起來不符合作答規則：選的標籤超過最多可選數量（2）。請改選其中一項。",
  },
  en: {
    submit: "Submit arbitration",
    submitted: "Arbitration submitted",
    incomplete: "Please decide every dispute item first",
    taken: "Someone has already ruled on this unit, so your ruling was not submitted.",
    changed:
      "The reviewer has just changed this review, so your ruling was not submitted. Reload and read it before you decide.",
    overlap: "These choices don't work together: the selected ranges overlap. Change one of them.",
    tooMany:
      "These choices don't work together: more than 2 labels are selected. Change one of them.",
  },
} as const;
const SUBMIT = WORDS["zh-TW"].submit;

/** Three words in dispute; taking any of them is fine. */
const THREE: ArbitrationData = {
  items: ["左心耳", "心房", "淤滯"].map((text) =>
    dispute(ENTITY, sideWith({ spans: [entity(text)] }), ABSENT),
  ),
  agreedRelations: [],
};
/** One label for another where two are the most. */
const LABELS: ArbitrationData = {
  items: [
    dispute(MULTI, sideWith({ paths: [["emotion"]] }), ABSENT),
    dispute(MULTI, ABSENT, sideWith({ paths: [["emotion", "joy"]] })),
  ],
  agreedRelations: [],
};

let backend: ReviewBackend;

/** Every unit has an entity answer; the first is in dispute, the others have been settled. */
beforeEach(() => {
  backend = reviewBackend(3, 1);
  backend.outputTypes = [ENTITY];
  backend.fields = () => FIELDS;
  for (const unit of backend.units) {
    unit.outputs = [
      {
        outputType: ENTITY.key,
        value: { spans: ["左心耳", "心房", "淤滯"].map((text) => entity(text)) },
        bypassed: false,
        bypassReason: "",
      },
    ];
    if (unit.n > 1) Object.assign(unit, { state: "finalized", branch: "finalized" });
  }
  backend.dispute(1, THREE);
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

async function settled(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}
async function open(language: Language = "zh-TW", item = 1): Promise<void> {
  await changeInterfaceLanguage(language);
  openAt(reviewUrl(item));
  await screen.findByTestId("ws-arbitration-card");
  await screen.findByTestId("ws-unit-list");
  await settled();
}
const row = (index: number) =>
  within(screen.getAllByTestId("ws-arbitration-item")[index] ?? document.body);
const choose = (index: number, side: "a" | "b" | "reject") =>
  userEvent.click(row(index).getByTestId(`ws-arbitration-choose-${side}`));
/** One choice for each item, from the first. */
async function chooseAll(...sides: ("a" | "b" | "reject")[]): Promise<void> {
  for (const [index, side] of sides.entries()) await choose(index, side);
}
const submit = (name: string = SUBMIT) => userEvent.click(screen.getByRole("button", { name }));
const pressed = () =>
  screen
    .getAllByTestId("ws-arbitration-item")
    .map((each) => within(each).queryByRole("button", { pressed: true })?.dataset.testid?.at(-1));
const crumb = () =>
  within(screen.getByTestId("entry-breadcrumb")).getAllByRole("listitem")[2]?.textContent;
const units = () => within(screen.getByTestId("ws-unit-list"));
const notices = () =>
  [...document.querySelectorAll("[data-slot=toast]")].map(({ textContent }) => textContent).join();

describe("沒選完或合不起來就送不出去", () => {
  it.each(LANGUAGES)("[04-02-S252] 未全數裁定不得送出 (%s)", async (language) => {
    await open(language);
    await chooseAll("a", "b");
    await submit(WORDS[language].submit);

    expect(await screen.findByText(WORDS[language].incomplete)).toBeVisible();
    expect(row(2).getByTestId("ws-arbitration-choose-a")).toHaveFocus();
    expect(backend.count("ruling")).toBe(0);
    expect(pressed()).toEqual(["a", "b", undefined]);
  });

  describe.each(LANGUAGES)("%s", (language) => {
    it("[04-02-S472] 合起來不成立就擋下仲裁: (1) an entity that became longer", async () => {
      backend.dispute(1, LONGER);
      await open(language);
      await chooseAll("a", "b");
      await submit(WORDS[language].submit);

      expect(screen.getAllByRole("alert").map(({ textContent }) => textContent)).toEqual([
        ...[WORDS[language].overlap, WORDS[language].overlap],
      ]);
      expect(row(0).getByTestId("ws-arbitration-choose-a")).toHaveFocus();
      expect(row(0).getByRole("group")).toHaveAccessibleDescription(WORDS[language].overlap);
      expect(backend.count("ruling")).toBe(0);
      expect(pressed()).toEqual(["a", "b"]);
      // Another choice, and what was said is not true any more.
      await choose(1, "a");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("[04-02-S472] 合起來不成立就擋下仲裁: (2) a label too many", async () => {
      const most = { ...MULTI, settings: { ...MULTI.settings, max_selections: 2 } };
      backend.outputTypes = [most];
      for (const unit of backend.units)
        unit.outputs = [
          {
            outputType: MULTI.key,
            value: { paths: [["surprise"], ["emotion"]] },
            bypassed: false,
            bypassReason: "",
          },
        ];
      backend.dispute(1, LABELS);
      await open(language);
      await chooseAll("a", "b");
      await submit(WORDS[language].submit);

      expect(screen.getAllByText(WORDS[language].tooMany)).toHaveLength(2);
      expect(backend.count("ruling")).toBe(0);
      expect(pressed()).toEqual(["a", "b"]);
    });
  });

  it.each([
    ["the first is left to the project leader", ["reject", "b"]],
    ["everything of the annotator", ["a", "a"]],
    ["everything of the reviewer", ["b", "b"]],
  ] as const)("有兩者皆非時只查選了的: %s", async (_what, sides) => {
    backend.dispute(1, LONGER);
    await open();
    await chooseAll(...sides);
    await submit();
    await screen.findByText(WORDS["zh-TW"].submitted);

    expect(backend.rulings()).toHaveLength(1);
  });

  it("the platform finds what the browser had not seen: the same words, and all stays", async () => {
    backend.invalid = [
      { field: "items.0", code: "overlap" },
      { field: "items.2", code: "overlap" },
    ];
    await open();
    await chooseAll("a", "a", "a");
    await submit();

    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    expect(row(0).getByTestId("ws-arbitration-choose-a")).toHaveFocus();
    expect(pressed()).toEqual(["a", "a", "a"]);
    expect(row(0).getByTestId("ws-arbitration-choose-b")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("晚了一步", () => {
  describe.each(LANGUAGES)("[04-02-S474] 別人先裁定就換成現在的樣子 (%s)", (language) => {
    it("(1) settled: the final card", async () => {
      await open(language);
      await chooseAll("b", "b", "b");
      backend.ruleElsewhere(1, ["annotator", "annotator", "annotator"]);
      await submit(WORDS[language].submit);

      expect(await screen.findByText(WORDS[language].taken)).toBeVisible();
      const final = await screen.findByTestId("ws-review-finalized-card");
      expect(within(final).getByRole("heading", { level: 3 })).toHaveFocus();
      expect(screen.queryByTestId("ws-arbitration-card")).toBeNull();
      expect(screen.queryByRole("button", { name: WORDS[language].submit })).toBeNull();
      expect(backend.unit(1).ruled?.map(({ choice }) => choice)).toEqual([
        ...["annotator", "annotator", "annotator"],
      ]);
    });

    it("(2) one is left to the project leader: nothing to choose any more", async () => {
      await open(language);
      await chooseAll("b", "b", "b");
      backend.ruleElsewhere(1, ["annotator", "reviewer", "neither"]);
      await submit(WORDS[language].submit);

      expect(await screen.findByText(WORDS[language].taken)).toBeVisible();
      await waitFor(() => {
        expect(screen.queryByTestId("ws-arbitration-item")).toBeNull();
      });
      expect(screen.queryByRole("button", { name: WORDS[language].submit })).toBeNull();
      expect(document.body).not.toHaveTextContent("CANARY-審核理由");
    });
  });

  describe.each(LANGUAGES)("[04-02-S475] 審核剛改過就不送出裁定 (%s)", (language) => {
    it("(1) still in dispute: he stays, and what he chose is there", async () => {
      await open(language);
      await chooseAll("a", "b", "reject");
      await userEvent.type(row(0).getByRole("textbox"), "CANARY-理由");
      backend.dispute(1, { ...THREE, items: THREE.items.slice(0, 1) });
      await submit(WORDS[language].submit);

      expect(await screen.findByText(WORDS[language].changed)).toBeVisible();
      await settled();
      expect(pressed()).toEqual(["a", "b", "t"]);
      expect(row(0).getByRole("textbox")).toHaveValue("CANARY-理由");
      expect(backend.unit(1).ruled).toBeNull();
      expect(crumb()).toContain("s-1");
    });

    it("(2) settled by it: the final card", async () => {
      await open(language);
      await chooseAll("a", "b", "reject");
      const unit = backend.unit(1);
      Object.assign(unit, { state: "finalized", branch: "finalized" });
      unit.dispute = { version: 2, data: THREE };
      await submit(WORDS[language].submit);

      expect(await screen.findByText(WORDS[language].changed)).toBeVisible();
      expect(await screen.findByTestId("ws-review-finalized-card")).toBeVisible();
      expect(screen.queryByTestId("ws-arbitration-card")).toBeNull();
      expect(unit.ruled).toBeNull();
    });
  });

  it("不再有資格: what is there now, without a notice", async () => {
    await open();
    await chooseAll("a", "a", "a");
    Object.assign(backend.unit(1), { branch: "not_assigned" });
    await submit();

    expect(await screen.findByTestId("ws-cannot-review")).toBeVisible();
    expect(notices()).toBe("");
  });

  it("自己還沒送出同一筆: the list says why", async () => {
    await open();
    await chooseAll("a", "a", "a");
    backend.owed = new Set([1]);
    await submit();
    await waitFor(() => {
      expect(currentUrl()).toContain(LIST_PATH);
    });

    expect(currentUrl()).toContain("notice=own_annotation_first");
    expect(currentUrl()).not.toContain("CANARY");
  });

  it("衝突但沒有變: sent once more by itself", async () => {
    await open();
    await chooseAll("a", "a", "a");
    backend.trouble.set("ruling", "ARBITRATION_CONFLICT");
    const release = backend.hold(({ part, id }) => part === "unit" && id === unitIdOf(1));
    await submit();
    backend.trouble.clear();
    release();

    expect(await screen.findByText(WORDS["zh-TW"].submitted)).toBeVisible();
    expect(backend.rulings()).toHaveLength(2);
  });
});

/** Another tab is shown; what he had stays with this one. */
async function leaveTab(): Promise<void> {
  await act(() => currentRouter().navigate(DASHBOARD_PATH));
  await waitFor(() => {
    expect(screen.queryByTestId("ws-root")).toBeNull();
  });
}

describe("別人的裁定由背景讀到", () => {
  /** He goes to another tab and comes back, and what is open is read again. */
  async function comeBack(): Promise<void> {
    await leaveTab();
    await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
    await screen.findByTestId("ws-review-finalized-card");
    await settled();
  }
  const ruleAll = () => {
    backend.ruleElsewhere(1, ["annotator", "annotator", "annotator"]);
  };

  it("he had chosen something: the same notice as after sending", async () => {
    await open();
    await choose(0, "b");
    ruleAll();
    await comeBack();

    expect(notices()).toContain(WORDS["zh-TW"].taken);
    expect(backend.count("ruling")).toBe(0);
  });

  it("nothing was chosen: no notice", async () => {
    await open();
    ruleAll();
    await comeBack();

    expect(notices()).toBe("");
  });

  it("he had left the unit and comes back to it: the notice is there then", async () => {
    await open();
    await choose(0, "b");
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await screen.findByTestId("ws-review-finalized-card");
    ruleAll();
    await userEvent.click(screen.getByRole("button", { name: "上一筆" }));
    await waitFor(() => {
      expect(crumb()).toContain("s-1");
    });

    expect(await screen.findByText(WORDS["zh-TW"].taken)).toBeVisible();
  });

  it("it may be his own, whose answer was lost: nobody says that it was not sent", async () => {
    backend.losesRulings = true;
    await open();
    await chooseAll("a", "b", "b");
    await submit();
    await screen.findByText(/^沒有收到回應/);
    await comeBack();

    expect(notices()).not.toContain(WORDS["zh-TW"].taken);
  });
});

describe("送出仲裁之後", () => {
  it("[04-02-S482] 裁定過就前進到別的單位: (1) to the pending one that is his", async () => {
    Object.assign(backend.unit(3), { state: "pending", branch: "reviewable" });
    await open();
    await chooseAll("a", "b", "reject");
    await submit();
    await waitFor(() => {
      expect(crumb()).toContain("s-3");
    });

    expect(await screen.findByTestId("ws-review-card")).toBeVisible();
    await settled();
    expect(crumb()).toContain("s-3");
    expect(document.activeElement).toBeInstanceOf(HTMLHeadingElement);
    expect(notices()).toContain(WORDS["zh-TW"].submitted);
  });

  it("[04-02-S482] 裁定過就前進到別的單位: (2) none is left, and the list says so", async () => {
    await open();
    await chooseAll("a", "b", "reject");
    await submit();
    await waitFor(() => {
      expect(currentUrl()).toContain(LIST_PATH);
    });

    expect((await screen.findAllByText("這個任務沒有待你處理的審核"))[0]).toBeVisible();
  });

  it.each(LANGUAGES)("裁定讓單位定稿就停下 (%s)", async (language) => {
    Object.assign(backend.unit(3), { state: "pending", branch: "reviewable" });
    await open(language);
    const url = currentUrl();
    await chooseAll("a", "b", "b");
    await submit(WORDS[language].submit);

    expect(await screen.findByText(WORDS[language].submitted)).toBeVisible();
    const final = await screen.findByTestId("ws-review-finalized-card");
    expect(within(final).getByRole("heading", { level: 3 })).toHaveFocus();
    expect(currentUrl()).toBe(url);
    expect(currentUrl()).not.toMatch(/CANARY|spans|%5B/);
    // The left column follows, and the units he has reviewed are as many as before.
    expect(units().queryByText(language === "en" ? "Disputed" : "爭議中")).toBeNull();
    expect(screen.getByTestId("ws-content-scroll")).toHaveTextContent(/0 \/ 3/);
  });

  it("裁定沒有收到回應: what he chose is there, and the same again is one ruling", async () => {
    backend.losesRulings = true;
    await open();
    await chooseAll("a", "b", "b");
    await userEvent.type(row(1).getByRole("textbox"), "CANARY-理由");
    await submit();
    expect(
      await screen.findByText("沒有收到回應，不確定有沒有存入。你填的內容還在，請再按一次。"),
    ).toBeVisible();
    expect(pressed()).toEqual(["a", "b", "b"]);
    backend.losesRulings = false;
    await submit();
    await screen.findByText(WORDS["zh-TW"].submitted);

    const [first, second] = backend.rulings();
    expect(second?.items).toEqual(first?.items);
    expect(second?.startedAt).toBe(first?.startedAt);
    expect(await screen.findByTestId("ws-review-finalized-card")).toBeVisible();
  });

  it("連按只送一次, and until the answer is there nothing can be changed", async () => {
    await open();
    await chooseAll("a", "b", "b");
    const release = backend.hold(({ part }) => part === "ruling");
    const button = screen.getByRole("button", { name: SUBMIT });
    act(() => {
      button.click();
      button.click();
    });
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => {
      expect(backend.count("ruling")).toBe(1);
    });
    expect(button).toHaveAttribute("aria-busy", "true");
    await choose(0, "b");
    await userEvent.type(row(0).getByRole("textbox"), "x");
    expect(pressed()).toEqual(["a", "b", "b"]);
    expect(row(0).getByRole("textbox")).toHaveValue("");
    release();
    await screen.findByText(WORDS["zh-TW"].submitted);

    expect(backend.count("ruling")).toBe(1);
  });

  it("結果回來時已經換到別的單位: he stays where he is, and only the other one changes", async () => {
    backend.dispute(2, THREE);
    await open();
    await chooseAll("a", "b", "reject");
    const release = backend.hold(({ part }) => part === "ruling");
    await submit();
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await waitFor(() => {
      expect(crumb()).toContain("s-2");
    });
    await screen.findByTestId("ws-arbitration-card");
    await settled();
    await choose(0, "b");
    release();

    expect(await screen.findByText("審核單位 s-1 · 標記員1：仲裁已送出")).toBeVisible();
    await settled();
    expect(crumb()).toContain("s-2");
    expect(pressed()).toEqual(["b", undefined, undefined]);
    await userEvent.click(screen.getByRole("button", { name: "上一筆" }));
    await waitFor(() => {
      expect(crumb()).toContain("s-1");
    });
    await settled();
    expect(screen.queryByTestId("ws-arbitration-item")).toBeNull();
  });

  it("the page is gone when the answer comes: the one that is there then shows what stands", async () => {
    await open();
    await chooseAll("a", "b", "b");
    const release = backend.hold(({ part }) => part === "ruling");
    await submit();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    release();
    await screen.findByText("審核單位 s-1 · 標記員1：仲裁已送出");
    expect(currentUrl()).toContain(DASHBOARD_PATH);
    await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));

    expect(await screen.findByTestId("ws-review-finalized-card")).toBeVisible();
  });

  it("an older reading that comes last changes nothing", async () => {
    await open();
    await chooseAll("a", "b", "b");
    await leaveTab();
    // Its next reading is answered as it is now, and comes after the ruling.
    const before = backend.count("unit");
    const release = backend.hold(
      ({ part }) => part === "unit" && backend.count("unit") === before + 1,
    );
    await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
    await screen.findByTestId("ws-arbitration-card");
    await waitFor(() => {
      expect(backend.count("unit")).toBe(before + 1);
    });
    await submit();
    await screen.findByText(WORDS["zh-TW"].submitted);
    await screen.findByTestId("ws-review-finalized-card");
    release();
    await settled();

    expect(await screen.findByTestId("ws-review-finalized-card")).toBeVisible();
    expect(screen.queryByTestId("ws-arbitration-card")).toBeNull();
  });
});

describe("仲裁版面的送出鍵", () => {
  it("Ctrl/Cmd + Enter is the button, also from the field of a reason", async () => {
    await open();
    await chooseAll("a", "b", "b");
    await userEvent.click(row(1).getByRole("textbox"));
    await userEvent.keyboard("CANARY-理由{Control>}{Enter}{/Control}");
    await screen.findByText(WORDS["zh-TW"].submitted);

    expect(backend.rulings()[0]?.items[1]).toMatchObject({
      ...{ choice: "reviewer", reason: "CANARY-理由" },
    });
  });

  it("on a unit that was ruled on it does nothing, and neither do A and B on one that was not", async () => {
    await open();
    await choose(0, "a");
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("ab");
    expect(pressed()).toEqual(["a", undefined, undefined]);
    backend.ruleElsewhere(1, ["annotator", "neither", "neither"]);
    Object.assign(backend.unit(1), { branch: "ruled" });
    pruneUnsavedReviews([]);
    await settled();
    const before = backend.count("ruling");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await settled();

    expect(backend.count("ruling")).toBe(before);
  });

  it("總覽只列得到用得到的: one key has one action, and A and B are not listed where they do nothing", async () => {
    const rows = async () => {
      await userEvent.keyboard("?");
      const dialog = await screen.findByRole("dialog");
      const words = within(dialog)
        .getAllByRole("term")
        .map(({ textContent }) => textContent);
      await userEvent.keyboard("{Escape}");
      return words;
    };
    await open();
    const ruling = await rows();
    expect(ruling).toContain(SUBMIT);
    for (const other of ["送出審核", "通過", "無法裁決"]) expect(ruling).not.toContain(other);
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await screen.findByTestId("ws-review-finalized-card");
    await settled();

    const other = await rows();
    expect(other).not.toContain(SUBMIT);
    expect(other).toContain("送出審核");
  });
});

describe("關係跟著實體", () => {
  it("what was said before sending does not keep it from being sent", async () => {
    backend.outputTypes = [...RELATED.outputTypes];
    for (const unit of backend.units) unit.outputs = [...RELATED.answers];
    for (const data of [REMOVED_ONE, UNDECIDED_ENTITIES]) {
      backend.unit(1).ruled = null;
      backend.dispute(1, data);
    }
    await open();
    await choose(0, "b");
    expect(screen.getByTestId("ws-relations-leaving")).toHaveTextContent("一併記為無法判定");
    await submit();

    expect(await screen.findByText(WORDS["zh-TW"].submitted)).toBeVisible();
  });
});

describe("a unit of another kind", () => {
  it("has no 「送出仲裁」: one that is his to review has 「送出審核」 alone", async () => {
    backend.outputTypes = [SINGLE];
    for (const unit of backend.units)
      unit.outputs = [
        {
          outputType: SINGLE.key,
          value: { paths: [["negative"]] },
          bypassed: false,
          bypassReason: "",
        },
      ];
    Object.assign(backend.unit(2), { state: "pending", branch: "reviewable" });
    openAt(reviewUrl(2));
    await screen.findByTestId("ws-review-card");
    await settled();

    expect(screen.getByRole("button", { name: "送出審核" })).toBeVisible();
    expect(screen.queryByRole("button", { name: SUBMIT })).toBeNull();
  });
});

describe("the rest of what may come back", () => {
  it("太大: it is said, and what he chose is there", async () => {
    await open();
    await chooseAll("a", "b", "b");
    backend.trouble.set("ruling", "tooLarge");
    await submit();
    await waitFor(() => {
      expect(notices()).not.toBe("");
    });

    expect(notices()).not.toContain(WORDS["zh-TW"].submitted);
    expect(pressed()).toEqual(["a", "b", "b"]);
  });

  it("the reviewer's cell is closed: nothing of the task stays", async () => {
    await open();
    await chooseAll("a", "b", "b");
    backend.access = "denied";
    await submit();
    await waitFor(() => {
      expect(screen.queryByTestId("ws-arbitration-card")).toBeNull();
    });

    expect(document.body).not.toHaveTextContent("CANARY-審核理由");
  });

  it("the unit is not in the run any more: it is not shown any longer", async () => {
    await open();
    await chooseAll("a", "b", "b");
    backend.units = backend.units.filter(({ n }) => n !== 1);
    await submit();
    await waitFor(() => {
      expect(screen.queryByTestId("ws-arbitration-card")).toBeNull();
    });

    expect(notices()).toBe("");
  });

  describe("he has gone on to another unit before it came", () => {
    /** Sends, goes on to the second unit, which he has begun, and lets the answer come. */
    async function sendAndLeave(prepare: () => void): Promise<void> {
      backend.dispute(2, THREE);
      await open();
      await chooseAll("a", "b", "b");
      prepare();
      const release = backend.hold(({ part }) => part === "ruling");
      await submit();
      await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
      await waitFor(() => {
        expect(crumb()).toContain("s-2");
      });
      await screen.findByTestId("ws-arbitration-card");
      await settled();
      await choose(0, "b");
      release();
      await settled();
    }

    it.each([
      ["ruling_required", WORDS["zh-TW"].incomplete],
      ["overlap", WORDS["zh-TW"].overlap],
    ])("the platform found something wrong (%s): with the unit's name", async (code, words) => {
      await sendAndLeave(() => {
        backend.invalid = [{ field: "items.0", code }];
      });

      expect(await screen.findByText(`審核單位 s-1 · 標記員1：${words}`)).toBeVisible();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(pressed()).toEqual(["b", undefined, undefined]);
    });

    it("it was not his to rule on: nothing is told, and he stays", async () => {
      await sendAndLeave(() => {
        backend.unit(1).branch = "not_assigned";
      });

      expect(crumb()).toContain("s-2");
      expect(notices()).toBe("");
      expect(pressed()).toEqual(["b", undefined, undefined]);
    });
  });
});
