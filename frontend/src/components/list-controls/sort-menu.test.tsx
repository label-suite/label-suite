/** The phone's sort button (list-controls design D4; specs/list-controls §手機用按鈕選排序). */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import type { ListSort } from "@/lib/list-sort";

import { expectOpen, focusOn, neighbour, renderBetween } from "./keyboard.test-helper";
import { ListSorting, type SortColumn } from "./list-sorting";
import { SortMenu } from "./sort-menu";

const NEWEST: ListSort = { column: "updatedAt", direction: "desc" };
const NAME_UP: ListSort = { column: "name", direction: "asc" };

const ZH: readonly SortColumn[] = [
  { key: "name", label: "任務名稱", kind: "name" },
  { key: "updatedAt", label: "更新時間", kind: "date" },
];
const EN: readonly SortColumn[] = [
  { key: "name", label: "Task Name", kind: "name" },
  { key: "updatedAt", label: "Updated", kind: "date" },
];
const ZH_OPTIONS = [
  "任務名稱：筆劃少到多",
  "任務名稱：筆劃多到少",
  "更新時間：新到舊",
  "更新時間：舊到新",
];
const EN_OPTIONS = [
  "Task Name: fewest strokes first",
  "Task Name: most strokes first",
  "Updated: newest first",
  "Updated: oldest first",
];

/** Props of {@link List}. */
interface ListProps {
  columns: readonly SortColumn[];
  onSort: (sort: ListSort) => void;
}

/** A list that takes over what the control tells it. */
function List({ columns, onSort }: ListProps) {
  const [sort, setSort] = useState(NEWEST);
  return (
    <ListSorting
      columns={columns}
      sort={sort}
      onSort={(next) => {
        onSort(next);
        setSort(next);
      }}
    >
      <SortMenu />
    </ListSorting>
  );
}

function setup(columns = ZH) {
  const onSort = vi.fn<(sort: ListSort) => void>();
  const user = userEvent.setup();
  renderBetween(<List columns={columns} onSort={onSort} />);
  return { onSort, user };
}

function trigger(): HTMLElement {
  return screen.getByRole("button", { name: /^(排序，|Sort, )/ });
}

function option(name: string): HTMLElement {
  return screen.getByRole("option", { name });
}

describe("SortMenu", () => {
  it.each([
    ["zh-TW", ZH, "更新時間：新到舊", "排序，更新時間：新到舊", "排序", ZH_OPTIONS],
    ["en", EN, "Updated: newest first", "Sort, Updated: newest first", "Sort", EN_OPTIONS],
  ] as const)(
    "排序按鈕與選項的字, and what it is read as: %s",
    async (language, columns, text, name, label, options) => {
      await changeInterfaceLanguage(language);
      const { user } = setup(columns);
      expect(trigger().textContent).toBe(text);
      expect(trigger()).toHaveAccessibleName(name);
      expect(trigger()).toHaveAttribute("aria-haspopup", "listbox");
      expectOpen(trigger(), false);

      await user.click(trigger());
      expectOpen(trigger(), true);
      const all = within(screen.getByRole("listbox", { name: label })).getAllByRole("option");
      expect(all.map((each) => each.textContent)).toEqual(options);
      expect(all.map((each) => each.getAttribute("aria-selected"))).toEqual([
        "false",
        "false",
        "true",
        "false",
      ]);
    },
  );

  it("選了就套用", async () => {
    const { user, onSort } = setup();
    await user.click(trigger());
    await user.click(option("任務名稱：筆劃少到多"));

    expect(onSort.mock.calls).toEqual([[NAME_UP]]);
    expectOpen(trigger(), false);
    expect(trigger()).toHaveFocus();
    expect(trigger().textContent).toBe("任務名稱：筆劃少到多");
  });

  it("桌面沒有排序按鈕: it is hidden from 768px", () => {
    setup();
    expect(trigger().closest('[data-slot="filter"]')).toHaveClass("md:hidden");
  });

  it.each([
    [
      "zh-TW",
      ZH,
      ZH_OPTIONS,
      [
        "已依任務名稱排序：筆劃少到多",
        "已依任務名稱排序：筆劃多到少",
        "已依更新時間排序：新到舊",
        "已依更新時間排序：舊到新",
      ],
    ],
    [
      "en",
      EN,
      EN_OPTIONS,
      [
        "Sorted by Task Name: fewest strokes first",
        "Sorted by Task Name: most strokes first",
        "Sorted by Updated: newest first",
        "Sorted by Updated: oldest first",
      ],
    ],
  ] as const)(
    "四種排序的播報, from the menu: %s",
    async (language, columns, options, sentences) => {
      await changeInterfaceLanguage(language);
      const { user } = setup(columns);
      const said: string[] = [];
      for (const name of options) {
        await user.click(trigger());
        await user.click(option(name));
        said.push(screen.getByRole("status").textContent);
      }
      expect(said).toEqual(sentences);
    },
  );

  it.each(["Escape", "Tab", "elsewhere", "button"])("is closed again by %s", async (by) => {
    const { user, onSort } = setup();
    await user.click(trigger());
    if (by === "elsewhere") await user.click(neighbour("after"));
    else if (by === "button") await user.click(trigger());
    else await user.keyboard(`{${by}}`);

    expectOpen(trigger(), false);
    expect(onSort).not.toHaveBeenCalled();
  });
});

describe("鍵盤操作手機的排序按鈕", () => {
  const [NAME_FEW, NAME_MANY, NEW, OLD] = ZH_OPTIONS as [string, string, string, string];

  it.each<[string, string, boolean, ListSort | null, string]>([
    ["button", "{Enter}", true, null, NEW],
    ["button", " ", true, null, NEW],
    [NEW, "{ArrowDown}", true, null, OLD],
    [NEW, "{ArrowUp}", true, null, NAME_MANY],
    [OLD, "{ArrowDown}", true, null, NAME_FEW],
    [NAME_FEW, "{ArrowUp}", true, null, OLD],
    [NAME_FEW, "{Enter}", false, NAME_UP, "button"],
    [NAME_FEW, " ", false, NAME_UP, "button"],
    [NEW, "{Enter}", false, null, "button"],
    [NAME_FEW, "{Escape}", false, null, "button"],
    [NAME_FEW, "{Tab}", false, null, "after"],
    [NAME_FEW, "{Shift>}{Tab}{/Shift}", false, null, "before"],
  ])("from %s, %s", async (from, key, open, told, to) => {
    const { user, onSort } = setup();
    focusOn(trigger());
    if (from !== "button") {
      await user.keyboard("{Enter}");
      focusOn(option(from));
    }

    await user.keyboard(key);

    expectOpen(trigger(), open);
    expect(onSort.mock.calls).toEqual(told === null ? [] : [[told]]);
    if (to === "button") expect(trigger()).toHaveFocus();
    else if (to === "before" || to === "after") expect(neighbour(to)).toHaveFocus();
    else expect(option(to)).toHaveFocus();
  });
});
