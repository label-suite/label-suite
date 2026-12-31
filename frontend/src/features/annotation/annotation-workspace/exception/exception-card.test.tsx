/**
 * The card of an exception (final-exceptions 7.3; spec 04-02 §例外處置畫面的外殼
 * 第 3–5、7、9、10 條): what he reads before he decides, and that choosing sends
 * nothing.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { ENTITY, MULTI, RELATION } from "../answering/answering-fixtures.test-helper";
import {
  ABSENT,
  LONGER,
  RELATED,
  REMOVED_ONE,
  UNDECIDED_ENTITIES,
  dispute,
  entity,
  sideWith,
} from "../review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "../review/review-unit-data.test-helper";
import {
  exceptionBackend,
  exceptionIdOf,
  exceptionUnit,
  left,
  person,
  type ExceptionBackend,
  type FixtureUnit,
} from "./exception-fixtures.test-helper";
import {
  action,
  confirm,
  drawException,
  dropAll,
  reason,
  summary,
} from "./exception-harness.test-helper";

const LANGUAGES = ["zh-TW", "en"] as const;
const WORDS = {
  "zh-TW": {
    people: "標記員：王小明 · 審核員：陳怡",
    ruler: (why: string) => `仲裁者：李雅婷 · 兩者皆非理由：${why}`,
    noReason: "未填寫理由",
    unchosen: "尚未選擇最終處置",
    adopt: "已選擇：採用標記員答案，定稿值：",
    exclude: "已選擇：排除於資料集",
    absent: "不標這一項",
    left: (n: number) => `這個審核單位還有 ${String(n)} 項待處置（含這一項）。`,
    audience: "這一回合結束後，標記員看得到你的姓名和這段理由。請不要寫出其他標記員的答案。",
    limit: "已達字數上限 500 字",
    leaving: /用到這些實體的 1 筆關係會一起不進最終答案：左心耳→位於→左心房/,
  },
  en: {
    people: "Annotator: 王小明 · Reviewer: 陳怡",
    ruler: (why: string) => `Arbiter: 李雅婷 · Rejected because: ${why}`,
    noReason: "No reason given",
    unchosen: "No final disposition selected yet",
    adopt: "Selected: Adopt annotator answer · Final value: ",
    exclude: "Selected: Exclude from dataset",
    absent: "Don't mark this item",
    left: (n: number) => `${String(n)} exceptions left in this review unit, including this one.`,
    audience:
      "After this round ends, the annotator can see your name and this reason. Please don't mention other annotators' answers.",
    limit: "You have reached the 500-character limit",
    leaving: /Relations that will also leave .*: 1 \(左心耳→位於→左心房\)/,
  },
} as const;

const unit = (more: Partial<FixtureUnit>) => exceptionBackend([exceptionUnit({ n: 1, ...more })]);
let backend: ExceptionBackend;
beforeEach(() => {
  backend = exceptionBackend();
});
afterEach(async () => {
  dropAll();
  await changeInterfaceLanguage("zh-TW");
});
const card = () => screen.getByTestId("ws-exception-pool");

describe.each(LANGUAGES)("%s", (language) => {
  const words = WORDS[language];
  beforeEach(() => changeInterfaceLanguage(language));

  it.each([
    ["leader_no_arbiter", "無指定仲裁者", "no arbiter designated"],
    [
      "leader_arbiters_involved",
      "仲裁者都標記過或審過這個單位",
      "every arbiter annotated or reviewed this unit",
    ],
  ] as const)("負責人裁定的來源也寫得出來: %s", async (ruledAs, zh, en) => {
    const said = (reason: string) =>
      language === "zh-TW"
        ? `負責人裁定（${zh}） · 兩者皆非理由：${reason}`
        : `Leader adjudication (${en}) · Rejected because: ${reason}`;
    backend = unit({
      disputes: [left("心房", { why: "兩邊的範圍都不對" }), left("淤滯")],
      ...{ ruledAs, ruler: person("CANARY-林主任") },
    });
    const { unmount } = await drawException(backend);
    expect(within(card()).getByText(said("兩邊的範圍都不對"))).toBeVisible();
    expect(card()).not.toHaveTextContent("CANARY-林主任");
    unmount();

    await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });
    expect(within(card()).getByText(said(words.noReason))).toBeVisible();
  });

  it("[04-02-S268] 仲裁理由就地可見", async () => {
    backend = unit({ disputes: [left("心房", { why: "兩邊的範圍都不對" }), left("淤滯")] });
    const { unmount } = await drawException(backend);
    expect(within(card()).getByText(words.people)).toBeVisible();
    expect(within(card()).getByText(words.ruler("兩邊的範圍都不對"))).toBeVisible();
    expect(card()).not.toHaveTextContent(/#|@/);
    expect(
      within(card()).getByText(
        language === "zh-TW"
          ? "裁定為兩者皆非的爭議項，由專案負責人逐項決定最終處置。"
          : 'Disputed items ruled "Neither", decided one at a time by a project leader.',
      ),
    ).toBeVisible();
    unmount();

    await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });
    expect(within(card()).getByText(words.ruler(words.noReason))).toBeVisible();
  });

  it("[04-02-S262] 彙整區塊的兩種狀態", async () => {
    await drawException(backend);
    expect(summary()).toHaveTextContent(words.unchosen);
    expect(confirm()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(action("annotator"));

    expect(summary().textContent).toMatch(new RegExp(`^${words.adopt}ORG.*心房`));
    expect(confirm()).not.toHaveAttribute("aria-disabled", "true");
  });

  it("[04-02-S263] 排除不顯示定案值", async () => {
    await drawException(backend);
    await userEvent.click(action("exclude"));

    expect(summary().textContent).toBe(words.exclude);
  });

  it("[04-02-S429] 試標的處置理由說明誰會看到", async () => {
    const { unmount } = await drawException(backend, { runType: "dry_run" });
    await userEvent.click(action("reviewer"));
    expect(screen.getByText(words.audience)).toBeVisible();
    expect(reason()).toHaveAccessibleDescription(words.audience);
    unmount();

    await drawException(backend);
    expect(screen.queryByText(words.audience)).toBeNull();
  });

  it("[04-02-S480] 裁定與處置理由最多 500 字", async () => {
    await drawException(backend);
    fireEvent.change(reason(), { target: { value: "字".repeat(500) } });
    expect(await screen.findByText(words.limit)).toBeVisible();
    fireEvent.change(reason(), { target: { value: "字".repeat(501) } });

    expect(reason()).toHaveValue("字".repeat(500));
  });

  it("[04-02-S483] 沒有標的那一側寫不標這一項", async () => {
    backend = unit({
      disputes: [dispute(ENTITY, ABSENT, sideWith({ spans: [entity("左心耳")] }))],
    });
    await drawException(backend);
    await userEvent.click(action("annotator"));

    expect(summary().textContent).toBe(`${words.adopt}${words.absent}`);
  });

  it("還有幾項寫在卡上", async () => {
    backend = unit({ disputes: [left("左心耳"), left("心房"), left("淤滯")] });
    for (const [done, told] of [words.left(3), words.left(2), null].entries()) {
      const { unmount } = await drawException(backend, { exceptionId: exceptionIdOf(1, 3) });
      const note = screen.queryByTestId("ws-exception-pool-left");
      expect(note?.textContent ?? null).toBe(told);
      if (done < 2) backend.resolveElsewhere(1, done + 1, { action: "annotator" });
      unmount();
    }
  });

  it("會不列入的關係隨選擇寫出", async () => {
    backend.outputTypes = [ENTITY, RELATION];
    const [first, second] = REMOVED_ONE.items;
    if (first === undefined || second === undefined) throw new Error("two items");
    backend.units = [
      exceptionUnit({
        n: 1,
        answer: [...RELATED.answers],
        disputes: [first, { ...second, taken: "annotator" }],
        agreedRelations: REMOVED_ONE.agreedRelations,
      }),
    ];
    await drawException(backend);
    expect(screen.queryByTestId("ws-relations-leaving")).toBeNull();
    await userEvent.click(action("reviewer"));
    expect(screen.getByTestId("ws-relations-leaving").textContent).toMatch(words.leaving);
    expect(screen.getByTestId("ws-relations-leaving").closest("[role=status]")).not.toBeNull();
    await userEvent.click(action("annotator"));

    expect(screen.queryByTestId("ws-relations-leaving")).toBeNull();
  });
});

describe("先選再確認", () => {
  it("[04-02-S260] 選取不寫入", async () => {
    const onConfirm = vi.fn();
    await drawException(backend, { onConfirm });
    const asked = backend.asked.length;
    await userEvent.click(action("annotator"));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(backend.asked).toHaveLength(asked);
    expect(backend.sent()).toEqual([]);
  });

  it("[04-02-S264] 理由空白仍可確認", async () => {
    const onConfirm = vi.fn();
    await drawException(backend, { onConfirm });
    await userEvent.click(confirm());
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(action("exclude"));
    expect(reason()).toHaveValue("");
    await userEvent.click(confirm());

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("[04-02-S265] 切換處置不清理由", async () => {
    await drawException(backend);
    await userEvent.type(reason(), "範圍以標記員的為準");
    for (const name of ["annotator", "reviewer", "exclude"] as const) {
      await userEvent.click(action(name));
      expect(reason()).toHaveValue("範圍以標記員的為準");
    }
  });

  it("four choices are one group with the item's name, and one of them at most is pressed", async () => {
    await drawException(backend);
    const name = screen.getByTestId("ws-exception-pool-item-name").textContent;
    const group = within(screen.getByRole("group", { name }));
    expect(group.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
      ...["採用標記員答案", "採用審核員答案", "自訂答案", "排除於資料集"],
    ]);
    expect(group.queryByRole("button", { pressed: true })).toBeNull();
    await userEvent.click(action("annotator"));
    expect(action("annotator")).toHaveAttribute("data-variant", "success-soft");
    await userEvent.click(action("exclude"));

    expect(group.getAllByRole("button", { pressed: true })).toEqual([action("exclude")]);
    expect(action("annotator")).toHaveAttribute("data-variant", "neutral-outline");
    // Taken or not it is red, and taken it has one line more.
    expect(action("exclude")).toHaveAttribute("data-variant", "error-soft");
    expect(action("exclude").className).toContain("shadow-");
  });
});

describe("兩邊的值與理由", () => {
  it("the reviewer's reason stands under his side; one who changed nothing has none", async () => {
    const sides = { ...dispute(ENTITY, sideWith({ spans: [entity("心房")] }), ABSENT), why: "" };
    backend = unit({ disputes: [sides, left("淤滯", { reviewerReason: null })] });
    const { unmount } = await drawException(backend);
    const [annotator, reviewer] = screen.getAllByTestId("ws-exception-pool-side");
    expect(annotator).toHaveTextContent(/^A · 標記員：ORG「心房」/);
    expect(reviewer).toHaveTextContent("B · 審核員：不標這一項");
    expect(reviewer?.nextElementSibling).toHaveTextContent("審核員理由：CANARY-審核理由");
    unmount();

    await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });
    expect(screen.queryByText(/審核員理由/)).toBeNull();
  });

  it("what the reviewer could not decide is all that is told of his side, and is stored as 「無法判定」", async () => {
    backend = unit({
      answer: [...RELATED.answers.slice(0, 1)],
      disputes: UNDECIDED_ENTITIES.items.map((each) => ({ ...each, why: "" })),
    });
    await drawException(backend);
    expect(screen.getAllByTestId("ws-exception-pool-side")[1]).toHaveTextContent(
      "B · 審核員：無法裁決",
    );
    await userEvent.click(action("reviewer"));

    expect(summary()).toHaveTextContent("已選擇：採用審核員答案，定稿值：無法判定 (Bypass)");
  });

  it("two of one name and a deleted account are told apart", async () => {
    backend = unit({
      annotator: { annotatorId: "x", name: null, code: "K3P9QT" },
      reviewer: person("陳怡", "MMARYF"),
    });
    await drawException(backend);

    const people = screen.getByTestId("ws-exception-pool-people").textContent;
    expect(people).toContain("K3P9QT");
    expect(people).toContain("陳怡 #MMARYF");
  });

  it("a label of a tree has its whole path under the pointer", async () => {
    backend = unit({
      answer: [reviewed(MULTI, { paths: [["emotion", "joy"]] }, { answerMark: null })],
      disputes: [dispute(MULTI, sideWith({ paths: [["emotion", "joy"]] }), ABSENT)],
    });
    backend.outputTypes = [MULTI];
    await drawException(backend);

    expect(
      within(screen.getByTestId("ws-exception-pool-item-name")).getByText("joy"),
    ).toHaveAttribute("title", "emotion › joy");
  });
});

describe("定稿值是真正會存下的", () => {
  /** Relations whose entities the project leader has left out, or that cannot be determined. */
  const related = (choice: "exclude" | "reviewer") => {
    const [whole] = UNDECIDED_ENTITIES.items;
    const relation = RELATED.answers[1];
    if (whole === undefined) throw new Error("one item");
    backend = unit({
      answer: [...RELATED.answers],
      disputes: [
        whole,
        dispute(
          RELATION,
          sideWith(relation.value, [
            { index: 0, ends: ["subject", "object"] },
            { index: 1, ends: ["subject", "object"] },
          ]),
          { kind: "undecidable", value: null, relationUses: [] },
          { isWhole: true, reviewerDecision: "bypass" },
        ),
      ],
    });
    backend.outputTypes = [ENTITY, RELATION];
    backend.resolveElsewhere(1, 1, { action: choice });
  };

  it("relations whose entities are gone are （無）, and that nothing is left is said", async () => {
    related("exclude");
    await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });
    await userEvent.click(action("annotator"));

    expect(summary().textContent).toBe("已選擇：採用標記員答案，定稿值：（無）");
    expect(screen.getByText("關係識別的最終答案會是空的。")).toBeVisible();
    expect(screen.getByTestId("ws-relations-leaving")).toHaveTextContent("2 筆關係");
  });

  it("relations whose entities cannot be determined cannot be either", async () => {
    related("reviewer");
    await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });
    await userEvent.click(action("annotator"));

    expect(summary().textContent).toBe("已選擇：採用標記員答案，定稿值：無法判定 (Bypass)");
  });

  it("an entity that overlaps is still only told once he confirms", async () => {
    backend = unit({
      disputes: LONGER.items.map((each, index) =>
        index === 0 ? each : { ...each, taken: "reviewer" as const },
      ),
    });
    await drawException(backend);
    await userEvent.click(action("annotator"));

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
