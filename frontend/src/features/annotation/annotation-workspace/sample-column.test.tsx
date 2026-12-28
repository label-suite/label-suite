/**
 * The left column (spec 04-02 §左欄; annotation-workspace-open ui-design §左欄,
 * §畫面狀態): his own items under a fixed title, one Tab stop for all of them,
 * the current row in sight, and pages added at both ends without a jump.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { SampleColumn } from "./sample-column";
import { idOf, rowOf } from "./workspace-fixtures.test-helper";
import type { QueueRows, QueueState } from "./workspace-model";

/** Rows `from` to `to`, whose numbers are their places. */
function rowsOf(from: number, to: number, overrides: Partial<QueueRows> = {}): QueueRows {
  return {
    kind: "rows",
    rows: Array.from({ length: to - from + 1 }, (_, index) => rowOf(from + index, from + index)),
    reading: { before: false, after: false },
    reach: vi.fn(),
    ...overrides,
  };
}

interface Shown {
  queue: QueueState;
  current?: number;
  itemCount?: number | null;
}

/** Renders the column; a pick moves the current row, as the page does. */
function renderColumn(first: Shown) {
  const onPick = vi.fn();
  let show: (next: Shown) => void = () => undefined;
  function Host() {
    const [shown, setShown] = useState(first);
    show = setShown;
    const { queue, current = 1, itemCount = 10 } = shown;
    return (
      <MemoryRouter>
        <SampleColumn
          queue={queue}
          itemCount={itemCount}
          current={idOf(current)}
          hrefOf={(id) => `/w?sample_id=${id}`}
          onPick={(id) => {
            onPick(id);
            setShown((now) => ({ ...now, current: Number(id.slice(-12)) }));
          }}
        />
        <button type="button">題目</button>
      </MemoryRouter>
    );
  }
  render(<Host />);
  return {
    onPick,
    show: (next: Shown) => {
      act(() => {
        show(next);
      });
    },
  };
}

/** The link of the row at a place. */
function row(position: number): HTMLElement {
  return screen.getByRole("link", { name: new RegExp(`^${String(position)} ?CANARY`) });
}

describe("標題與筆數", () => {
  it("[04-02-S07] 左欄標題不帶回合: exactly 「標記清單」, a region of that name, and his own count", () => {
    renderColumn({ queue: rowsOf(1, 3), itemCount: 1248 });

    const column = screen.getByRole("navigation", { name: "標記清單" });
    expect(within(column).getByRole("heading", { level: 2 }).textContent).toBe("標記清單");
    expect(within(column).getByTestId("ws-sample-count").textContent).toBe("1,248 筆");
    expect(column).not.toHaveTextContent(/試標|R\d/);
  });

  it("is one item in English when there is one", async () => {
    await changeInterfaceLanguage("en");
    renderColumn({ queue: rowsOf(1, 1), itemCount: 1 });

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Samples");
    expect(screen.getByTestId("ws-sample-count")).toHaveTextContent("1 item");
  });

  it("has no number while the frame is not there", () => {
    renderColumn({ queue: { kind: "loading" }, itemCount: null });

    expect(screen.queryByTestId("ws-sample-count")).toBeNull();
    expect(screen.getByRole("navigation")).not.toHaveTextContent(/\d/);
  });
});

describe("載入中與失敗", () => {
  it("shows eight placeholder rows, hidden from a screen reader, and no list", () => {
    renderColumn({ queue: { kind: "loading" } });

    expect(screen.getAllByTestId("ws-sample-skeleton")).toHaveLength(8);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("失敗與重試: says so in the column, keeps the count, and reads again on 「重試」", async () => {
    const retry = vi.fn();
    const { show } = renderColumn({ queue: { kind: "failed", retry, retrying: false } });

    expect(screen.getByRole("alert")).toHaveTextContent("清單載入失敗");
    expect(screen.getByTestId("ws-sample-count")).toHaveTextContent("10 筆");
    await userEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);

    show({ queue: { kind: "failed", retry, retrying: true } });
    await userEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("shows three placeholder rows at the end that is being read", () => {
    renderColumn({
      queue: rowsOf(51, 100, { reading: { before: true, after: false } }),
      current: 60,
    });

    const list = screen.getByTestId("ws-sample-list");
    expect(screen.getAllByTestId("ws-sample-skeleton")).toHaveLength(3);
    expect(list.firstElementChild).toContainElement(
      screen.getAllByTestId("ws-sample-skeleton")[0] ?? null,
    );
    expect(screen.getAllByRole("link")).toHaveLength(50);
  });
});

describe("列的順序與目前那一列", () => {
  it("lists the rows in the order given, numbered, with one current row", () => {
    renderColumn({ queue: rowsOf(1, 5), current: 2 });

    expect(screen.getAllByTestId("ws-sample-position").map((mark) => mark.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    expect(row(2)).toHaveAttribute("aria-current", "true");
    expect(document.querySelectorAll("[aria-current]")).toHaveLength(1);
  });
});

describe("很長的清單可以用鍵盤", () => {
  it("is one stop of the Tab key, at the current row", async () => {
    renderColumn({ queue: rowsOf(1, 50), current: 7 });

    await userEvent.tab();
    expect(row(7)).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "題目" })).toHaveFocus();
  });

  it("moves only the focus with the arrow keys, Home and End; Enter moves to the item", async () => {
    const { onPick } = renderColumn({ queue: rowsOf(1, 50), current: 7 });
    await userEvent.tab();

    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(row(9)).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(row(8)).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(row(50)).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(row(50)).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(row(1)).toHaveFocus();
    expect(onPick).not.toHaveBeenCalled();
    expect(row(7)).toHaveAttribute("aria-current", "true");

    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledExactlyOnceWith(idOf(2));
    expect(row(2)).toHaveFocus();
    expect(row(2)).toHaveAttribute("aria-current", "true");
  });

  it("asks for the next page when the focus is on the last row, and leaves Alt with an arrow alone", () => {
    const queue = rowsOf(1, 50);
    renderColumn({ queue, current: 7 });
    row(7).focus();
    fireEvent.keyDown(row(7), { key: "ArrowDown", altKey: true });
    expect(row(7)).toHaveFocus();

    fireEvent.keyDown(row(7), { key: "End" });
    expect(queue.reach).toHaveBeenCalledWith("after");
  });

  it("has a stop at the first row when the current one is not among the rows", async () => {
    renderColumn({ queue: rowsOf(1, 5), current: 99 });

    await userEvent.tab();
    expect(row(1)).toHaveFocus();
  });

  it("takes the focus along when the item changes while the focus is on a row, and only then", async () => {
    const { show } = renderColumn({ queue: rowsOf(1, 50), current: 7 });
    show({ queue: rowsOf(1, 50), current: 8 });
    expect(document.body).toHaveFocus();

    await userEvent.tab();
    show({ queue: rowsOf(1, 50), current: 9 });
    expect(row(9)).toHaveFocus();
  });
});

describe("捲動", () => {
  const ROW = 60;

  /** Gives the list and its rows a size: every child is 60px high, the window 300px. */
  function withLayout(): HTMLElement {
    const list = screen.getByTestId("ws-sample-list");
    const childrenOf = () => [...list.querySelectorAll("li")];
    Object.defineProperty(list, "clientHeight", { configurable: true, get: () => 300 });
    Object.defineProperty(list, "scrollHeight", {
      configurable: true,
      get: () => childrenOf().length * ROW,
    });
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const item = this.closest("li");
      return item === null ? 0 : childrenOf().indexOf(item) * ROW;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(ROW);
    return list;
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("brings the current row into sight when the item changes, and does not move when it is", () => {
    const { show } = renderColumn({ queue: rowsOf(1, 50), current: 1 });
    const list = withLayout();

    show({ queue: rowsOf(1, 50), current: 20 });
    expect(list.scrollTop).toBe(20 * ROW - 300);
    show({ queue: rowsOf(1, 50), current: 18 });
    expect(list.scrollTop).toBe(20 * ROW - 300);
    show({ queue: rowsOf(1, 50), current: 3 });
    expect(list.scrollTop).toBe(2 * ROW);
  });

  it("往上補一頁時畫面不跳: the row in sight stays where it is, with the placeholders and without", () => {
    const { show } = renderColumn({ queue: rowsOf(51, 100), current: 55, itemCount: 200 });
    const list = withLayout();
    list.scrollTop = 10;

    show({
      queue: rowsOf(51, 100, { reading: { before: true, after: false } }),
      current: 55,
      itemCount: 200,
    });
    expect(list.scrollTop).toBe(10 + 3 * ROW);
    show({ queue: rowsOf(1, 100), current: 55, itemCount: 200 });
    expect(list.scrollTop).toBe(10 + 50 * ROW);
  });

  it("asks for the page at the end it is scrolled to, and for none in the middle", () => {
    const queue = rowsOf(51, 100);
    renderColumn({ queue, current: 75, itemCount: 200 });
    const list = withLayout();

    list.scrollTop = 1500;
    fireEvent.scroll(list);
    expect(queue.reach).not.toHaveBeenCalled();
    list.scrollTop = 0;
    fireEvent.scroll(list);
    expect(queue.reach).toHaveBeenLastCalledWith("before");
    list.scrollTop = 50 * ROW - 300;
    fireEvent.scroll(list);
    expect(queue.reach).toHaveBeenLastCalledWith("after");
  });
});

it("[04-02-S242] 標記員視角不分組: no group, and every item with its own summary", () => {
  renderColumn({ queue: rowsOf(1, 3) });

  expect(screen.queryByRole("group")).toBeNull();
  expect(screen.queryByTestId("ws-unit-group")).toBeNull();
  expect(screen.getAllByTestId("ws-sample-summary").map(({ textContent }) => textContent)).toEqual([
    "CANARY-摘要 1",
    "CANARY-摘要 2",
    "CANARY-摘要 3",
  ]);
});
