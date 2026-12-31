/**
 * 「標記進度」 through the real router and shell (leader-rulings specs
 * leader-dispute-blocks, task-detail). MSW drives the screens only; who may read
 * the two blocks is the backend's.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pruneUnsavedLeaderRulings } from "@/features/annotation";
import {
  ENTITY,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  dispute,
  sideWith,
} from "@/features/annotation/annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import {
  leaderBackend,
  leaderUnit,
  poolRow,
  removed,
  type LeaderBackend,
  type LeaderTrouble,
} from "@/features/annotation/leader-rulings/leader-fixtures.test-helper";
import {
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

const PROGRESS_URL = `${DETAIL_URL}&tab=annotation-progress`;
const POOL_URL = `${PROGRESS_URL}#final-exception-pool`;
const RUNNING = { status: "dry_run_in_progress", currentRoundNo: 1 } as const;
const NOT_OPEN = "這個分頁尚未開放，其他分頁可以照常使用。";
const LINE = "每位成員的進度之後開放，這裡先處理裁定與例外。";

let backend: LeaderBackend;
beforeEach(() => {
  backend = leaderBackend();
  server.use(...backend.handlers);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  act(() => {
    pruneUnsavedLeaderRulings([]);
  });
});

/** Opens the tab as a project leader; returns how often the task was read. */
async function openProgress(): Promise<() => number> {
  const reads = answerTask(taskData(RUNNING));
  openAt(PROGRESS_URL);
  await screen.findByTestId("leader-ruling-card");
  return reads;
}
/** Chooses for each item of the open unit, in order. */
async function chooseAll(which: readonly ("a" | "b" | "reject")[]): Promise<void> {
  await screen.findAllByTestId("ws-arbitration-item");
  for (const [item, each] of which.entries()) {
    const button = screen.getAllByTestId(`ws-arbitration-choose-${each}`)[item];
    if (button === undefined) throw new Error("no such choice");
    await userEvent.click(button);
  }
}
/** The two blocks, in the order they stand in. */
function blocks(): [HTMLElement, HTMLElement] {
  const [rulings, pool] = screen.getAllByTestId(/^(leader-ruling|final-exception)-card$/);
  if (rulings === undefined || pool === undefined) throw new Error("a block is not there");
  return [rulings, pool];
}

describe("標記進度依角色打開", () => {
  it.each([[["project_leader"]], [["project_leader", "reviewer"]]] as const)(
    "%s: it has its content",
    async (roles) => {
      answerTask(taskData({ ...RUNNING, roles: [...roles] }));
      openAt(PROGRESS_URL);

      expect(await screen.findByText(LINE)).toBeInTheDocument();
      expect(screen.queryByText(NOT_OPEN)).toBeNull();
    },
  );

  it("only a reviewer: it is not open yet", async () => {
    answerTask(taskData({ ...RUNNING, roles: ["reviewer"] }));
    openAt(PROGRESS_URL);

    expect(await screen.findByText(NOT_OPEN)).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(currentUrl()).toBe(PROGRESS_URL);
  });
});

describe("[03-03-S292] 只有負責人看得到例外池", () => {
  it.each([
    ["zh-TW", "審核員無權限檢視最終例外池，已導回概覽。"],
    ["en", "Reviewers cannot access the final exception pool. Redirected to overview."],
  ] as const)(
    "%s: a reviewer who opens its address is sent to the overview and told so",
    async (language, notice) => {
      await changeInterfaceLanguage(language);
      answerTask(taskData({ ...RUNNING, roles: ["reviewer"] }));
      openAt(POOL_URL);

      expect(await screen.findByText(notice)).toBeInTheDocument();
      await waitFor(() => {
        expect(currentUrl()).toBe(DETAIL_URL);
      });
      expect(currentRouter().state.location.hash).toBe("");
      expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeInTheDocument();
    },
  );

  it("a project leader stays there, also when the address has to be tidied", async () => {
    answerTask(taskData(RUNNING));
    openAt(`${PROGRESS_URL}&ap_stage=nope#final-exception-pool`);

    expect(await screen.findByText(LINE)).toBeInTheDocument();
    await waitFor(() => {
      expect(currentUrl()).toBe(PROGRESS_URL);
    });
    expect(currentRouter().state.location.hash).toBe("#final-exception-pool");
  });
});

describe.each([
  ["zh-TW", true],
  ["en", false],
] as const)("%s", (language, isZh) => {
  beforeEach(async () => {
    await changeInterfaceLanguage(language);
  });

  it("[03-03-S400] 自己沒送出就不能裁定或處置例外", async () => {
    const single = { ...SINGLE, name: isZh ? "單一標籤" : "Single Label" };
    const entity = { ...ENTITY, name: isZh ? "實體辨識" : "Entity Recognition" };
    const side = (label: string) => sideWith({ paths: [[label]] });
    backend.outputTypes = [entity, single];
    backend.units = [
      leaderUnit({
        n: 1,
        items: [
          ...[removed("心房"), removed("淤滯")],
          dispute(SINGLE, side("positive"), side("negative"), { isWhole: true }),
        ],
      }),
    ];
    backend.owed = new Set([1]);
    backend.pool = [poolRow(1, { reason: null, isBlocked: true })];
    await openProgress();
    await userEvent.click(await screen.findByRole("button", { name: /^s-1 · 王小明/ }));

    const unit = screen.getByTestId("leader-ruling-open");
    const lines = await within(unit).findAllByTestId("leader-ruling-hidden");
    expect(lines.map(({ textContent }) => textContent)).toEqual(
      isZh
        ? ["實體辨識 · 2 項，送出後顯示", "單一標籤 · 1 項，送出後顯示"]
        : [
            "Entity Recognition · 2 items, shown after you submit",
            "Single Label · 1 item, shown after you submit",
          ],
    );
    expect(within(unit).getByTestId("ws-question-card")).toBeVisible();
    expect(within(unit).getByTestId("leader-ruling-own-first")).toHaveTextContent(
      isZh
        ? "先送出自己的標記，才能裁定這一筆"
        : "Submit your own annotation before ruling on this item",
    );
    const pool = screen.getByTestId("final-exception-card");
    expect(pool).toHaveTextContent(isZh ? "送出後顯示" : "Shown after you submit");
    expect(pool).toHaveTextContent(
      isZh
        ? "先送出自己的標記，才能處置這一筆"
        : "Submit your own annotation before handling this item",
    );
    expect(screen.getByRole("heading", { level: 2, name: isZh ? /3 項待裁定/ : /3 awaiting/ }));
    expect(screen.getByRole("heading", { level: 2, name: isZh ? /1 項待處置/ : /1 pending/ }));
  });

  it("[03-03-S519] 負責人裁定與最終例外池各自分頁: (1) more than one page", async () => {
    backend.units = Array.from({ length: 43 }, (_, index) =>
      leaderUnit({
        n: index + 1,
        items: index < 17 ? [removed("心房"), removed("淤滯")] : [removed("心房")],
      }),
    );
    backend.pool = Array.from({ length: 57 }, (_, index) => poolRow(index + 1));
    await openProgress();
    const [rulings, pool] = blocks();
    const rulingsTitle = isZh
      ? "負責人裁定 · 60 項待裁定"
      : "Leader adjudication · 60 awaiting a ruling";
    const poolTitle = isZh ? "最終例外池 · 57 項待處置" : "Final exception pool · 57 pending";
    const units = () => within(rulings).getAllByRole("button", { name: /^s-\d+ · 王小明/ });
    const titles = () =>
      screen.getAllByRole("heading", { level: 2 }).map(({ textContent }) => textContent);
    await waitFor(() => {
      expect(units()).toHaveLength(20);
    });
    await within(pool).findAllByTestId("fep-row");

    expect(titles()).toEqual([rulingsTitle, poolTitle]);
    expect(within(rulings).getByRole("navigation")).toHaveTextContent(
      isZh ? "共 43 個審核單位" : "43 review units",
    );
    expect(within(pool).getByRole("navigation")).toHaveTextContent(isZh ? "共 57 項" : "57 items");
    for (const block of [rulings, pool])
      expect(
        within(block)
          .getAllByRole("option")
          .map(({ textContent }) => textContent),
      ).toEqual([20, 50, 100].map((size) => `${String(size)} / ${isZh ? "頁" : "page"}`));
    await userEvent.click(within(rulings).getByRole("button", { name: "2" }));
    await waitFor(() => {
      expect(units()[0]).toHaveAccessibleName(/^s-21 /);
    });
    expect(units()).toHaveLength(20);
    expect(titles()).toEqual([rulingsTitle, poolTitle]);
    expect(currentUrl()).toBe(`${PROGRESS_URL}&ap_ruling_page=2`);
    expect(within(pool).getAllByTestId("fep-row")[0]).toHaveTextContent("s-1");
  });

  it("[03-03-S519] 負責人裁定與最終例外池各自分頁: (2) everything on one page", async () => {
    backend.units = Array.from({ length: 20 }, (_, index) => leaderUnit({ n: index + 1 }));
    backend.pool = Array.from({ length: 20 }, (_, index) => poolRow(index + 1));
    await openProgress();

    expect(await screen.findAllByTestId("fep-row")).toHaveLength(20);
    for (const block of blocks()) expect(within(block).queryByRole("navigation")).toBeNull();
  });

  it("[03-03-S526] 裁定與例外池各自重試", async () => {
    backend.units = [leaderUnit({ n: 1 })];
    backend.pool = [poolRow(1)];
    backend.trouble.set("pool", "broken");
    const reads = await openProgress();
    const [rulings, pool] = blocks();
    await userEvent.click(await within(rulings).findByTestId("ws-arbitration-choose-a"));
    const retry = await within(pool).findByRole("button", { name: isZh ? "重試" : "Retry" });

    expect(within(rulings).queryByRole("alert")).toBeNull();
    expect(pool).not.toHaveTextContent(isZh ? "最終例外池已清空" : "Final exception pool is empty");
    backend.trouble.clear();
    const before = [reads(), backend.count("rulings"), backend.count("unit")];
    await userEvent.click(retry);
    expect(await within(pool).findByTestId("fep-row")).toBeVisible();
    expect([reads(), backend.count("rulings"), backend.count("unit")]).toEqual(before);
    expect(within(rulings).getByTestId("ws-arbitration-choose-a")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe.each([
  ["zh-TW", true],
  ["en", false],
] as const)("[03-03-S518] 確認裁定之後說明有沒有存, %s", (language, isZh) => {
  it.each<[string, LeaderTrouble | null, string, string]>([
    ["(1) it is stored", null, "已完成裁定：s-1 · 王小明", "Ruling recorded: s-1 · 王小明"],
    [
      "(2) an arbiter can rule on it now",
      "LEADER_RULING_NOT_OPEN",
      "現在有仲裁者可以裁定「s-1 · 王小明」，這次沒有存入。",
      "An arbiter can rule on s-1 · 王小明 now, so nothing was saved.",
    ],
    [
      "(3) the annotation was left out",
      "notFound",
      "s-1 · 王小明現在不用由你裁定了，剛才選的沒有存入。",
      "s-1 · 王小明 no longer needs your ruling, so your choices were not saved.",
    ],
  ])("%s", async (_name, why, zh, en) => {
    await changeInterfaceLanguage(language);
    backend.units = [leaderUnit({ n: 1, items: [removed("心房"), removed("淤滯")] })];
    const reads = await openProgress();
    const [rulings, pool] = blocks();
    await chooseAll(["a", "reject"]);
    if (why !== null) backend.drop(1, why);
    const before = reads();
    await userEvent.click(within(rulings).getByTestId("leader-ruling-confirm"));

    expect(await screen.findByText(isZh ? zh : en)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(rulings).queryByRole("button", { name: /^s-1/ })).toBeNull();
    });
    if (why === null) expect(await within(pool).findByTestId("fep-row")).toHaveTextContent("s-1");
    else expect(backend.pool).toHaveLength(0);
    expect(backend.ruled.size).toBe(why === null ? 1 : 0);
    // The round may have ended with it.
    await waitFor(() => {
      expect(reads()).toBeGreaterThan(before);
    });
  });
});

describe("送出的頁面已經不在", () => {
  const DONE = "已完成裁定：s-1 · 王小明";
  let release: () => void;
  beforeEach(async () => {
    backend.units = [leaderUnit({ n: 1 }), leaderUnit({ n: 2 })];
    await openProgress();
    await chooseAll(["a"]);
    release = backend.hold(({ part }) => part === "ruling");
    await userEvent.click(screen.getByTestId("leader-ruling-confirm"));
    await waitFor(() => {
      expect(backend.count("ruling")).toBe(1);
    });
  });
  const goTo = (path: string) => act(() => currentRouter().navigate(path));

  it("he went to 「概覽」: he is told there, and the list is the new one when he is back", async () => {
    await userEvent.click(screen.getByRole("tab", { name: "概覽" }));
    release();

    expect(await screen.findByText(DONE)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "標記進度" }));
    expect(await screen.findByRole("button", { name: /^s-2/, expanded: true })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^s-1/ })).toBeNull();
  });

  it("he went to another workspace tab and back: once, and nothing is stuck", async () => {
    await goTo("/dashboard/dashboard");
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await userEvent.click(screen.getByRole("tab", { name: `詳情 ${TASK_NAME}` }));
    await screen.findByTestId("leader-ruling-card");
    release();

    expect(await screen.findByText(DONE)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^s-2/, expanded: true })).toBeVisible();
    expect(await screen.findByTestId("leader-ruling-confirm")).not.toHaveAttribute("aria-busy");
  });

  it("nothing is left of him: nobody is told anything", async () => {
    await goTo("/dashboard/dashboard");
    act(() => {
      pruneUnsavedLeaderRulings([]);
    });
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(document.querySelector("[data-slot=toast]")).toBeNull();
  });
});

it("somebody was first while he is at 「概覽」: he is told of which unit", async () => {
  backend.units = [leaderUnit({ n: 1 }), leaderUnit({ n: 2 })];
  await openProgress();
  await chooseAll(["a"]);
  backend.trouble.set("ruling", "ARBITRATION_ALREADY_RULED");
  const release = backend.hold(({ part }) => part === "ruling");
  await userEvent.click(screen.getByTestId("leader-ruling-confirm"));
  await userEvent.click(screen.getByRole("tab", { name: "概覽" }));
  release();

  const words = "s-1 · 王小明：這個單位已經有人裁定，這次沒有送出。";
  expect(await screen.findByText(words)).toBeInTheDocument();
});

it("the two blocks are told apart: React has nothing to say of them", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  answerTask(taskData(RUNNING));
  openAt(PROGRESS_URL);
  await screen.findByText("最終例外池已清空");

  expect(said.mock.calls.filter(([words]) => String(words).includes("same key"))).toEqual([]);
  said.mockRestore();
});

it("用錨點打開: he comes to the pool once what is above it was read", async () => {
  const release = backend.hold(({ part }) => part === "rulings");
  answerTask(taskData(RUNNING));
  openAt(POOL_URL);
  expect(await screen.findByText("最終例外池已清空")).toBeVisible();
  expect(screen.getByRole("heading", { name: /^最終例外池/ })).not.toHaveFocus();
  release();

  await waitFor(() => {
    expect(screen.getByRole("heading", { name: /^最終例外池/ })).toHaveFocus();
  });
  expect(currentRouter().state.location.hash).toBe("#final-exception-pool");
});
