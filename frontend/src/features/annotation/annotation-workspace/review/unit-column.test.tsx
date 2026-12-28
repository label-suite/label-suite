/** The reviewer's left column (spec 04-02 §審核員視角的左欄; review-workspace 「左欄依資料分組」). */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReviewWorkspaceUnitData } from "@/api/generated/label-suite.schemas";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { UnitColumn, type UnitColumnProps } from "./unit-column";
import { unitIdOf } from "./review-unit-data.test-helper";
import type { UnitRows } from "./review-model";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** Row `n` of a column in which every item has `per` units. */
function rowOf(
  n: number,
  per = 3,
  more: Partial<Omit<ReviewWorkspaceUnitData, "sample">> & {
    sample?: Partial<ReviewWorkspaceUnitData["sample"]>;
  } = {},
): ReviewWorkspaceUnitData {
  const item = Math.ceil(n / per);
  return {
    unitId: unitIdOf(n),
    position: n,
    annotator: { annotatorId: `m-${String(n)}`, name: `標記員${String(n)}`, code: null },
    state: "pending",
    blocked: false,
    ...more,
    sample: {
      datasetItemId: `item-${String(item)}`,
      sampleId: `s-${String(item)}`,
      unitCount: per,
      summary: `CANARY-摘要 ${String(item)}`,
      turnCount: null,
      speakerCount: null,
      ...more.sample,
    },
  };
}
const rowsOf = (from: number, to: number, per = 3) =>
  Array.from({ length: to - from + 1 }, (_, index) => rowOf(from + index, per));

function queueOf(rows: ReviewWorkspaceUnitData[], more: Partial<UnitRows> = {}): UnitRows {
  return {
    kind: "rows",
    rows,
    reading: { before: false, after: false },
    reach: vi.fn(),
    ...more,
  };
}

function show(queue: UnitColumnProps["queue"], current = unitIdOf(1), unitCount = 15) {
  const onPick = vi.fn();
  let change: (next: UnitColumnProps["queue"]) => void = () => undefined;
  function Host() {
    const [at, setAt] = useState(current);
    const [shown, setShown] = useState(queue);
    change = setShown;
    return (
      <>
        <UnitColumn
          queue={shown}
          unitCount={unitCount}
          current={at}
          onPick={(unitId) => {
            onPick(unitId);
            setAt(unitId);
          }}
        />
        <button type="button">題目</button>
      </>
    );
  }
  render(<Host />);
  return {
    onPick,
    change: (next: UnitColumnProps["queue"]) => {
      act(() => {
        change(next);
      });
    },
  };
}

const groups = () => screen.getAllByTestId("ws-unit-group");
const group = (index: number) => {
  const found = groups()[index];
  if (found === undefined) throw new Error(`no group ${String(index)}`);
  return found;
};
const row = (n: number) =>
  screen.getByRole("button", { name: new RegExp(`標記員${String(n)}(?!\\d)`) });

describe("分組", () => {
  it("[04-02-S237] 左欄依資料分組: five groups of three, each named with its item and its people", () => {
    show(queueOf(rowsOf(1, 15)));

    expect(groups()).toHaveLength(5);
    for (const [index, each] of groups().entries()) {
      expect(within(each).getAllByRole("button")).toHaveLength(3);
      expect(each).toHaveAccessibleName(`樣本 s-${String(index + 1)}，3 位標記員`);
    }
    expect(screen.getByRole("navigation", { name: "標記清單" })).toHaveTextContent("15 筆");
  });

  it("[04-02-S238] 摘要只出現一次: in the header and in none of the rows", () => {
    show(queueOf(rowsOf(1, 6)));

    expect(within(group(0)).getAllByText("CANARY-摘要 1")).toHaveLength(1);
    for (const each of within(group(0)).getAllByRole("button")) {
      expect(each).not.toHaveTextContent("CANARY");
      expect(each).not.toHaveTextContent("s-1");
    }
  });

  it.each([
    ["(1) the place in the list", "3"],
    ["(2) the first 200 characters of the id", `${"長".repeat(200)}…`],
  ])("[04-02-S239] 表頭帶人數: %s", (_what, sampleId) => {
    show(queueOf([rowOf(1, 3, { sample: { sampleId, summary: null } }), rowOf(2), rowOf(3)]));

    const id = within(group(0)).getByTestId("ws-unit-group-id");
    expect(id).toHaveAttribute("title", sampleId);
    expect(id).toHaveClass("truncate");
    expect(within(group(0)).getByTestId("ws-unit-group-count")).toHaveTextContent(/^3 位標記員$/);
    expect(group(0)).not.toHaveTextContent(/沒送出|未送出|還有/);
    // Without a summary the item's own name stands in for it.
    expect(within(group(0)).getByTestId("ws-unit-group-summary")).toHaveTextContent(sampleId);
  });

  it("the count is the item's own and one annotator is one in English", async () => {
    await changeInterfaceLanguage("en");
    show(queueOf([rowOf(1, 1)]));

    expect(group(0)).toHaveAccessibleName("Sample s-1, 1 annotator");
  });

  it("a dialogue says how many turns and speakers it has", () => {
    show(queueOf([rowOf(1, 1, { sample: { turnCount: 12, speakerCount: 2 } })]));

    expect(
      within(group(0))
        .getAllByTestId("ws-sample-tag")
        .map(({ textContent }) => textContent),
    ).toEqual(["12 則發言", "2 位發言者"]);
  });
});

describe("一列", () => {
  it("[04-02-S241] 選取標在兩個層級", () => {
    show(queueOf(rowsOf(1, 6)), unitIdOf(4));

    expect(row(4)).toHaveAttribute("aria-current", "true");
    expect(group(1)).toHaveAttribute("aria-current", "true");
    expect(screen.getAllByRole("button", { current: true })).toHaveLength(1);
    expect(group(0)).not.toHaveAttribute("aria-current");
    expect(group(1)).toHaveClass("shadow-[inset_3px_0_0_var(--ring)]");
  });

  it("two of one name have their codes, a deleted account has only that, and nothing is cut but the name", () => {
    const named = (n: number, name: string | null, code: string | null) =>
      rowOf(n, 3, { annotator: { annotatorId: `m-${String(n)}`, name, code } });
    show(
      queueOf([
        named(1, "王小明", "K7QX3M"),
        named(2, "王小明", "P2WQ9T"),
        named(3, null, "ZZ11AA"),
      ]),
    );

    const rows = within(group(0)).getAllByRole("button");
    expect(rows.map((each) => each.getAttribute("aria-label"))).toEqual([
      "樣本 s-1，標記員 王小明 #K7QX3M，待審",
      "樣本 s-1，標記員 王小明 #P2WQ9T，待審",
      "樣本 s-1，標記員 已刪除的使用者 #ZZ11AA，待審",
    ]);
    const name = within(rows[0] ?? document.body).getByTestId("ws-unit-annotator");
    expect(name).toHaveClass("truncate");
    expect(name).toHaveAttribute("title", "王小明 #K7QX3M");
    expect(within(rows[0] ?? document.body).getByText("#K7QX3M")).toHaveClass("shrink-0");
  });

  it.each([
    ["zh-TW", "已刪除的使用者"],
    ["en", "Deleted user"],
  ] as const)("the code of a deleted account is not cut either, in %s", async (language, words) => {
    await act(() => changeInterfaceLanguage(language));
    show(queueOf([rowOf(1, 1, { annotator: { annotatorId: "m-1", name: null, code: "ZZ11AA" } })]));

    const [only] = within(group(0)).getAllByRole("button");
    const inRow = within(only ?? document.body);
    const name = inRow.getByTestId("ws-unit-annotator");
    expect(name.textContent).toBe(words);
    expect(name).toHaveClass("truncate");
    expect(name).toHaveAttribute("title", `${words} #ZZ11AA`);
    expect(inRow.getByText("#ZZ11AA")).toHaveClass("shrink-0");
  });

  it.each([
    ["pending", "待審"],
    ["disputed", "爭議中"],
    ["finalized", "已定稿"],
  ] as const)("says that it is %s in words", (state, words) => {
    show(queueOf([rowOf(1, 1, { state })]));

    expect(within(row(1)).getByTestId("ws-unit-state")).toHaveTextContent(words);
  });

  it("one he has to annotate first is there, says why, and does nothing", async () => {
    const { onPick } = show(queueOf([rowOf(1), rowOf(2, 3, { blocked: true }), rowOf(3)]));

    expect(row(2)).toHaveAccessibleName(
      "樣本 s-1，標記員 標記員2，待審，先送出自己的標記，才能審核這一筆",
    );
    expect(row(2)).toHaveAttribute("aria-disabled", "true");
    expect(row(2)).toHaveTextContent("先送出自己的標記，才能審核這一筆");
    await userEvent.click(row(2));
    expect(onPick).not.toHaveBeenCalled();
    await userEvent.click(row(3));
    expect(onPick).toHaveBeenCalledExactlyOnceWith(unitIdOf(3));
    expect(row(3)).toHaveFocus();
  });
});

describe("很多單位時", () => {
  it("一組被切在兩頁: one header and one count, whichever page its rows came with", () => {
    const { change } = show(queueOf(rowsOf(1, 50, 3)), unitIdOf(1), 60);
    const last = groups().length;
    expect(within(group(last - 1)).getAllByRole("button")).toHaveLength(2);
    change(queueOf(rowsOf(1, 60, 3)));

    expect(within(group(last - 1)).getAllByRole("button")).toHaveLength(3);
    expect(group(last - 1)).toHaveAccessibleName("樣本 s-17，3 位標記員");
    expect(screen.getAllByText("CANARY-摘要 17")).toHaveLength(1);
  });

  it("只用鍵盤走左欄: one stop, past the headers, to the one that is off and on", async () => {
    const reach = vi.fn();
    const { onPick } = show(
      queueOf([rowOf(1), rowOf(2, 3, { blocked: true }), rowOf(3), rowOf(4)], { reach }),
    );
    await userEvent.tab();
    expect(row(1)).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(row(2)).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onPick).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledExactlyOnceWith(unitIdOf(3));
    expect(row(3)).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(row(4)).toHaveFocus();
    expect(reach).toHaveBeenLastCalledWith("after");
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "題目" })).toHaveFocus();
  });

  it("before the first rows there are two groups of three, and a failure has a way out", async () => {
    const retry = vi.fn();
    const { change } = show({ kind: "loading" });
    expect(screen.getAllByTestId("ws-unit-group-skeleton")).toHaveLength(2);
    expect(screen.getAllByTestId("ws-sample-skeleton")).toHaveLength(6);
    change({ kind: "failed", retry, retrying: false });
    expect(screen.getByRole("alert")).toHaveTextContent("清單載入失敗");
    await userEvent.click(screen.getByRole("button", { name: "重試" }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
