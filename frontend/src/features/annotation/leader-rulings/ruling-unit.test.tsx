/**
 * Confirming a unit (spec 03-03 §負責人裁定 第 3、7、18、20、21 條;
 * leader-rulings specs leader-dispute-blocks): what keeps it, what is sent, and
 * what he is told and where he is afterwards.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  LONGER,
  RELATED,
  REMOVED_ONE,
} from "../annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import {
  leaderBackend,
  leaderUnit,
  removed,
  unitIdOf,
  type LeaderBackend,
  type LeaderTrouble,
} from "./leader-fixtures.test-helper";
import {
  choiceOf,
  confirmButton,
  drawRulings,
  openOne,
  openedAs,
} from "./leader-harness.test-helper";
import { pruneUnsavedLeaderRulings } from "./unsaved-leader-rulings";

const LANGUAGES = ["zh-TW", "en"] as const;
let backend: LeaderBackend;

beforeEach(() => {
  backend = leaderBackend([
    leaderUnit({ n: 1, items: [removed("心房"), removed("淤滯")] }),
    leaderUnit({ n: 2 }),
    leaderUnit({ n: 3 }),
  ]);
  server.use(...backend.handlers);
});
afterEach(async () => {
  act(() => {
    pruneUnsavedLeaderRulings([]);
  });
  await changeInterfaceLanguage("zh-TW");
});

const closedOnes = () => screen.queryAllByTestId("leader-ruling-closed");
const titleOf = (name: RegExp) => screen.getByRole("button", { name });

describe.each(LANGUAGES)("%s", (language) => {
  const isZh = language === "zh-TW";
  beforeEach(async () => {
    await changeInterfaceLanguage(language);
  });

  it("[03-03-S296] 沒填理由仍可送出", async () => {
    const { heard } = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("reject", 0));
    await userEvent.click(choiceOf("a", 1));
    await userEvent.click(confirmButton());

    await openedAs(/^s-2/);
    expect(backend.ruled.get(1)?.items.map(({ choice, reason }) => [choice, reason])).toEqual([
      ["neither", ""],
      ["annotator", ""],
    ]);
    expect(backend.pool).toHaveLength(1);
    expect(heard.notices).toEqual([
      {
        variant: "success",
        message: isZh ? "已完成裁定：s-1 · 王小明" : "Ruling recorded: s-1 · 王小明",
      },
    ]);
    expect(titleOf(/^s-2/)).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^s-1/ })).toBeNull();
    expect(heard.onChanged).toHaveBeenCalledOnce();
  });

  it("[03-03-S511] 負責人裁定合起來不成立也擋下", async () => {
    backend.units = [leaderUnit({ n: 1, arbitration: LONGER })];
    const { heard } = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(confirmButton());

    expect(heard.notices.map(({ message }) => message)).toEqual([
      isZh ? "請完成所有爭議項目的裁定" : "Please decide every dispute item first",
    ]);
    expect(choiceOf("a", 1)).toHaveFocus();
    await userEvent.click(choiceOf("b", 1));
    await userEvent.click(confirmButton());
    const words = isZh
      ? "這幾項合起來不符合作答規則：選的範圍互相重疊。請改選其中一項。"
      : "These choices don't work together: the selected ranges overlap. Change one of them.";
    expect(screen.getAllByText(words)).toHaveLength(2);
    expect(choiceOf("a", 0)).toHaveAttribute("aria-pressed", "true");
    expect(choiceOf("b", 1)).toHaveAttribute("aria-pressed", "true");
    expect(backend.count("ruling")).toBe(0);
    // It is said beside the items, and nowhere else.
    expect(heard.notices).toHaveLength(1);
  });

  it.each<[string, LeaderTrouble, string, string]>([
    [
      "(1) 已經有能裁的仲裁者",
      "LEADER_RULING_NOT_OPEN",
      "現在有仲裁者可以裁定「s-1 · 王小明」，這次沒有存入。",
      "An arbiter can rule on s-1 · 王小明 now, so nothing was saved.",
    ],
    [
      "(2) 已經有人裁定",
      "ARBITRATION_ALREADY_RULED",
      "這個單位已經有人裁定，這次沒有送出。",
      "Someone has already ruled on this unit, so your ruling was not submitted.",
    ],
    [
      "(4) 審核改成全部通過而已定稿",
      "ARBITRATION_REVIEW_CHANGED",
      "審核員剛才改了審核，這次沒有送出。請重新載入，看過新的審核再裁定。",
      "The reviewer has just changed this review, so your ruling was not submitted. Reload and read it before you decide.",
    ],
    [
      "沒有說原因",
      "notFound",
      "s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。",
      "s-1 · 王小明 no longer needs your ruling, so your choices were not saved.",
    ],
  ])("沒有寫入時說得出原因: %s, the unit leaves", async (_name, why, zh, en) => {
    const { heard } = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(choiceOf("a", 1));
    backend.drop(1, why);
    await userEvent.click(confirmButton());

    await openedAs(/^s-2/);
    expect(heard.notices.map(({ message }) => message)).toEqual([isZh ? zh : en]);
    expect(heard.notices[0]?.variant).toBe(
      why === "LEADER_RULING_NOT_OPEN" || why === "notFound" ? "warning" : "error",
    );
    expect(screen.queryByRole("button", { name: /^s-1/ })).toBeNull();
    expect(backend.ruled.size).toBe(0);
  });

  it("沒有寫入時說得出原因: (3) 審核改過而仍爭議中", async () => {
    const { heard } = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(choiceOf("b", 1));
    const [unit] = backend.units;
    if (unit === undefined) throw new Error("no unit");
    unit.revision = "2";
    unit.arbitration = { items: [removed("左心耳")], agreedRelations: [] };
    await userEvent.click(confirmButton());

    const note = await screen.findByTestId("leader-ruling-changed");
    expect(note).toHaveTextContent(
      isZh ? "內容有變動，重新載入後再確認。" : "Something changed. Reload before you confirm.",
    );
    expect(heard.notices).toHaveLength(1);
    expect(choiceOf("a", 0)).toHaveAttribute("aria-pressed", "true");
    expect(choiceOf("b", 1)).toHaveAttribute("aria-pressed", "true");
    expect(confirmButton()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(
      within(openOne()).getByRole("button", { name: isZh ? "重新載入" : "Reload" }),
    );
    await waitFor(() => {
      expect(screen.queryByTestId("leader-ruling-changed")).toBeNull();
    });
    expect(await openedAs(/^s-1/)).toHaveLength(1);
    expect(choiceOf("a")).toHaveAttribute("aria-pressed", "false");
    expect(openOne()).toHaveTextContent("左心耳");
  });
});

describe("確認", () => {
  it("沒有收到回應: what he chose stays, and pressing again tells that it stands", async () => {
    backend.losesAnswers = true;
    const { heard } = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(choiceOf("a", 1));
    await userEvent.click(confirmButton());
    await waitFor(() => {
      expect(heard.notices).toHaveLength(1);
    });
    expect(heard.notices[0]?.message).toBe(
      "沒有收到回應，不確定有沒有存入。你填的內容還在，請再按一次。",
    );
    expect(choiceOf("a", 0)).toHaveAttribute("aria-pressed", "true");
    backend.losesAnswers = false;
    await userEvent.click(confirmButton());

    await openedAs(/^s-2/);
    expect(heard.notices.at(-1)?.message).toBe("已完成裁定：s-1 · 王小明");
    expect(backend.ruled.size).toBe(1);
  });

  it("連按只送一次, and nothing can be changed while it is on its way", async () => {
    drawRulings();
    await openedAs(/^s-2|^s-1/);
    await userEvent.click(titleOf(/^s-2/));
    await openedAs(/^s-2/);
    await userEvent.click(choiceOf("a"));
    const release = backend.hold(({ part }) => part === "ruling");
    await userEvent.dblClick(confirmButton());
    await userEvent.click(choiceOf("b"));

    expect(choiceOf("a")).toHaveAttribute("aria-pressed", "true");
    release();
    await openedAs(/^s-3/);
    expect(backend.count("ruling")).toBe(1);
  });

  it("the last one: the focus goes to the title of the block, which stays", async () => {
    backend.units = [leaderUnit({ n: 1 })];
    drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a"));
    await userEvent.click(confirmButton());

    const title = await screen.findByRole("heading", { name: "負責人裁定 · 0 項待裁定" });
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    expect(closedOnes()).toHaveLength(0);
  });

  it("會不列入的關係 are named before he confirms", async () => {
    backend.outputTypes = [...RELATED.outputTypes];
    backend.units = [leaderUnit({ n: 1, answer: [...RELATED.answers], arbitration: REMOVED_ONE })];
    drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("b", 0));
    await userEvent.click(choiceOf("a", 1));

    expect(within(openOne()).getByTestId("ws-relations-leaving")).toHaveTextContent(
      /左心耳→位於→左心房/,
    );
  });

  it("自己還沒送出同一筆: only what comes first is said, and what he chose is kept", async () => {
    const { heard } = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(choiceOf("a", 1));
    backend.owed = new Set([1]);
    await userEvent.click(confirmButton());

    expect(await screen.findByTestId("leader-ruling-own-first")).toBeVisible();
    expect(heard.notices.map(({ message }) => message)).toEqual([
      "先送出自己的標記，才能裁定這一筆",
    ]);
    expect(within(openOne()).queryByTestId("ws-arbitration-item")).toBeNull();
    backend.owed = new Set();
    await userEvent.click(titleOf(/^s-1/));
    await userEvent.click(titleOf(/^s-1/));
    await openedAs(/^s-1/);
    expect(choiceOf("a", 0)).toHaveAttribute("aria-pressed", "true");
  });

  it("what the platform finds wrong stands beside its items", async () => {
    backend.invalid = [{ field: "items.1", code: "overlap" }];
    drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(choiceOf("a", 1));
    await userEvent.click(confirmButton());

    expect(await screen.findByTestId("ws-ruling-conflict")).toBeVisible();
    expect(choiceOf("a", 1)).toHaveFocus();
  });
});

describe("回應晚到，他已經打開別的", () => {
  async function sendAndGo(): Promise<{ release: () => void } & ReturnType<typeof drawRulings>> {
    const drawn = drawRulings();
    await openedAs(/^s-1/);
    await userEvent.click(choiceOf("a", 0));
    await userEvent.click(choiceOf("a", 1));
    const release = backend.hold(({ part }) => part === "ruling");
    await userEvent.click(confirmButton());
    await userEvent.click(titleOf(/^s-3/));
    await openedAs(/^s-3/);
    return { ...drawn, release };
  }

  it("it stands: only its own unit leaves, and he stays where he is", async () => {
    const { release, heard } = await sendAndGo();
    await userEvent.type(within(openOne()).getByRole("textbox"), "寫到一半");
    release();

    await waitFor(() => {
      expect(heard.notices.map(({ message }) => message)).toEqual(["已完成裁定：s-1 · 王小明"]);
    });
    expect(await screen.findByRole("heading", { level: 2, name: /2 項待裁定/ })).toBeVisible();
    expect(within(openOne()).getByRole("textbox")).toHaveValue("寫到一半");
    expect(within(openOne()).getByRole("textbox")).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^s-1/ })).toBeNull();
  });

  it("no answer: he is told of which one, and all of it is there when he opens it again", async () => {
    backend.losesAnswers = true;
    const { release, heard } = await sendAndGo();
    release();

    await waitFor(() => {
      expect(heard.notices).toHaveLength(1);
    });
    expect(heard.notices[0]?.message).toMatch(/^s-1 · 王小明：沒有收到回應/);
    expect(backend.count("unit", unitIdOf(1))).toBe(1);
  });
});
