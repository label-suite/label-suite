/**
 * The card of a settled unit (spec 04-02 §定稿結果卡, §定稿卡上的剩餘可處理量與歸零
 * 去向; annotation-review-submission ui-design §定稿卡): what stands in it and in
 * which order, its one way out, and who did what to an item that was in dispute.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ReviewConflictData,
  ReviewFinalCardData,
  ReviewWorkspaceUnitContentData,
} from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SINGLE,
} from "../answering/answering-fixtures.test-helper";
import {
  FIELDS,
  RELATED,
  entity,
  relationTo,
} from "./arbitration/arbitration-fixtures.test-helper";
import { REVIEW_KEY, openUnit } from "./review-harness.test-helper";
import { ReviewUnit } from "./review-unit";
import { reviewed } from "./review-unit-data.test-helper";
import { pruneUnsavedReviews } from "./unsaved-reviews";

const TYPES = [SINGLE, MULTI, FREE_TEXT];
const ANSWERS = [
  reviewed(SINGLE, { paths: [["negative"]] }),
  reviewed(MULTI, { paths: [["emotion", "joy"]] }),
  reviewed(FREE_TEXT, { text: "CANARY-原來的回答" }),
];
const URL =
  "/annotation/annotation-workspace?task_id=T1&sample_id=i-1&role=reviewer&run_type=dry_run&annotator_id=a-1&status=pending&page=2";

const step = (more: Partial<ReviewConflictData["steps"][number]>) => ({
  role: "reviewer" as const,
  name: "李小華",
  deletedCode: null,
  at: "2026-12-23T05:00:00.000Z",
  decision: "modify" as const,
  isRuling: false,
  ...more,
});
const FIRST = step({
  role: "annotator",
  name: "王小明",
  at: "2026-12-23T03:12:00.000Z",
  decision: null,
});
const CONFLICT: ReviewConflictData = {
  outputType: SINGLE.key,
  item: { paths: [["positive"]] },
  steps: [FIRST, step({}), step({ decision: "accept", at: "2026-12-23T05:20:00.000Z" })],
};

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

let at = "";
function Where() {
  at = useLocation().pathname;
  return null;
}
function show(
  card: { conflicts?: ReviewFinalCardData["conflicts"]; count?: number; hasBlocked?: boolean } = {},
  more: Partial<ReviewWorkspaceUnitContentData> = {},
) {
  const { conflicts = [], count = 3, hasBlocked = false } = card;
  openUnit(TYPES, ANSWERS, {
    branch: "finalized",
    state: "finalized",
    draft: null,
    route: conflicts.length > 0 ? "revised" : "direct",
    finalCard: {
      conflicts,
      remaining: { count, hasBlocked },
      results: ANSWERS.map(({ outputType, value }) => ({
        ...{ outputType, value, bypassed: false, bypassReason: "", excluded: [] },
      })),
      basis: [],
      leftOut: [],
      undecidableWith: [],
    },
    ...more,
  });
  return render(
    <MemoryRouter initialEntries={[URL]}>
      <Where />
      <ReviewUnit
        unit={{ kind: "ready", key: REVIEW_KEY }}
        outputTypes={TYPES}
        itemNames={[]}
        runType="dry_run"
        roundNo={2}
        sheetSide="right"
        notify={vi.fn()}
        onReasonDone={() => undefined}
      />
    </MemoryRouter>,
  );
}

const card = () => screen.getByRole("region", { name: /審核已定稿|Review finalized/ });
const remaining = () => within(card()).getByTestId("ws-finalized-remaining");
const chains = () => within(card()).queryAllByTestId("ws-finalized-trace-row");
/** Whether one stands before another on the page. */
const isBefore = (one: HTMLElement, other: HTMLElement) =>
  (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("定稿卡", () => {
  it("[04-02-S206] 已定稿改渲染唯讀卡: text alone, under the question", () => {
    show();

    expect(screen.queryByTestId("ws-review-card")).toBeNull();
    expect(screen.queryByTestId("ws-readonly-answers")).toBeNull();
    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(within(card()).queryAllByRole("textbox")).toEqual([]);
    expect(within(card()).getByRole("heading", { level: 3, name: "審核已定稿" })).toBeVisible();
    expect(card()).toHaveTextContent("此審核單位已定稿，結果為唯讀。");
    expect(isBefore(screen.getByTestId("ws-question-card"), card())).toBe(true);
  });

  it("[04-02-S184] 定稿卡有剩餘量: after the sentence, before the first value", () => {
    show();

    const values = within(card()).getAllByTestId("ws-result-value");
    expect(isBefore(within(card()).getByTestId("ws-review-finalized-note"), remaining())).toBe(
      true,
    );
    expect(isBefore(remaining(), values[0] ?? document.body)).toBe(true);
  });

  it("[04-02-S339] 直通定稿的卡只有最終結果, every output type under its name", () => {
    show();

    const final = within(card()).getByTestId("ws-finalized-result");
    expect(within(final).getByTestId("ws-result-label")).toHaveTextContent("最終結果：");
    expect(
      within(final)
        .getAllByTestId("ws-result-value")
        .map(({ textContent }) => textContent),
    ).toEqual([
      "單一標籤：negative",
      expect.stringContaining("："),
      expect.stringContaining("CANARY-原來的回答"),
    ]);
    expect(card()).not.toHaveTextContent(/標記員原答案|定稿依據|衝突歷程/);
    expect(chains()).toEqual([]);
  });
});

describe("別的路定稿的", () => {
  it.each([["CANARY-別的路"], [null]])(
    "by a road this version does not know (%s): no result is told, for it may not be the annotator's",
    (route) => {
      show({ conflicts: [CONFLICT] }, { route: route as ReviewWorkspaceUnitContentData["route"] });

      expect(within(card()).queryByTestId("ws-finalized-result")).toBeNull();
      expect(card()).not.toHaveTextContent("最終結果");
      expect(within(card()).getByTestId("ws-finalized-original")).toBeVisible();
      expect(remaining()).toBeVisible();
      expect(chains()).toHaveLength(1);
    },
  );
});

describe("剩餘量", () => {
  it("[04-02-S186] 剩餘量大於 0 沒有連結", () => {
    show({ count: 3 });

    expect(remaining().textContent).toBe("本任務你還有 3 個可處理的審核單位。");
    expect(within(card()).queryAllByRole("link")).toEqual([]);
  });

  it("a large number is written with its separators, and in English", async () => {
    await changeInterfaceLanguage("en");
    show({ count: 1234 });

    expect(remaining().textContent).toBe(
      "You have 1,234 actionable review units left on this task.",
    );
  });

  it.each([
    [
      "zh-TW",
      "回到審核清單",
      "這個任務沒有待你處理的審核",
      "你在這個任務的審核工作都完成了。有新的標記送出或你取得仲裁資格時，這裡會再出現。",
    ],
    ["en", "Back to review list", null, null],
  ] as const)(
    "[04-02-S187] 剩餘量為 0 有回清單連結: (1) nothing is left (%s)",
    async (language, link, title, message) => {
      await changeInterfaceLanguage(language);
      show({ count: 0 });

      const way = within(remaining()).getByRole("link", { name: link });
      expect(way.getAttribute("href")).toBe(
        "/annotation/annotation-list?task_id=T1&role=reviewer&run_type=dry_run&annotator_id=a-1&status=pending&page=2&notice=no_actionable_review",
      );
      const told = within(remaining()).getByTestId("ws-finalized-remaining-title");
      expect(told).toBeVisible();
      if (title !== null) expect(told).toHaveTextContent(title);
      if (message !== null)
        expect(within(remaining()).getByTestId("ws-finalized-remaining-message")).toHaveTextContent(
          message,
        );
    },
  );

  it.each([
    ["zh-TW", "回到審核清單", "先送出自己的標記，才能審核這一筆"],
    ["en", "Back to review list", "Submit your own annotation before reviewing this item"],
  ] as const)(
    "[04-02-S187] 剩餘量為 0 有回清單連結: (2) only his own item is left (%s)",
    async (language, link, message) => {
      await changeInterfaceLanguage(language);
      show({ count: 0, hasBlocked: true });

      expect(within(remaining()).getByRole("link", { name: link })).toHaveAttribute(
        "href",
        expect.stringContaining("notice=own_annotation_first"),
      );
      expect(within(remaining()).queryByTestId("ws-finalized-remaining-title")).toBeNull();
      expect(within(remaining()).getByTestId("ws-finalized-remaining-message")).toHaveTextContent(
        message,
      );
    },
  );

  it("[04-02-S188] 剩餘量為 0 不自動跳走", async () => {
    show({ count: 0 });
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(at).toBe("/annotation/annotation-workspace");
    expect(card()).toBeVisible();
  });

  it("[04-02-S189] 定稿卡只有一個出口", () => {
    show({ count: 0, conflicts: [CONFLICT] });

    expect(within(card()).getAllByRole("link")).toHaveLength(1);
    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(card()).not.toHaveTextContent(/下一個|儀表板/);
  });
});

describe.each(["zh-TW", "en"] as const)("由專案負責人裁定 (%s)", (language) => {
  const isZh = language === "zh-TW";
  beforeEach(() => changeInterfaceLanguage(language));
  const value = { spans: [entity("心房")] };
  const final = (basis: ReviewFinalCardData["basis"], steps: ReviewConflictData["steps"][]) => {
    openUnit([ENTITY], [reviewed(ENTITY, value)], {
      ...{ branch: "finalized", state: "finalized", draft: null, fields: FIELDS },
      ...{ route: "arbitration", ruledAs: "project_leader" },
      finalCard: {
        conflicts: steps.map((each) => ({ outputType: ENTITY.key, item: value, steps: each })),
        remaining: { count: 1, hasBlocked: false },
        results: [
          { outputType: ENTITY.key, value, bypassed: false, bypassReason: "", excluded: [] },
        ],
        ...{ basis, leftOut: [], undecidableWith: [] },
      },
    });
    render(
      <MemoryRouter initialEntries={[URL]}>
        <ReviewUnit
          unit={{ kind: "ready", key: REVIEW_KEY }}
          outputTypes={[ENTITY]}
          itemNames={[]}
          runType="official_run"
          roundNo={null}
          sheetSide="right"
          notify={vi.fn()}
          onReasonDone={() => undefined}
        />
      </MemoryRouter>,
    );
  };
  const basisLine = () =>
    within(within(card()).getByTestId("ws-finalized-basis")).getByTestId("ws-result-value")
      .textContent;
  const ruled = (decision: "annotator" | "reviewer" | "neither") =>
    step({
      ...{ role: "project_leader", name: "林主任", isRuling: true, decision },
      at: "2026-12-31T05:00:00.000Z",
    });
  const WHY = {
    no_arbiter: isZh ? "（無指定仲裁者）" : " (no arbiter designated)",
    arbiters_involved: isZh
      ? "（仲裁者都標記過或審過這個單位）"
      : " (every arbiter annotated or reviewed this unit)",
  };
  const SIDE = {
    annotator: isZh
      ? "負責人裁定採用標記員答案"
      : "Leader adjudication adopted the annotator answer",
    reviewer: isZh ? "負責人裁定採用審核員答案" : "Leader adjudication adopted the reviewer answer",
  };

  it("[03-03-S297] 負責人裁定可辨識", () => {
    final(["leader_annotator_no_arbiter"], [[FIRST, step({}), ruled("annotator")]]);

    expect(basisLine()).toBe(`${SIDE.annotator}${WHY.no_arbiter}`);
    expect(card()).not.toHaveTextContent(isZh ? "仲裁採用" : "Arbitration adopted");
  });

  it.each<[string, ("annotator" | "reviewer")[], keyof typeof WHY]>([
    ["(1) 採標記員", ["annotator"], "no_arbiter"],
    ["(2) 採審核員", ["reviewer"], "arbiters_involved"],
    ["(3) 兩邊各有", ["annotator", "reviewer"], "no_arbiter"],
  ])("[04-02-S368] 由負責人裁定定稿的依據: %s", (_name, sides, why) => {
    final(
      sides.map((side) => `leader_${side}_${why}` as const),
      sides.map((side) => [FIRST, step({}), ruled(side)]),
    );

    const line = basisLine();
    for (const side of sides) expect(line).toContain(`${SIDE[side]}${WHY[why]}`);
    expect(line).not.toMatch(isZh ? /仲裁採用|例外池/ : /Arbitration|Exception/);
  });

  it("責任鏈接上負責人裁定", async () => {
    final(
      ["leader_annotator_no_arbiter", "leader_reviewer_no_arbiter"],
      [
        [FIRST, step({}), ruled("annotator")],
        [FIRST, step({}), ruled("reviewer")],
      ],
    );

    const [first, second] = chains();
    expect(first).toHaveTextContent(isZh ? /負責人裁定 A$/ : /Leader adjudication A$/);
    expect(second).toHaveTextContent(isZh ? /負責人裁定 B$/ : /Leader adjudication B$/);
    // The reviewer had taken it away, and that is said with his step.
    expect(second).toHaveTextContent(isZh ? "：不標這一項" : ": Don't mark this item");
    await userEvent.hover(first ?? document.body);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      isZh ? /專案負責人 · 林主任/ : /Project leader · 林主任/,
    );
  });

  it("裁定與例外收尾都是專案負責人時分得開", () => {
    const settled = step({
      ...{ role: "project_leader", name: "林主任", decision: "reviewer" },
      at: "2026-12-31T06:00:00.000Z",
    });
    final(["exception_reviewer"], [[FIRST, step({}), ruled("neither"), settled]]);

    const [chain] = chains();
    expect(chain).toHaveTextContent(isZh ? "負責人裁定 兩者皆非" : "Leader adjudication Neither");
    expect(chain).not.toHaveTextContent("reject both");
    expect(chain).toHaveTextContent(
      isZh ? /例外收尾（採用審核員答案）$/ : /Exception settled \(Adopt reviewer answer\)$/,
    );
  });
});

describe("衝突歷程", () => {
  it("[04-02-S233] 定稿卡的微型歷程: one line for the item that was in dispute, and none for the others", () => {
    show({ conflicts: [CONFLICT] });

    expect(chains()).toHaveLength(1);
    expect(chains()[0]).toHaveTextContent(
      "單一標籤 · positive：標記 A ➔ 之後審核 B（修正） ➔ 之後審核 B（通過）",
      { normalizeWhitespace: true },
    );
    const labels = within(card()).getAllByTestId("ws-result-label");
    expect(labels.map(({ textContent }) => textContent)).toEqual([
      "標記員原答案：",
      "最終結果：",
      "衝突歷程：",
    ]);
    expect(card()).not.toHaveTextContent("定稿依據");
  });

  it.each(["hover", "focus", "press"])("[04-02-S234] 責任鏈展開: %s", async (way) => {
    show({ conflicts: [CONFLICT] });
    const [chain] = chains();
    if (chain === undefined) throw new Error("no chain");
    if (way === "hover") await userEvent.hover(chain);
    else if (way === "press") await userEvent.click(chain);
    else await userEvent.tab();
    if (way === "focus") {
      while (document.activeElement !== chain) await userEvent.tab();
    }

    const told = await screen.findByRole("tooltip");
    expect(told).toHaveTextContent(/標記員 · 王小明 · 2026-12-23 \d\d:12/);
    expect(told).toHaveTextContent(/審核員 · 李小華 · 2026-12-23 \d\d:00/);
    expect(told).toHaveTextContent(/審核員 · 李小華 · 2026-12-23 \d\d:20/);
    expect(chain).toHaveAccessibleDescription(told.textContent);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("tooltip")).toBeNull();
    });
  });

  it("a deleted account has its code, and nobody has an account name", async () => {
    show({
      conflicts: [
        {
          ...CONFLICT,
          steps: [step({ role: "annotator", name: null, deletedCode: "7F3K", decision: null })],
        },
      ],
    });
    await userEvent.hover(chains()[0] ?? document.body);

    expect(await screen.findByRole("tooltip")).toHaveTextContent("7F3K");
  });

  it("a text is the whole of its output type: its name, and nothing after it", () => {
    const item = { text: "CANARY-原來的回答" };
    show({ conflicts: [{ ...CONFLICT, outputType: FREE_TEXT.key, item }] });

    expect(chains()[0]?.textContent.startsWith(`${FREE_TEXT.name}：標記 A`)).toBe(true);
  });

  it("沒有說是哪一項時只寫輸出類型的名稱", () => {
    show({ conflicts: [{ ...CONFLICT, item: null }] });

    expect(chains()[0]?.textContent).toMatch(/^單一標籤：標記 A/);
  });

  it("in English", async () => {
    await changeInterfaceLanguage("en");
    show({ conflicts: [CONFLICT] });

    expect(card()).toHaveTextContent("This review unit is finalized; results are read-only.");
    expect(chains()[0]).toHaveTextContent("Annotated A");
    expect(chains()[0]).toHaveTextContent("Reviewed B (Modify)");
    expect(
      within(card())
        .getAllByTestId("ws-result-label")
        .map(({ textContent }) => textContent.trim()),
    ).toEqual(["Annotator original:", "Final result:", "Conflict history:"]);
  });
});

describe("經仲裁定稿", () => {
  const ARBITER = step({
    role: "arbiter",
    name: "陳美玲",
    at: "2026-12-23T06:00:00.000Z",
    decision: "reviewer",
    isRuling: true,
  });
  const REMOVED = entity("左心房");
  const KEPT = entity("左心耳");
  const LEFT = { outputType: RELATION.key, relation: { triples: [relationTo("左心房")] } };
  const removedBy = (...steps: ReviewConflictData["steps"]): ReviewConflictData => ({
    outputType: ENTITY.key,
    item: { spans: [REMOVED] },
    steps: [FIRST, step({}), ...steps],
  });
  /** The entity was taken away, and the relation with it. */
  const CARD: ReviewFinalCardData = {
    conflicts: [removedBy(ARBITER)],
    remaining: { count: 1, hasBlocked: false },
    results: [
      {
        ...{ outputType: ENTITY.key, bypassed: false, bypassReason: "", excluded: [] },
        value: { spans: [KEPT, entity("淤滯")] },
      },
      {
        ...{ outputType: RELATION.key, bypassed: false, bypassReason: "", excluded: [] },
        value: { triples: [relationTo("淤滯", "產生")] },
      },
    ],
    basis: ["arbitration_reviewer"],
    leftOut: [LEFT],
    undecidableWith: [],
  };

  function showRuled(more: Partial<ReviewFinalCardData> = {}) {
    const outputTypes = [...RELATED.outputTypes];
    openUnit(outputTypes, [...RELATED.answers], {
      fields: FIELDS,
      ...{ branch: "finalized", state: "finalized", draft: null, route: "arbitration" },
      finalCard: { ...CARD, ...more },
    });
    return render(
      <MemoryRouter initialEntries={[URL]}>
        <ReviewUnit
          unit={{ kind: "ready", key: REVIEW_KEY }}
          outputTypes={outputTypes}
          itemNames={[]}
          runType="official_run"
          roundNo={null}
          sheetSide="right"
          notify={vi.fn()}
          onReasonDone={() => undefined}
        />
      </MemoryRouter>,
    );
  }
  const part = (testId: string) => within(within(card()).getByTestId(testId));
  const lines = (testId: string) =>
    part(testId)
      .getAllByTestId("ws-result-value")
      .map(({ textContent }) => textContent);
  const labels = () =>
    within(card())
      .getAllByTestId("ws-result-label")
      .map(({ textContent }) => textContent.trim());
  const left = () =>
    within(card())
      .queryAllByTestId("ws-finalized-left-relation")
      .map(({ textContent }) => textContent);

  it.each([
    [
      "zh-TW",
      ["標記員原答案：", "最終結果：", "定稿依據：", "衝突歷程："],
      "仲裁採用審核員答案",
      "流程與目前狀態",
      "此單位經由「修正或無法裁決」進入爭議，仲裁後定稿。",
    ],
    [
      "en",
      ["Annotator original:", "Final result:", "Finalization basis:", "Conflict history:"],
      "Arbitration adopted the reviewer answer",
      "Flow & current status",
      "This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after arbitration.",
    ],
  ] as const)(
    "[04-02-S338] 經仲裁的定稿卡有三段 (%s)",
    async (language, titles, basis, way, road) => {
      await changeInterfaceLanguage(language);
      showRuled();

      expect(labels()).toEqual(titles);
      expect(lines("ws-finalized-basis")).toEqual([basis]);
      expect(lines("ws-finalized-original")[0]).toContain("左心房");
      expect(lines("ws-finalized-result")[0]).not.toContain("左心房");
      await userEvent.click(screen.getByRole("button", { name: way }));
      expect(await screen.findByRole("dialog")).toHaveTextContent(road);
    },
  );

  it.each([
    [
      "zh-TW",
      "負責人裁定採用標記員答案（無指定仲裁者）；負責人裁定採用審核員答案（仲裁者都標記過或審過這個單位）",
    ],
    [
      "en",
      "Leader adjudication adopted the annotator answer (no arbiter designated); " +
        "Leader adjudication adopted the reviewer answer " +
        "(every arbiter annotated or reviewed this unit)",
    ],
  ] as const)("a project leader ruled: never told as arbitration (%s)", async (language, basis) => {
    await changeInterfaceLanguage(language);
    showRuled({ basis: ["leader_annotator_no_arbiter", "leader_reviewer_arbiters_involved"] });

    expect(lines("ws-finalized-basis")).toEqual([basis]);
  });

  it("both were taken: each basis once", () => {
    showRuled({ basis: ["arbitration_annotator", "arbitration_reviewer"] });

    expect(lines("ws-finalized-basis")).toEqual(["仲裁採用標記員答案；仲裁採用審核員答案"]);
  });

  describe("不列入的關係各一列", () => {
    it.each([
      ["zh-TW", "左心耳→位於→左心房：用到的實體不在最終答案裡，一起不列入"],
      ["en", "左心耳→位於→左心房: left out because an entity it uses is not in the final answer"],
    ] as const)("(1) one that left (%s)", async (language, words) => {
      await changeInterfaceLanguage(language);
      showRuled();

      expect(left()).toEqual([words]);
      expect(chains()).toHaveLength(1);
      // It is the last of the history, and there is nothing to open.
      const [chain] = chains();
      const [row] = within(card()).getAllByTestId("ws-finalized-left-relation");
      expect(isBefore(chain ?? document.body, row ?? document.body)).toBe(true);
      expect(row).not.toHaveAttribute("tabindex");
    });

    it.each([
      ["zh-TW", "關係識別一併記為無法判定，共用實體辨識的理由。"],
      ["en", "關係識別 is marked undecidable too and shares the reason given for 實體辨識."],
    ] as const)("(2) all of them became 無法判定: one line (%s)", async (language, words) => {
      await changeInterfaceLanguage(language);
      showRuled({
        conflicts: [{ ...removedBy(ARBITER), item: null }],
        results: CARD.results.map((each) => ({ ...each, value: null, bypassed: true })),
        leftOut: [],
        undecidableWith: [{ outputType: RELATION.key, source: ENTITY.key }],
      });

      expect(left()).toEqual([words]);
    });

    it.each([
      ["zh-TW", "關係識別：（無）"],
      ["en", "關係識別: (none)"],
    ] as const)("關係全部不見也定稿: the result is empty (%s)", async (language, words) => {
      await changeInterfaceLanguage(language);
      showRuled({
        results: CARD.results.map((each) =>
          each.outputType === RELATION.key ? { ...each, value: { triples: [] } } : each,
        ),
      });

      expect(lines("ws-finalized-result")[1]).toBe(words);
    });
  });

  describe("沒有標的那一側在定稿卡寫同一個字", () => {
    const words = (conflicts: ReviewConflictData[]) => {
      const { unmount } = showRuled({ conflicts });
      const told = chains().map(({ textContent }) =>
        textContent.replaceAll("之後", "").replaceAll(/\s+/g, " ").trim(),
      );
      unmount();
      pruneUnsavedReviews([]);
      return told;
    };

    it("the reviewer took it away: his side, and the annotator has it", () => {
      expect(words([removedBy(ARBITER)])).toEqual([
        "實體辨識 · ORG「左心房」(5, 8)：標記 A ➔ 審核 B（修正）：不標這一項 ➔ 仲裁 B",
      ]);
    });

    it("the reviewer added it: the annotator's side", () => {
      const added = { ...removedBy(ARBITER), item: { spans: [entity("心房")] } };

      expect(words([added])[0]).toContain("標記 A：不標這一項 ➔ 審核 B（修正） ➔ 仲裁 B");
    });

    it("責任鏈接上仲裁: whose side was taken, and neither", () => {
      expect(
        words([
          removedBy({ ...ARBITER, decision: "annotator" }),
          removedBy({ ...ARBITER, decision: "neither" }),
        ]).map((each) => each.split("➔").at(-1)?.trim()),
      ).toEqual(["仲裁 A", "仲裁 兩者皆非"]);
    });

    it("which review took it away is only said when that is certain", () => {
      const again = step({ at: "2026-12-23T05:20:00.000Z" });
      const approved = step({ decision: "accept", at: "2026-12-23T05:40:00.000Z" });
      // Changed, and then ruled on: the last review is the one that was ruled on.
      expect(words([removedBy(again, ARBITER)])[0]).toContain(
        "審核 B（修正） ➔ 審核 B（修正）：不標這一項 ➔ 仲裁 B",
      );
      // Of two without a ruling the last one agrees, so it was the first.
      expect(words([removedBy(approved)])[0]).toContain(
        "審核 B（修正）：不標這一項 ➔ 審核 B（通過）",
      );
      // Of three nobody knows.
      expect(words([removedBy(again, approved)])[0]).not.toContain("不標這一項");
    });

    it("an item that is the whole output type, or is not told, has no such words", () => {
      expect(words([{ ...removedBy(ARBITER), item: null }])).toEqual([
        "實體辨識：標記 A ➔ 審核 B（修正） ➔ 仲裁 B",
      ]);
    });
  });

  it("the arbiter is named in his part, and no reason stands anywhere", async () => {
    showRuled();
    await userEvent.hover(chains()[0] ?? document.body);
    const told = await screen.findByRole("tooltip");

    expect(told).toHaveTextContent(/仲裁者 · 陳美玲 · 2026-12-23 \d\d:00/);
    expect(document.body).not.toHaveTextContent("理由");
  });

  it("what the project leader settled is told too: excluded items, and how it ended", () => {
    showRuled({
      basis: ["exception_custom"],
      conflicts: [
        removedBy(
          { ...ARBITER, decision: "neither" },
          step({ role: "project_leader", decision: "excluded", at: "2026-12-23T07:00:00.000Z" }),
        ),
      ],
      results: CARD.results.map((each) =>
        each.outputType === ENTITY.key ? { ...each, excluded: [{ spans: [REMOVED] }] } : each,
      ),
    });

    expect(lines("ws-finalized-result")).toContain("實體辨識 · ORG「左心房」(5, 8)：排除於資料集");
    expect(lines("ws-finalized-basis")).toEqual(["例外池採用自訂答案"]);
    expect(chains()[0]).toHaveTextContent("例外收尾（排除於資料集）");
  });

  /** The project leader has settled what the arbiter took neither side of. */
  const settledBy = (decision: ReviewConflictData["steps"][number]["decision"]) => [
    { ...ARBITER, decision: "neither" as const },
    step({ role: "project_leader", name: "林專案", at: "2026-12-23T07:00:00.000Z", decision }),
  ];
  const result = (
    outputType: string,
    more: Partial<ReviewFinalCardData["results"][number]>,
  ): ReviewFinalCardData["results"][number] => ({
    ...{ outputType, value: null, bypassed: false, bypassReason: "", excluded: [], ...more },
  });

  describe.each([
    ["zh-TW", "：", "排除於資料集", "無法判定 (Bypass)", "（無）"],
    ["en", ": ", "Exclude from dataset", "Unable to determine (Bypass)", "(none)"],
  ] as const)(
    "[04-02-S372] 有一項排除時其餘收尾後仍會定稿 (%s)",
    (language, colon, excluded, undecidable, none) => {
      beforeEach(() => changeInterfaceLanguage(language));

      it("(1) one entity was taken and the other left out", () => {
        showRuled({
          basis: ["exception_annotator"],
          results: [
            result(ENTITY.key, { value: { spans: [KEPT] }, excluded: [{ spans: [REMOVED] }] }),
            result(RELATION.key, { value: { triples: [] } }),
          ],
        });

        const [kept, out] = lines("ws-finalized-result");
        expect(kept).toContain("左心耳");
        expect(out).toMatch(new RegExp(`左心房.*${colon}${excluded}$`));
      });

      it("(2) the relations were left out as a whole and do not become undecidable", () => {
        showRuled({
          results: [
            result(ENTITY.key, { bypassed: true }),
            result(RELATION.key, { excluded: [null] }),
          ],
        });

        const [entities, relations] = lines("ws-finalized-result");
        expect(entities).toContain(undecidable);
        expect(relations).toBe(`關係識別${colon}${excluded}`);
      });

      it("(3) the entities were left out as a whole, and every relation with them", () => {
        showRuled({
          results: [
            result(ENTITY.key, { excluded: [null] }),
            result(RELATION.key, { value: { triples: [] } }),
          ],
        });

        const [entities, relations] = lines("ws-finalized-result");
        expect(entities).toBe(`實體辨識${colon}${excluded}`);
        expect(relations).toContain(none);
      });
    },
  );

  describe("看的人不能知道是哪一項的排除", () => {
    it.each([
      ["zh-TW", "實體辨識的一項：排除於資料集"],
      ["en", "One item of 實體辨識: excluded from the dataset"],
    ] as const)("one of several is said to be one item (%s)", async (language, words) => {
      await changeInterfaceLanguage(language);
      showRuled({
        results: [
          result(ENTITY.key, { value: { spans: [KEPT] }, excluded: [null] }),
          result(RELATION.key, { value: { triples: [] } }),
        ],
      });

      expect(lines("ws-finalized-result")[1]).toBe(words);
    });

    it("also when nothing else is in the answer, or it became undecidable with its entities", () => {
      showRuled({
        results: [
          result(ENTITY.key, { value: { spans: [] }, excluded: [null] }),
          result(RELATION.key, { bypassed: true, excluded: [null] }),
        ],
      });

      const told = lines("ws-finalized-result");
      expect(told).toContain("實體辨識的一項：排除於資料集");
      expect(told).toContain("關係識別的一項：排除於資料集");
    });
  });

  it.each([
    [
      "zh-TW",
      ["exception_annotator", "exception_reviewer", "exception_custom"],
      "例外池採用標記員答案；例外池採用審核員答案；例外池採用自訂答案",
    ],
    [
      "en",
      ["exception_annotator", "exception_reviewer", "exception_custom"],
      "Exception pool adopted the annotator answer; Exception pool adopted the reviewer answer; Exception pool adopted a custom answer",
    ],
  ] as const)("收尾的定稿卡寫出依據 (%s)", async (language, basis, words) => {
    await changeInterfaceLanguage(language);
    showRuled({ basis: [...basis] });

    expect(lines("ws-finalized-basis")).toEqual([words]);
  });

  describe.each([
    [
      "zh-TW",
      { annotator: "例外收尾（採用標記員答案）", excluded: "例外收尾（排除於資料集）" },
      "例外收尾（自訂答案）",
      "仲裁 B",
      "專案負責人",
    ],
    [
      "en",
      {
        annotator: "Exception settled (Adopt annotator answer)",
        excluded: "Exception settled (Exclude from dataset)",
      },
      "Exception settled (Custom answer)",
      "Arbitrated B",
      "Project leader",
    ],
  ] as const)("責任鏈接上例外收尾 (%s)", (language, last, custom, ruled, leader) => {
    beforeEach(() => changeInterfaceLanguage(language));

    it("the last part says what the project leader decided, and under the pointer who and when", async () => {
      showRuled({
        conflicts: [removedBy(...settledBy("annotator")), removedBy(...settledBy("excluded"))],
      });
      const [first, second] = chains();
      expect(first?.textContent.endsWith(last.annotator)).toBe(true);
      expect(second?.textContent.endsWith(last.excluded)).toBe(true);
      await userEvent.hover(first ?? document.body);

      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        new RegExp(`${leader} · 林專案 · 2026-12-23 \\d\\d:00`),
      );
      expect(document.body).not.toHaveTextContent(/理由|reason/i);
    });

    it("an answer of his own that took the place of a ruling still has the ruling before it", () => {
      const [, settled] = settledBy("custom");
      if (settled === undefined) throw new Error("two steps");
      showRuled({ conflicts: [removedBy(ARBITER, settled)] });

      expect(chains()[0]?.textContent).toMatch(
        new RegExp(`${ruled}.*${custom.replace(/[()]/g, "\\$&")}$`),
      );
    });
  });
});
