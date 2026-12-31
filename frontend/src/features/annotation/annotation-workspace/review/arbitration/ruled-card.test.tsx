/**
 * A unit that was ruled on and waits for the project leader (spec 04-02
 * §仲裁版面 第 21 條, §當事審核員重入 第 13 條; annotation-arbitration ui-design
 * §裁定之後): who may look reads the same, and nobody can press anything.
 */
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ReviewWorkspaceUnitContentData,
  RulingData,
} from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { ENTITY, SINGLE } from "../../answering/answering-fixtures.test-helper";
import { REVIEW_KEY, openUnit } from "../review-harness.test-helper";
import { ReviewUnit } from "../review-unit";
import { reviewed } from "../review-unit-data.test-helper";
import { getReview, pruneUnsavedReviews, refreshReview } from "../unsaved-reviews";
import {
  ABSENT,
  FIELDS,
  UNDECIDABLE,
  dispute,
  entity,
  settled,
  sideWith,
} from "./arbitration-fixtures.test-helper";

type Branch = ReviewWorkspaceUnitContentData["branch"];

const TYPES = [ENTITY, SINGLE];
const ANSWERS = [
  reviewed(ENTITY, { spans: [entity("左心耳"), entity("心房")] }),
  reviewed(SINGLE, { paths: [["negative"]] }),
];
/** Taken from the annotator, from the reviewer, and from neither. */
const RULING: RulingData = {
  pendingCount: 1,
  items: [
    settled(ENTITY, {
      item: { spans: [entity("左心耳")] },
      value: sideWith({ spans: [entity("左心耳")] }),
    }),
    settled(ENTITY, { item: { spans: [entity("心房")] }, outcome: "reviewer", value: ABSENT }),
    settled(SINGLE, { isWhole: true, outcome: "pending" }),
  ],
};
const OWN = {
  outputs: ANSWERS.map(({ outputType, value }) => ({
    ...{ outputType, value, bypassed: false, bypassReason: "" },
    ...{ decision: "modify" as const, reason: "CANARY-我的理由" },
  })),
};
const WORDS = {
  "zh-TW": {
    title: "爭議仲裁",
    note: "這個單位已經裁定，還有 1 項等專案負責人處置。",
    pill: "爭議中 · 未定稿，待專案負責人處置",
    frozen: "這個單位已有仲裁票，無法再修改你的審核。",
    rows: [
      "實體辨識 · ORG「左心耳」(0, 3)：ORG「左心耳」(0, 3)（仲裁採用標記員答案）",
      "實體辨識 · ORG「心房」(6, 8)：不標這一項（仲裁採用審核員答案）",
      "單一標籤：兩者皆非，等專案負責人處置",
    ],
  },
  en: {
    title: "Dispute arbitration",
    note: "This unit has been ruled on. Items awaiting the project leader: 1.",
    pill: "Disputed · not finalized, awaiting the project leader",
    frozen: "This unit already has an arbitration vote, so you can no longer change your review.",
    rows: [
      "實體辨識 · ORG “左心耳” (0, 3): ORG “左心耳” (0, 3) (Arbitration adopted the annotator answer)",
      "實體辨識 · ORG “心房” (6, 8): Don't mark this item (Arbitration adopted the reviewer answer)",
      "單一標籤: Neither, awaiting the project leader",
    ],
  },
} as const;
const LANGUAGES = ["zh-TW", "en"] as const;

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

function show(branch: Branch, more: Partial<ReviewWorkspaceUnitContentData> = {}) {
  openUnit(TYPES, ANSWERS, {
    ...{ branch, state: "disputed", draft: null, ruling: RULING, fields: FIELDS },
    ...more,
  });
  return render(
    <ReviewUnit
      unit={{ kind: "ready", key: REVIEW_KEY }}
      outputTypes={TYPES}
      itemNames={[]}
      runType="official_run"
      roundNo={null}
      sheetSide="right"
      notify={vi.fn()}
      onReasonDone={() => undefined}
    />,
  );
}
const rowsIn = (area: HTMLElement) =>
  within(area)
    .getAllByTestId(/^ws-arbitration-(finalized|awaiting)$/)
    .map(({ textContent }) => textContent);
/** Nothing to choose, to write or to send; only the way of the unit can be opened. */
function expectOnlyToBeRead(): void {
  expect(screen.queryByTestId("ws-arbitration-item")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getAllByRole("button")).toHaveLength(1);
}

describe.each(LANGUAGES)("[04-02-S481] 裁定後等處置的單位只能看 (%s)", (language) => {
  const words = WORDS[language];
  beforeEach(() => changeInterfaceLanguage(language));

  it.each(["(1) who ruled on it", "(2) another who could have"])("%s", () => {
    show("ruled");

    const card = screen.getByRole("region", { name: words.title });
    expect(within(card).getByTestId("ws-arbitration-ruled-note")).toHaveTextContent(words.note);
    expect(rowsIn(card)).toEqual(words.rows);
    expect(within(card).getByTestId("ws-arbitration-agreed")).toHaveTextContent("左心耳");
    expect(within(card).queryByTestId("ws-arbitration-note")).toBeNull();
    expect(screen.getByTestId("ws-unit-state-pill")).toHaveTextContent(words.pill);
    expectOnlyToBeRead();
  });

  it("(3) the reviewer whose review it was", () => {
    show("own_dispute", { review: OWN });

    const card = screen.getByTestId("ws-review-submitted-card");
    expect(card).toHaveTextContent("CANARY-我的理由");
    const frozen = within(card).getByTestId("ws-review-frozen-by-vote");
    expect(frozen).toHaveTextContent(words.frozen);
    expect(rowsIn(card)).toEqual(words.rows);
    expect(screen.getByTestId("ws-unit-state-pill")).toHaveTextContent(words.pill);
    expectOnlyToBeRead();
  });
});

describe.each(LANGUAGES)("負責人裁定而等處置的卡寫出來源 (%s)", (language) => {
  const isZh = language === "zh-TW";
  beforeEach(() => changeInterfaceLanguage(language));

  describe.each([
    ["leader_no_arbiter", "（無指定仲裁者）", " (no arbiter designated)"],
    [
      "leader_arbiters_involved",
      "（仲裁者都標記過或審過這個單位）",
      " (every arbiter annotated or reviewed this unit)",
    ],
  ] as const)("%s", (by, zh, en) => {
    const why = isZh ? zh : en;
    const [first, second, third] = RULING.items;
    if (first === undefined || second === undefined || third === undefined)
      throw new Error("three items");
    const adopted = (side: "annotator" | "reviewer") =>
      isZh
        ? `負責人裁定採用${side === "annotator" ? "標記員" : "審核員"}答案`
        : `Leader adjudication adopted the ${side} answer`;
    const ruled = [
      { ...first, by },
      { ...second, by },
    ];

    it.each(["own_dispute", "ruled"] as const)("%s: before and after the pool", (branch) => {
      const draw = (items: RulingData["items"]) => {
        pruneUnsavedReviews([]);
        return show(branch, {
          ...(branch === "own_dispute" ? { review: OWN } : {}),
          ...{ ruledAs: "project_leader", ruling: { pendingCount: 1, items } },
        });
      };
      const { unmount } = draw([...ruled, third]);
      const [a, b, c] = rowsIn(document.body);
      expect(a).toContain(`${adopted("annotator")}${why}`);
      expect(b).toContain(`${adopted("reviewer")}${why}`);
      expect(c).toContain(isZh ? "等專案負責人處置" : "awaiting the project leader");
      expect(document.body).not.toHaveTextContent(
        isZh ? /仲裁採用|例外池採用/ : /Arbitration adopted|Exception pool adopted/,
      );
      unmount();

      const done = settled(SINGLE, {
        ...{ isWhole: true, outcome: "reviewer", value: UNDECIDABLE, by: "exception_pool" },
      });
      draw([...ruled, done, third]);
      const after = rowsIn(document.body);
      expect(after.slice(0, 2)).toEqual([a, b]);
      expect(after[2]).toMatch(isZh ? /例外池採用審核員答案/ : /Exception.*reviewer answer/);
    });
  });
});

it("認不得的來源不寫依據", () => {
  const [first] = RULING.items;
  if (first === undefined) throw new Error("one item");
  const strange = { ...first, by: "CANARY-別的" as unknown as typeof first.by };
  show("ruled", { ruling: { pendingCount: 1, items: [strange] } });

  expect(rowsIn(document.body)[0]).toBe("實體辨識 · ORG「左心耳」(0, 3)：ORG「左心耳」(0, 3)");
});

describe("裁定過等處置時換一句", () => {
  it("only while something waits for the project leader", () => {
    show("ruled", { ruling: { ...RULING, pendingCount: 0 } });

    expect(screen.getByTestId("ws-unit-state-pill")).toHaveTextContent("爭議中 · 未定稿，待仲裁");
  });

  it("the colour is that of a dispute", () => {
    show("ruled");

    expect(screen.getByTestId("ws-unit-state-pill")).toHaveAttribute("data-state", "disputed");
  });
});

describe("沒有參與的審核員 (N1)", () => {
  it.each(["not_assigned", "off_roster"] as const)(
    "%s: why he cannot review, the answers, and the same results",
    (branch) => {
      const [first, second, third] = RULING.items;
      if (first === undefined || second === undefined || third === undefined)
        throw new Error("no items");
      // What only the reviewer had and nobody took is not told to him.
      const hidden = { ...third, isWhole: false, outputType: ENTITY.key };
      show(branch, { ruling: { pendingCount: 1, items: [first, second, hidden] } });

      expect(screen.getByRole("heading", { name: "無法送出審核決策" })).toBeVisible();
      expect(rowsIn(screen.getByTestId("ws-readonly-answers"))).toEqual([
        ...WORDS["zh-TW"].rows.slice(0, 2),
        "實體辨識：兩者皆非，等專案負責人處置",
      ]);
      expect(screen.queryByTestId("ws-review-frozen-by-vote")).toBeNull();
      expectOnlyToBeRead();
    },
  );

  it("who had reviewed it and is off the roster has the results under his own review", () => {
    show("off_roster", { review: OWN });

    expect(rowsIn(screen.getByTestId("ws-review-submitted-card"))).toHaveLength(3);
    expect(screen.queryByTestId("ws-review-frozen-by-vote")).toBeNull();
  });

  it("nobody has ruled yet: there are no results", () => {
    show("not_assigned", { ruling: null });

    expect(screen.queryByTestId("ws-arbitration-finalized")).toBeNull();
    expect(screen.queryByTestId("ws-arbitration-awaiting")).toBeNull();
  });
});

describe("定案值怎麼寫", () => {
  it.each([
    ["zh-TW", "不標這一項", "無法判定 (Bypass)", "（無）"],
    ["en", "Don't mark this item", "Unable to determine (Bypass)", "(none)"],
  ] as const)(
    "[04-02-S483] 沒有標的那一側寫不標這一項 (%s)",
    async (language, absent, undecidable, none) => {
      await changeInterfaceLanguage(language);
      const { unmount } = show("arbitration", {
        ruling: null,
        arbitration: {
          items: [
            dispute(ENTITY, sideWith({ spans: [entity("心房")] }), ABSENT),
            dispute(ENTITY, ABSENT, sideWith({ spans: [entity("左心耳")] })),
          ],
          agreedRelations: [],
        },
      });
      const sides = screen
        .getAllByTestId(/^ws-arbitration-choose-[ab]$/)
        .map(({ textContent }) => textContent);
      expect(sides[1]).toBe(`${language === "en" ? "B · Reviewer: " : "B · 審核員："}${absent}`);
      expect(sides[2]).toBe(`${language === "en" ? "A · Annotator: " : "A · 標記員："}${absent}`);
      expect(screen.getByTestId("ws-arbitration-card")).not.toHaveTextContent(none);
      unmount();
      pruneUnsavedReviews([]);

      show("ruled", {
        ruling: {
          pendingCount: 1,
          items: [
            settled(ENTITY, {
              item: { spans: [entity("心房")] },
              ...{ outcome: "reviewer", value: ABSENT },
            }),
            settled(ENTITY, { item: { spans: [entity("左心耳")] }, outcome: "pending" }),
            settled(SINGLE, { isWhole: true, outcome: "reviewer", value: UNDECIDABLE }),
          ],
        },
      });
      const [first, second, third] = rowsIn(screen.getByTestId("ws-arbitration-card"));

      expect(first).toContain(absent);
      expect(second).toMatch(/兩者皆非|Neither/);
      expect(third).toContain(undecidable);
      expect(screen.getByTestId("ws-arbitration-card")).not.toHaveTextContent(none);
    },
  );

  it("one that was settled by the project leader says so, and one that was excluded has no answer", () => {
    show("ruled", {
      ruling: {
        pendingCount: 1,
        items: [
          settled(ENTITY, {
            item: { spans: [entity("心房")] },
            outcome: "excluded",
            by: "exception_pool",
          }),
          settled(SINGLE, {
            ...{ isWhole: true, outcome: "custom", by: "exception_pool" },
            value: sideWith({ paths: [["positive"]] }),
          }),
        ],
      },
    });

    expect(rowsIn(screen.getByTestId("ws-arbitration-card"))).toEqual([
      "實體辨識 · ORG「心房」(6, 8)：排除於資料集",
      "單一標籤：positive（例外池採用自訂答案）",
    ]);
  });
});

describe("收尾一部分之後少一項", () => {
  const own = settled(ENTITY, { outcome: "custom", by: "exception_pool" });

  it("one that was settled says so, and only the others still wait", () => {
    show("ruled", {
      ruling: {
        pendingCount: 1,
        items: [
          settled(ENTITY, {
            item: { spans: [entity("心房")] },
            ...{ outcome: "annotator", by: "exception_pool" },
            value: sideWith({ spans: [entity("心房")] }),
          }),
          settled(ENTITY, { item: { spans: [entity("左心耳")] }, outcome: "pending" }),
        ],
      },
    });
    const card = screen.getByTestId("ws-arbitration-card");

    expect(within(card).getAllByTestId("ws-arbitration-finalized")).toHaveLength(1);
    expect(within(card).getAllByTestId("ws-arbitration-awaiting")).toHaveLength(1);
    expect(rowsIn(card)[0]).toMatch(/（例外池採用標記員答案）$/);
  });

  it.each([
    ["zh-TW", "自訂答案", "（例外池採用自訂答案）", "載入失敗"],
    ["en", "Custom answer", " (Exception pool adopted a custom answer)", "Couldn't load"],
  ] as const)(
    "an answer of his own is written once, and the other items say that it was one (%s)",
    async (language, words, basis, failed) => {
      await changeInterfaceLanguage(language);
      show("ruled", {
        ruling: {
          pendingCount: 1,
          items: [
            {
              ...own,
              item: { spans: [entity("心房")] },
              value: sideWith({ spans: [entity("淤滯"), entity("左心耳")] }),
            },
            // The platform gives the whole answer with the first item alone.
            { ...own, item: { spans: [entity("左心耳")] } },
            settled(SINGLE, { isWhole: true, outcome: "pending" }),
          ],
        },
      });
      const [first, second] = rowsIn(screen.getByTestId("ws-arbitration-card"));

      expect(first).toContain("淤滯");
      expect(first?.endsWith(basis)).toBe(true);
      expect(second?.endsWith(`${words}${basis}`)).toBe(true);
      expect(document.body).not.toHaveTextContent(failed);
    },
  );
});

describe("while it is open", () => {
  it("ruled on by somebody else, the focus goes to the title of what stands", () => {
    show("arbitration", {
      ruling: null,
      reviewRevision: "1",
      arbitration: { items: [], agreedRelations: [] },
    });
    const unit = getReview(REVIEW_KEY)?.unit;
    if (unit === undefined) throw new Error("not open");
    act(() => {
      refreshReview(REVIEW_KEY, { ...unit, branch: "ruled", arbitration: null, ruling: RULING });
    });

    expect(screen.getByRole("heading", { name: "爭議仲裁" })).toHaveFocus();
  });
});
