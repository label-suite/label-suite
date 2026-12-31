/**
 * What only the project leader can rule on (spec 03-03 §負責人裁定;
 * leader-rulings ui-design §負責人裁定): when it is there and what it says, one
 * unit open at a time, and what stays of his choices while he goes about.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  FREE_TEXT,
  SINGLE,
  input,
} from "../annotation-workspace/answering/answering-fixtures.test-helper";
import {
  UNDECIDABLE,
  dispute,
  sideWith,
} from "../annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import {
  TASK_ID,
  leaderBackend,
  leaderUnit,
  person,
  removed,
  unitIdOf,
  type LeaderBackend,
} from "./leader-fixtures.test-helper";
import { LeaderRulingCard } from "./leader-ruling-card";
import { pruneUnsavedLeaderRulings } from "./unsaved-leader-rulings";

const LANGUAGES = ["zh-TW", "en"] as const;
let backend: LeaderBackend;
let at = "";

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

function Address() {
  at = useLocation().search;
  return null;
}
interface Drawing {
  runType?: "dry_run" | "official_run";
  url?: string;
  onAccessLoss?: () => void;
}
function draw({ runType = "official_run", url = "/x", onAccessLoss = vi.fn() }: Drawing = {}) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter useTransitions={false} initialEntries={[url]}>
        <Address />
        <LeaderRulingCard
          scope={{ taskId: TASK_ID, runType }}
          tabId="tab"
          isHeld={false}
          onAccessLoss={onAccessLoss}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const card = () => screen.getByTestId("leader-ruling-card");
const open = () => screen.getByTestId("leader-ruling-open");
const title = (name: RegExp) => screen.getByRole("button", { name, expanded: false });
const openTitle = () => within(open()).getByRole("button", { expanded: true });
const items = () => within(open()).findAllByTestId("ws-arbitration-item");
/** Waits for the open unit to be the one named, with its items. */
async function opened(name: RegExp) {
  await waitFor(() => {
    expect(openTitle()).toHaveAccessibleName(name);
  });
  return items();
}
const choice = (which: "a" | "b" | "reject", item = 0) => {
  const found = within(open()).getAllByTestId(`ws-arbitration-choose-${which}`)[item];
  if (found === undefined) throw new Error("no such choice");
  return found;
};
const reason = (item = 0) => {
  const found = within(open()).getAllByRole("textbox")[item];
  if (found === undefined) throw new Error("no such field");
  return found;
};

describe.each(LANGUAGES)("%s", (language) => {
  const isZh = language === "zh-TW";
  beforeEach(async () => {
    await changeInterfaceLanguage(language);
  });

  it("[03-03-S294] 名冊為空才開放負責人裁定", async () => {
    draw();

    expect(
      await screen.findByText(
        isZh
          ? "本任務未指定仲裁者，爭議項目由專案負責人裁定；裁定理由選填。"
          : "No arbiter is designated for this task, so the project leader rules on disputed items; a reason is optional.",
      ),
    ).toBeVisible();
    const [first] = await opened(/^s-1/);
    expect(
      within(first ?? document.body)
        .getAllByRole("button")
        .map(({ textContent }) => textContent),
    ).toEqual(
      isZh
        ? ["A · 標記員：ORG「心房」(6, 8)", "B · 審核員：不標這一項", "兩者皆非"]
        : [
            "A · Annotator: ORG “心房” (6, 8)",
            "B · Reviewer: Don't mark this item",
            "Neither (reject both)",
          ],
    );
    expect(
      screen.getByRole("heading", {
        name: isZh ? "負責人裁定 · 4 項待裁定" : "Leader adjudication · 4 awaiting a ruling",
      }),
    ).toBeVisible();
  });

  it("[03-03-S385] 仲裁者都不能裁的單位開放負責人裁定", async () => {
    backend.opening = "arbiters_involved";
    draw();

    expect(
      await screen.findByText(
        isZh
          ? "沒有仲裁者可以裁定的爭議項目，由專案負責人裁定；裁定理由選填。"
          : "The project leader rules on disputed items that no arbiter can rule on; a reason is optional.",
      ),
    ).toBeVisible();
    expect(card()).not.toHaveTextContent(isZh ? "未指定仲裁者" : "No arbiter");
  });

  it("[03-03-S424] 試標的負責人裁定說明誰會看到理由", async () => {
    const line = isZh
      ? "這一回合結束後，標記員看得到你的姓名和這段理由。請不要寫出其他標記員的答案。"
      : "After this round ends, the annotator can see your name and this reason. Please don't mention other annotators' answers.";
    const { unmount } = draw({ runType: "dry_run" });

    await opened(/^s-1/);
    expect(screen.getAllByText(line)).toHaveLength(1);
    expect(within(open()).queryByText(line)).toBeNull();
    expect(reason()).toHaveAccessibleDescription(line);
    unmount();
    draw();
    await opened(/^s-1/);
    expect(screen.queryByText(line)).toBeNull();
  });

  it("[03-03-S510] 負責人裁定理由最多 500 字", async () => {
    draw();
    await opened(/^s-1/);
    fireEvent.change(reason(), { target: { value: "字".repeat(500) } });

    expect(
      within(open()).getByText(
        isZh ? "已達字數上限 500 字" : "You have reached the 500-character limit",
      ),
    ).toBeVisible();
    fireEvent.change(reason(), { target: { value: "字".repeat(501) } });
    expect(reason()).toHaveValue("字".repeat(500));
  });

  it("[03-03-S512] 負責人裁定看得到審核員的理由與姓名", async () => {
    backend.outputTypes = [...backend.outputTypes, SINGLE, FREE_TEXT];
    const text = (value: string) => sideWith({ text: value });
    backend.units = [
      leaderUnit({
        n: 1,
        item: 1,
        annotator: person("王小明", "4821"),
        items: [removed("心房", "第三個不是實體")],
      }),
      leaderUnit({
        n: 2,
        item: 1,
        annotator: person("王小明", "0932"),
        items: [
          dispute(SINGLE, sideWith({ paths: [["positive"]] }), UNDECIDABLE, {
            ...{ isWhole: true, reviewerDecision: "bypass", reviewerReason: "", itemKey: "whole" },
          }),
          dispute(FREE_TEXT, text("甲"), text("乙"), {
            ...{ isWhole: true, reviewerDecision: "accept", reviewerReason: null },
          }),
        ],
      }),
    ];
    draw();

    await opened(/^s-1 · 王小明 #4821/);
    expect(within(open()).getByTestId("leader-ruling-reviewer")).toHaveTextContent(
      isZh ? /^審核員：陳怡$/ : /^Reviewer: 陳怡$/,
    );
    expect(open()).toHaveTextContent(
      isZh ? "審核員理由：第三個不是實體" : "Reviewer's reason: 第三個不是實體",
    );
    expect(choice("b")).toHaveTextContent(isZh ? "不標這一項" : "Don't mark this item");
    const said = open().textContent;
    expect(said.split("王小明")).toHaveLength(2);
    expect(said.split("陳怡")).toHaveLength(2);
    expect(card()).not.toHaveTextContent(isZh ? "負責人裁定（" : "Leader adjudication (");

    await userEvent.click(title(/^s-1 · 王小明 #0932/));
    const [undecided, approved] = await opened(/#0932/);
    expect(undecided).toHaveTextContent(
      isZh ? "審核員理由：未填寫理由" : "Reviewer's reason: No reason given",
    );
    expect(
      within(approved ?? document.body).queryByTestId("ws-arbitration-reviewer-reason"),
    ).toBeNull();
  });

  it("the page bar counts units and not items", async () => {
    backend.units = Array.from({ length: 43 }, (_, index) => leaderUnit({ n: index + 1 }));
    draw();
    await opened(/^s-1 /);

    const bar = screen.getByRole("navigation");
    expect(bar).toHaveTextContent(
      isZh ? "共 43 個審核單位 · 第 1 / 3 頁" : "43 review units · Page 1 / 3",
    );
    expect(within(bar).getByRole("option", { name: isZh ? "20 / 頁" : "20 / page" })).toBeTruthy();
  });

  it("his own annotation comes first: how many of what, and nothing of either side", async () => {
    backend.owed = new Set([1]);
    draw();
    await opened(/^s-2/);
    await userEvent.click(title(/^s-1/));

    const line = await within(open()).findByTestId("leader-ruling-hidden");
    expect(line).toHaveTextContent(
      isZh ? "實體辨識 · 2 項，送出後顯示" : "實體辨識 · 2 items, shown after you submit",
    );
    const confirm = within(open()).getByTestId("leader-ruling-confirm");
    expect(confirm).toHaveAttribute("aria-disabled", "true");
    expect(confirm).toHaveAccessibleDescription(
      isZh
        ? "先送出自己的標記，才能裁定這一筆"
        : "Submit your own annotation before ruling on this item",
    );
    expect(within(open()).getByTestId("ws-question-card")).toBeVisible();
    expect(within(open()).queryByTestId("ws-arbitration-item")).toBeNull();
  });
});

describe("這一塊在不在", () => {
  it("without an arbiter it is there with nothing to rule on", async () => {
    backend.units = [];
    draw();

    expect(await screen.findByRole("heading", { name: /0 項待裁定/ })).toBeVisible();
    expect(await screen.findByTestId("leader-ruling-subtitle")).toBeVisible();
    expect(screen.queryByTestId("leader-ruling-open")).toBeNull();
  });

  it("with somebody who can rule on everything it is not", async () => {
    backend.units = [];
    backend.opening = "none";
    draw();

    await waitFor(() => {
      expect(screen.queryByTestId("leader-ruling-card")).toBeNull();
    });
  });
});

describe("一次只打開一個", () => {
  it("the first one he can open is open, and nothing of the others is read", async () => {
    backend.owed = new Set([1]);
    draw();
    await opened(/^s-2/);

    expect(backend.count("unit")).toBe(1);
    expect(backend.count("unit", unitIdOf(2))).toBe(1);
    expect(screen.getAllByTestId("leader-ruling-closed")).toHaveLength(2);
    expect(title(/^s-1 .*2 項待裁定$/)).toBeVisible();
  });

  it("another one closes it; what he chose and wrote is still there, and the line says how much", async () => {
    draw();
    await opened(/^s-1/);
    await userEvent.click(choice("a"));
    await userEvent.type(reason(), "範圍對");
    await userEvent.click(title(/^s-2/));
    await opened(/^s-2/);

    expect(title(/^s-1 .*已選 1 項.*2 項待裁定$/)).toBeVisible();
    expect(screen.getAllByTestId("leader-ruling-open")).toHaveLength(1);
    await userEvent.click(title(/^s-1/));
    await opened(/^s-1/);
    expect(choice("a")).toHaveAttribute("aria-pressed", "true");
    expect(reason()).toHaveValue("範圍對");
    // It was let go of, so it was read again.
    expect(backend.count("unit", unitIdOf(1))).toBe(2);
  });

  it("he may close it, and reading the list again opens none", async () => {
    draw();
    await opened(/^s-1/);
    await userEvent.click(openTitle());

    expect(screen.queryByTestId("leader-ruling-open")).toBeNull();
    expect(title(/^s-1/)).toHaveFocus();
  });

  it("coming back opens the one he had open", async () => {
    const { unmount } = draw();
    await opened(/^s-1/);
    await userEvent.click(title(/^s-3/));
    await opened(/^s-3/);
    unmount();
    draw();

    await opened(/^s-3/);
  });

  it("when each waits for his own annotation none opens by itself", async () => {
    backend.owed = new Set([1, 2, 3]);
    draw();

    await waitFor(() => {
      expect(screen.getAllByTestId("leader-ruling-closed")).toHaveLength(3);
    });
    expect(backend.count("unit")).toBe(0);
  });
});

describe("題目的框", () => {
  it("scrolls by the keyboard only when there is more than it shows", async () => {
    const height = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    backend.units = [leaderUnit({ n: 1, fields: [input("text", "很長的題目。".repeat(200))] })];
    draw();
    await opened(/^s-1/);

    const frame = within(open()).getByRole("region", { name: "題目" });
    expect(frame).toHaveAttribute("tabindex", "0");
    height.mockRestore();
  });

  it("is no stop when all of it is seen", async () => {
    draw();
    await opened(/^s-1/);

    expect(within(open()).getByTestId("leader-ruling-question")).not.toHaveAttribute("tabindex");
  });
});

describe("清單變短時停得住", () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => leaderUnit({ n: index + 1 }));

  it("the page he was on is gone: the last one there is, with its first unit open", async () => {
    backend.units = many(41);
    const { unmount } = draw({ url: "/x?ap_ruling_page=3" });
    await opened(/^s-41/);
    unmount();
    backend.units = many(40);
    draw({ url: "/x?ap_ruling_page=3" });

    await opened(/^s-21/);
    expect(at).toBe("?ap_ruling_page=2");
  });

  it("another page opens its first unit, and the focus stays on the page bar", async () => {
    backend.units = many(41);
    draw();
    await opened(/^s-1 /);
    await userEvent.click(screen.getByRole("button", { name: "2" }));

    await opened(/^s-21/);
    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
  });
});

describe("讀不到", () => {
  it("the list: it says so, never that nothing waits, and is read again by itself", async () => {
    backend.trouble.set("rulings", "broken");
    draw();
    const retry = await screen.findByRole("button", { name: "重試" });

    expect(card()).not.toHaveTextContent("0 項待裁定");
    backend.trouble.clear();
    await userEvent.click(retry);
    await opened(/^s-1/);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("one unit: only that one says so, and the others can be opened", async () => {
    backend.trouble.set(unitIdOf(1), "broken");
    draw();
    const retry = await within(await screen.findByTestId("leader-ruling-open")).findByRole(
      "button",
      { name: "重試" },
    );
    await userEvent.click(title(/^s-2/));
    await opened(/^s-2/);
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(title(/^s-1/));
    backend.trouble.clear();
    await userEvent.click(await within(open()).findByRole("button", { name: "重試" }));

    await opened(/^s-1/);
    expect(retry).not.toBeInTheDocument();
  });

  it("one that is not his any more: no error, but the list is read again and it leaves", async () => {
    backend.trouble.set(unitIdOf(1), "notFound");
    const release = backend.hold(({ part }) => part === "rulings" && backend.count(part) > 1);
    draw();
    await waitFor(() => {
      expect(backend.count("rulings")).toBe(2);
    });

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("這個審核單位載入失敗")).toBeNull();
    // Both could be: the list still has it.
    release();
    expect(await screen.findByText("這個審核單位載入失敗")).toBeInTheDocument();
  });

  it("the role is gone: the page finds out", async () => {
    const onAccessLoss = vi.fn();
    backend.access = "notFound";
    draw({ onAccessLoss });

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalledOnce();
    });
  });
});
