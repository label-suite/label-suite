/**
 * The gallery's samples of the shared list controls (list-controls design D7,
 * specs/component-gallery): each one works, on fixed text and without a request.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { renderGallery } from "./render-gallery.test-helper";

function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

/** One sample of the page. */
function sample(section: string, name: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-gallery-item="${section}:sample:${name}"]`,
  );
  if (found === null) throw new Error(`no sample ${section}:${name}`);
  return found;
}

function samplesOf(section: HTMLElement): (string | null)[] {
  return [...section.querySelectorAll("[data-gallery-item]")].map((each) =>
    each.getAttribute("data-gallery-item"),
  );
}

/** The filter button of a sample. */
function filter(name: string, section = "list-filter"): HTMLElement {
  const found = sample(section, name).querySelector<HTMLElement>('[data-slot="filter-trigger"]');
  if (found === null) throw new Error(`no filter button in ${name}`);
  return found;
}

beforeEach(() => {
  renderGallery();
});

describe("List Filter 區塊展示三種篩選", () => {
  it("has the six samples in order, each saying what it holds", () => {
    expect(samplesOf(region("List Filter"))).toEqual(
      ["unset", "set", "missing", "disabled", "people", "dateRange"].map(
        (name) => `list-filter:sample:${name}`,
      ),
    );
    expect(filter("unset").textContent).toBe("狀態");
    expect(filter("set").textContent).toBe("試標中");
    expect(filter("missing").textContent).toBe("狀態");
    expect(filter("missing")).toHaveAttribute("data-set", "true");
    expect(filter("people").textContent).toBe("丁語彤 等 2 人");
    expect(filter("dateRange").textContent).toBe("2026-12-07 ～ 2026-12-16");
  });

  it("changes with what is chosen, and the disabled one does not open", async () => {
    const user = userEvent.setup();
    await user.click(filter("unset"));
    await user.click(screen.getByRole("option", { name: "等待 IAA 確認" }));
    expect(filter("unset").textContent).toBe("等待 IAA 確認");

    await user.click(filter("people"));
    await user.click(screen.getByRole("checkbox", { name: "王柏翰" }));
    expect(filter("people").textContent).toBe("丁語彤 等 3 人");
    await user.keyboard("{Escape}");

    await user.click(filter("dateRange"));
    expect(screen.getByRole("button", { name: "2026-12-20" })).toHaveClass("underline");
    await user.click(screen.getByRole("button", { name: "2026-12-01" }));
    await user.click(screen.getByRole("button", { name: "2026-12-02" }));
    expect(filter("dateRange").textContent).toBe("2026-12-01 ～ 2026-12-02");

    await user.click(filter("disabled"));
    expect(filter("disabled")).toHaveAttribute("aria-expanded", "false");
  });
});

describe("Sortable Table Head 與 List Toolbar 的樣本", () => {
  it("sorts by the head without moving the rows", async () => {
    const user = userEvent.setup();
    const table = within(sample("sort-head", "table"));
    const rows = () =>
      table
        .getAllByRole("row")
        .slice(1)
        .map((each) => each.textContent);
    const before = rows();
    expect(before).toHaveLength(3);
    const heads = table.getAllByRole("columnheader");
    expect(heads.map((each) => each.querySelector("button") !== null)).toEqual([true, false, true]);
    expect(heads.map((each) => each.getAttribute("aria-sort"))).toEqual([null, null, "descending"]);

    await user.click(table.getByRole("button", { name: "任務名稱" }));

    expect(heads.map((each) => each.getAttribute("aria-sort"))).toEqual(["ascending", null, null]);
    expect(table.getByRole("status")).toHaveTextContent("已依任務名稱排序：筆劃少到多");
    expect(rows()).toEqual(before);
  });

  it("has three toolbars, the first still with a native select", async () => {
    const user = userEvent.setup();
    expect(samplesOf(region("List Toolbar"))).toEqual(
      ["filters", "withFilters", "sortOnly"].map((name) => `list-toolbar:sample:${name}`),
    );
    expect(within(sample("list-toolbar", "filters")).getByRole("combobox")).toBeInTheDocument();

    const bar = within(sample("list-toolbar", "withFilters"));
    expect(filter("withFilters", "list-toolbar").textContent).toBe("試標中");
    expect(bar.getByRole("button", { name: /^排序，/ })).toBeInTheDocument();
    await user.click(bar.getByRole("button", { name: "清除篩選" }));
    expect(filter("withFilters", "list-toolbar").textContent).toBe("狀態");
    expect(bar.queryByRole("button", { name: "清除篩選" })).toBeNull();
    expect(bar.getByRole("searchbox")).toHaveFocus();

    const only = within(sample("list-toolbar", "sortOnly"));
    expect(only.getByText("只在 768px 以下出現")).toBeInTheDocument();
    expect(only.getByRole("button", { name: /^排序，/ })).toBeInTheDocument();
  });
});
