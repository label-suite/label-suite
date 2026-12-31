/**
 * The pool of final exceptions (spec 03-03 §最終例外池; leader-rulings ui-design
 * §最終例外池): what each row says, where it leads, and what is there when
 * nothing is left or nothing could be read.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { formatLocalDateTime } from "@/lib/date";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { peekListFocus, takeListFocus } from "@/lib/list-focus";
import { server } from "@/test/msw-server";

import { FinalExceptionCard } from "./final-exception-card";
import {
  TASK_ID,
  leaderBackend,
  person,
  poolRow,
  type LeaderBackend,
} from "./leader-fixtures.test-helper";

const LANGUAGES = ["zh-TW", "en"] as const;
let backend: LeaderBackend;
let at = "";
const scrolled = vi.fn();

beforeEach(() => {
  backend = leaderBackend();
  server.use(...backend.handlers);
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(async () => {
  scrolled.mockClear();
  await changeInterfaceLanguage("zh-TW");
});

function Address() {
  const { search, hash } = useLocation();
  at = `${search}${hash}`;
  return null;
}
function draw(url = "/x?task_id=T", onAccessLoss: () => void = () => undefined) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter useTransitions={false} initialEntries={[url]}>
        <Address />
        <FinalExceptionCard
          scope={{ taskId: TASK_ID, runType: "official_run" }}
          onAccessLoss={onAccessLoss}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const rows = () => screen.findAllByTestId("fep-row");
/** The last column's own link; the one under the sample is for a phone. */
const cellsOf = (row: HTMLElement | undefined) =>
  within(row ?? document.body)
    .getAllByRole("cell")
    .map((cell) => cell);
const many = (count: number) => Array.from({ length: count }, (_, index) => poolRow(index + 1));

describe.each(LANGUAGES)("%s", (language) => {
  const isZh = language === "zh-TW";
  beforeEach(async () => {
    await changeInterfaceLanguage(language);
  });

  it("[03-03-S287] 例外池為零仍顯示區塊", async () => {
    draw();

    expect(
      await screen.findByText(isZh ? "最終例外池已清空" : "Final exception pool is empty"),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {
        name: isZh ? "最終例外池 · 0 項待處置" : "Final exception pool · 0 pending",
      }),
    ).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("[03-03-S289] 例外池的空理由顯示佔位", async () => {
    backend.pool = [poolRow(1, { reason: "" })];
    draw();

    const [row] = await rows();
    expect(cellsOf(row)[4]).toHaveTextContent(
      isZh ? /^李雅婷 · 未填寫理由$/ : /^李雅婷 · No reason given$/,
    );
  });

  it("[03-03-S290] 負責人裁定的來源看得出來", async () => {
    backend.pool = [poolRow(1, { ruledAs: "leader_no_arbiter", arbiter: null, reason: "" })];
    draw();

    const [row] = await rows();
    expect(cellsOf(row)[4]?.textContent).toBe(
      isZh
        ? "負責人裁定（無指定仲裁者） · 未填寫理由"
        : "Leader adjudication (no arbiter designated) · No reason given",
    );
    expect(
      screen.getByRole("columnheader", {
        name: isZh ? "定案來源與理由" : "Decision source & reason",
      }),
    ).toBeInTheDocument();
  });

  it("[03-03-S387] 仲裁者都不能裁時的定案來源", async () => {
    const source = { ruledAs: "leader_arbiters_involved", arbiter: null } as const;
    backend.pool = [poolRow(1, source), poolRow(2, source)];
    draw();

    const words = isZh
      ? "負責人裁定（仲裁者都標記過或審過這個單位）"
      : "Leader adjudication (every arbiter annotated or reviewed this unit)";
    for (const row of await rows())
      expect(cellsOf(row)[4]?.textContent).toBe(`${words} · 兩邊的範圍都不對`);
    expect(document.body).not.toHaveTextContent(isZh ? "無指定仲裁者" : "no arbiter designated");
  });

  it("例外池逐筆欄位: every column, the people by name, and nothing of an account", async () => {
    backend.pool = [
      poolRow(1, { annotator: person("王小明", "4821") }),
      poolRow(2, { sampleId: "s-1", annotator: person("王小明", "0932") }),
    ];
    draw();

    const [first, second] = await rows();
    expect(screen.getAllByRole("columnheader").map(({ textContent }) => textContent)).toEqual(
      isZh
        ? [
            "樣本 ID",
            "標記員",
            "審核員",
            "爭議輸出類型",
            "定案來源與理由",
            "落入例外池時間",
            "操作",
          ]
        : [
            ...["Sample ID", "Annotator", "Reviewer", "Disputed output type"],
            ...["Decision source & reason", "Entered pool at", "Actions"],
          ],
    );
    expect(
      cellsOf(first)
        .slice(1, 6)
        .map(({ textContent }) => textContent),
    ).toEqual([
      ...["王小明 #4821", "陳怡", "實體辨識", "李雅婷 · 兩邊的範圍都不對"],
      formatLocalDateTime("2026-12-30T08:20:00.000Z"),
    ]);
    expect(cellsOf(second)[1]).toHaveTextContent("王小明 #0932");
    const note = isZh
      ? "裁定為「兩者皆非」且尚未收尾的爭議項，逐筆進入處置畫面決定最終結果。例外池清空前，回合不會結束，任務也無法標記完成。"
      : 'Disputed items ruled "Neither", still unresolved. Resolve each one to settle its final outcome; until the pool is empty the round does not end and the task cannot be marked complete.';
    expect(screen.getByText(note)).toBeVisible();
  });

  it("the way in leads to that very exception and is told apart by its name", async () => {
    backend.pool = [poolRow(1), poolRow(2)];
    draw();

    const [, second] = await rows();
    const [link] = within(cellsOf(second)[6] ?? document.body).getAllByRole("link");
    expect(link).toHaveTextContent(isZh ? "進入處置" : "Resolve");
    expect(link).toHaveAccessibleName(isZh ? "進入處置：s-2 · 王小明" : "Resolve: s-2 · 王小明");
    expect(link).toHaveAttribute(
      "href",
      `/annotation/annotation-workspace?task_id=${TASK_ID}&role=project_leader&run_type=official_run&exception_id=${poolRow(2).exceptionId}`,
    );
  });

  it("an item he still has to annotate: the row stays, without the reason and without a way in", async () => {
    backend.pool = [poolRow(1, { isBlocked: true, reason: null })];
    draw();

    const [row] = await rows();
    const cells = cellsOf(row);
    expect(cells[4]?.textContent).toBe(
      `李雅婷 · ${isZh ? "送出後顯示" : "Shown after you submit"}`,
    );
    const button = within(cells[6] ?? document.body).getByRole("button");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription(
      isZh
        ? "先送出自己的標記，才能處置這一筆"
        : "Submit your own annotation before handling this item",
    );
    expect(within(row ?? document.body).queryByRole("link")).toBeNull();
  });

  it("the page bar counts items, and is there only for more than one page", async () => {
    backend.pool = many(57);
    draw();

    await rows();
    const bar = screen.getByRole("navigation");
    expect(bar).toHaveTextContent(isZh ? "共 57 項 · 第 1 / 3 頁" : "57 items · Page 1 / 3");
    expect(
      within(bar)
        .getAllByRole("option")
        .map(({ textContent }) => textContent),
    ).toEqual([20, 50, 100].map((size) => `${String(size)} / ${isZh ? "頁" : "page"}`));
    await userEvent.click(within(bar).getByRole("button", { name: "3" }));
    await waitFor(() => {
      expect(screen.getAllByTestId("fep-row")).toHaveLength(17);
    });
    expect(at).toBe("?task_id=T&ap_pool_page=3");
  });
});

it("everything on one page has no page bar", async () => {
  backend.pool = many(20);
  draw();

  expect(await rows()).toHaveLength(20);
  expect(screen.queryByRole("navigation")).toBeNull();
});

it("a list that has become shorter leads to the last page there is", async () => {
  backend.pool = many(21);
  draw("/x?task_id=T&ap_pool_page=3");

  expect(await rows()).toHaveLength(1);
  expect(at).toBe("?task_id=T&ap_pool_page=2");
});

describe("讀不到", () => {
  it("says so, never that it is empty, and is read again by itself", async () => {
    backend.pool = [poolRow(1)];
    backend.trouble.set("pool", "broken");
    draw();

    const retry = await screen.findByRole("button", { name: "重試" });
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByText("最終例外池已清空")).toBeNull();
    backend.trouble.clear();
    await userEvent.click(retry);
    expect(await rows()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
  });

  it("another page that cannot be read leaves the page bar and can be tried again", async () => {
    backend.pool = many(25);
    draw();
    await rows();
    backend.trouble.set("pool", "offline");
    await userEvent.click(screen.getByRole("button", { name: "2" }));

    const retry = await screen.findByRole("button", { name: "重試" });
    expect(screen.getByRole("navigation")).toBeVisible();
    backend.trouble.clear();
    await userEvent.click(retry);
    await waitFor(() => {
      expect(screen.getAllByTestId("fep-row")).toHaveLength(5);
    });
  });

  it.each(["denied", "notFound"] as const)("%s: the page finds out about the task", async (why) => {
    const onAccessLoss = vi.fn();
    backend.trouble.set("pool", why);
    draw(undefined, onAccessLoss);

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalledOnce();
    });
  });
});

it("the way in asks for the focus where it leads, and not when it is opened beside this page", async () => {
  backend.pool = [poolRow(1)];
  draw();
  await rows();
  const [link] = screen.getAllByTestId("fep-resolve-link");
  if (link === undefined) throw new Error("there is no way in");
  fireEvent.click(link, { ctrlKey: true });
  expect(peekListFocus("annotation-workspace")).toBeNull();
  await userEvent.click(link);

  expect(takeListFocus("annotation-workspace")).toBe("page");
});

describe("用錨點打開", () => {
  const HASH = "#final-exception-pool";

  it("goes to the block once it was read, and tidying the address keeps the place", async () => {
    backend.pool = [poolRow(1)];
    const release = backend.hold(({ part }) => part === "pool");
    draw(`/x?task_id=T&ap_pool_page=1${HASH}`);
    const heading = screen.getByRole("heading");
    expect(heading).not.toHaveFocus();
    release();

    await rows();
    expect(heading).toHaveFocus();
    expect(scrolled).toHaveBeenCalledOnce();
    expect(at).toBe(`?task_id=T${HASH}`);
  });

  it("reading again afterwards moves nobody", async () => {
    backend.pool = many(25);
    draw(`/x?task_id=T${HASH}`);
    await rows();
    await userEvent.click(screen.getByRole("button", { name: "2" }));
    await waitFor(() => {
      expect(screen.getAllByTestId("fep-row")).toHaveLength(5);
    });

    expect(scrolled).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
  });
});

it("an output type that is new since is asked for again, and never shown by its key", async () => {
  backend.pool = [...many(20), poolRow(21, { outputType: "brand_new" })];
  draw();
  await rows();
  backend.outputTypes = [
    ...backend.outputTypes,
    ...backend.outputTypes.map((each) => ({ ...each, key: "brand_new", name: "新的類型" })),
  ];
  await userEvent.click(screen.getByRole("button", { name: "2" }));

  expect(await screen.findByText("新的類型")).toBeInTheDocument();
  expect(backend.count("frame")).toBe(2);
});
