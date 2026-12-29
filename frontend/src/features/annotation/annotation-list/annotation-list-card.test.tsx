/**
 * The list card (annotation-list-shell 8.3; spec 04-01 §標記員視圖的清單, §空的與找
 * 不到, §沒有可處理的審核單位): the columns, a row's content, the three states
 * of the words, the two empty views, the notice, and the page bar's focus and
 * reading. The area is given; folding the reads into it is 8.4's business.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { AnnotationItemData } from "@/api/generated/label-suite.schemas";
import { readTaskAddress, type TaskAddress } from "@/lib/annotation-address";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { requestListFocusAt } from "@/lib/list-focus";

import { itemData } from "./annotation-fixtures.test-helper";
import { AnnotationListCard } from "./annotation-list-card";
import type { ListArea } from "./annotation-list-area";

const TASK = "5c1a9c34-2f7d-4e0b-8a6d-1b3f5d7e9a01";

/** The address of a list at `query`. */
function addressAt(query = ""): TaskAddress {
  const address = readTaskAddress(
    new URLSearchParams(`task_id=${TASK}&role=annotator&run_type=dry_run${query}`),
  );
  if (address === null) throw new Error("the fixture names a task");
  return address;
}

function Where() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
}

/** Draws the card for `area`. */
function renderCard(
  area: ListArea,
  options: {
    address?: TaskAddress;
    noActionable?: boolean;
    isOwnFirst?: boolean;
    onPage?: (page: number) => void;
  } = {},
) {
  const address = options.address ?? addressAt();
  const wrap = (children: ReactNode) => (
    <MemoryRouter>
      {children}
      <Where />
    </MemoryRouter>
  );
  return render(
    wrap(
      <AnnotationListCard
        area={area}
        address={address}
        limit={address.view.limit}
        noActionable={options.noActionable ?? false}
        isOwnFirst={options.isOwnFirst}
        onPageChange={options.onPage ?? (() => undefined)}
        onLimitChange={() => undefined}
        onClearFilters={() => undefined}
      />,
    ),
  );
}

/** A page of `items`. */
function rows(
  items: AnnotationItemData[],
  extra: Partial<Extract<ListArea, { items: AnnotationItemData[] }>> = {},
): ListArea {
  return {
    kind: "rows",
    items,
    total: items.length,
    totalPages: 1,
    page: 1,
    busy: false,
    ...extra,
  };
}

describe("標記員的清單", () => {
  it("清單沒有排序控制項: six columns in a fixed order", () => {
    renderCard(rows([itemData()]));

    const table = screen.getByRole("table", { name: "標記清單" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((head) => head.textContent),
    ).toEqual(["ID", "完成狀態", "完成時間", "文本摘要", "處理狀況", "操作"]);
    expect(within(table).queryByRole("button", { name: /排序|sort/i })).toBeNull();
  });

  it("每一列的內容: the id, the state in words, the time to the minute and 「編輯」", () => {
    renderCard(
      rows([
        itemData({
          sampleId: "S-0007",
          status: "submitted",
          submittedAt: "2026-12-08T09:30:45.000Z",
        }),
        itemData({ datasetItemId: "d2", sampleId: "S-0008", status: "saved" }),
        itemData({ datasetItemId: "d3", sampleId: "S-0009", status: "pending" }),
      ]),
    );

    const [, first, second, third] = screen.getAllByRole("row");
    expect(first).toHaveTextContent("S-0007");
    expect(within(first as HTMLElement).getByText("已送出")).toBeVisible();
    expect(first?.textContent).toMatch(/2026-12-0\d \d\d:30/);
    expect(first?.textContent).not.toMatch(/:45/);
    // A row that was not submitted leaves the time empty, not a dash.
    expect(within(second as HTMLElement).getByText("已儲存")).toBeVisible();
    expect(within(second as HTMLElement).queryByText("-")).toBeNull();
    expect(within(third as HTMLElement).getByText("待處理")).toBeVisible();
    expect(within(third as HTMLElement).getAllByRole("cell")[2]).toBeEmptyDOMElement();
  });

  it("整列與編輯去同一個地方: the row and 「編輯」 open the workspace on the same item, the keyboard uses 「編輯」", async () => {
    renderCard(rows([itemData({ datasetItemId: "d-77", sampleId: "S-0077" })]), {
      address: addressAt("&status=pending"),
    });
    const user = userEvent.setup();

    const edit = screen.getByRole("link", { name: "編輯 S-0077" });
    const href = new URL(edit.getAttribute("href") ?? "", "http://x");
    expect(href.pathname).toBe("/annotation/annotation-workspace");
    expect(href.searchParams.get("sample_id")).toBe("d-77");
    expect(href.searchParams.get("status")).toBe("pending");
    expect(screen.getByRole("row", { name: /S-0077/ })).not.toHaveAttribute("tabindex");

    await user.click(screen.getByText("S-0077"));
    expect(screen.getByTestId("where")).toHaveTextContent(
      `/annotation/annotation-workspace?task_id=${TASK}&sample_id=d-77`,
    );
  });

  it("does not leave the page while text in the row is being selected", async () => {
    renderCard(rows([itemData({ sampleId: "S-0077" })]));
    const user = userEvent.setup();
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "S-00" } as Selection);

    await user.click(screen.getByText("S-0077"));

    expect(screen.getByTestId("where")).toHaveTextContent("/");
    expect(screen.getByTestId("where")).not.toHaveTextContent("annotation-workspace");
    vi.restoreAllMocks();
  });

  it("a very long id breaks inside its column and is shown whole", () => {
    const long = `${"S".repeat(199)}…`;
    renderCard(rows([itemData({ sampleId: long })]));

    const cell = screen.getByText(long);
    expect(cell).toHaveClass("break-all");
    expect(cell).toHaveTextContent(long);
  });

  it("分頁資訊的格式: 「共 6 筆 · 第 1 / 1 頁」 and 「N / 頁」 options", () => {
    renderCard(rows([itemData()], { total: 6 }));

    expect(screen.getByText("共 6 筆 · 第 1 / 1 頁")).toBeVisible();
    const select = screen.getByRole("combobox", { name: "每頁筆數" });
    expect(within(select).getByRole("option", { name: "20 / 頁" })).toBeInTheDocument();
  });

  it("asks for the page that was pressed, and remembers where focus goes", async () => {
    const onPage = vi.fn();
    renderCard(rows([itemData()], { total: 45, totalPages: 3 }), { onPage });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "3" }));

    expect(onPage).toHaveBeenCalledWith(3);
  });

  it("takes focus back to the page button the person pressed when the page comes back", () => {
    requestListFocusAt("annotation-list", "page:2", "/", { stay: true });

    renderCard(rows([itemData()], { total: 45, totalPages: 3, page: 2 }));

    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
  });
});

describe("三種狀態", () => {
  it("讀取中顯示載入中: the header, five bars and one 載入中, no empty words, no page bar", () => {
    renderCard({ kind: "skeleton" });

    expect(screen.getByText("載入中")).toHaveAttribute("role", "status");
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(5);
  });

  it("本來就沒有資料的文案與兩種空不混用: no button, no page bar", () => {
    renderCard({ kind: "empty", filtered: false });

    expect(screen.getByText("目前尚無資料。")).toBeVisible();
    expect(screen.queryByText("找不到符合條件的資料。")).toBeNull();
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
  });

  it("篩選後沒有結果的文案: 「清除篩選」 is offered and works", async () => {
    const onClear = vi.fn();
    const address = addressAt();
    render(
      <MemoryRouter>
        <AnnotationListCard
          area={{ kind: "empty", filtered: true }}
          address={address}
          limit={20}
          noActionable={false}
          onPageChange={() => undefined}
          onLimitChange={() => undefined}
          onClearFilters={onClear}
        />
      </MemoryRouter>,
    );
    const user = userEvent.setup();

    expect(screen.getByText("找不到符合條件的資料。")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "清除篩選" }));

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("a failed read says so with 「重試」 under the header, and is neither zero rows nor empty", async () => {
    const retry = vi.fn();
    renderCard({ kind: "error", retry, retrying: false });
    const user = userEvent.setup();

    expect(screen.getByText("標記清單載入失敗")).toBeVisible();
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe("審核員的清單", () => {
  const reviewer = (): TaskAddress => {
    const address = readTaskAddress(
      new URLSearchParams(`task_id=${TASK}&role=reviewer&run_type=dry_run`),
    );
    if (address === null) throw new Error("the fixture names a task");
    return address;
  };

  it("has its nine headers and no page bar when there is nothing, and says 「目前尚無資料。」", () => {
    renderCard({ kind: "empty", filtered: false }, { address: reviewer() });

    expect(screen.getByText("目前尚無資料。")).toBeVisible();
    expect(screen.getAllByRole("columnheader")).toHaveLength(9);
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
  });

  it("after 「快速審核」 says the title and the explanation instead of 「目前尚無資料。」, never both", () => {
    renderCard({ kind: "empty", filtered: false }, { address: reviewer(), noActionable: true });

    expect(screen.getByText("這個任務沒有待你處理的審核")).toBeVisible();
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
  });

  it("replaces the skeleton at once while the list is still being read", () => {
    renderCard({ kind: "skeleton" }, { address: reviewer(), noActionable: true });

    expect(screen.getByText("這個任務沒有待你處理的審核")).toBeVisible();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(0);
  });

  it("when the list failed, writes it above the failure and keeps 「重試」", () => {
    renderCard(
      { kind: "error", retry: () => undefined, retrying: false },
      { address: reviewer(), noActionable: true },
    );

    const notice = screen.getByText("這個任務沒有待你處理的審核");
    const failure = screen.getByText("標記清單載入失敗");
    expect(notice.compareDocumentPosition(failure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible();
  });
});

describe("先送出自己的標記", () => {
  const reviewer = (): TaskAddress => ({ ...addressAt(), role: "reviewer" });

  it.each([
    ["zh-TW", "先送出自己的標記，才能審核這一筆"],
    ["en", "Submit your own annotation before reviewing this item"],
  ] as const)(
    "in %s takes the place of the empty words, with no button",
    async (language, words) => {
      await changeInterfaceLanguage(language);
      renderCard({ kind: "empty", filtered: false }, { address: reviewer(), isOwnFirst: true });

      expect(screen.getByText(words)).toBeVisible();
      expect(screen.queryByText(/目前尚無資料|這個任務沒有待你處理的審核/)).toBeNull();
      expect(
        within(screen.getByTestId("list-own-annotation-first")).queryByRole("button"),
      ).toBeNull();
      await changeInterfaceLanguage("zh-TW");
    },
  );
});

describe("換頁後的焦點，頁面在網址變動時留著", () => {
  /** The card with its page in the address, as the page has it. */
  function PagedCard() {
    const [search] = useSearchParams();
    const navigate = useNavigate();
    const page = Number(search.get("page") ?? 1);
    return (
      <AnnotationListCard
        area={rows([itemData()], { total: 60, totalPages: 3, page })}
        address={addressAt()}
        limit={20}
        noActionable={false}
        onPageChange={(next) => {
          // The first page is the default and is never written, as the page does.
          void navigate(next === 1 ? "/" : `/?page=${String(next)}`);
        }}
        onLimitChange={() => undefined}
        onClearFilters={() => undefined}
      />
    );
  }

  it("keeps focus on the current page's button up to the disabled edge, and back again", async () => {
    render(
      <MemoryRouter>
        <PagedCard />
      </MemoryRouter>,
    );
    const user = userEvent.setup();
    await screen.findByRole("button", { name: "下一頁" });

    await user.click(screen.getByRole("button", { name: "下一頁" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    });
    await user.click(screen.getByRole("button", { name: "下一頁" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "3" })).toHaveFocus();
    });
    expect(screen.getByRole("button", { name: "下一頁" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "上一頁" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    });
    await user.click(screen.getByRole("button", { name: "上一頁" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1" })).toHaveFocus();
    });
    expect(screen.getByRole("button", { name: "上一頁" })).toBeDisabled();
  });
});

describe("欄寬與骨架", () => {
  it("lays the columns out by fixed widths, the same for the skeleton and the rows, with the ID at 10rem", () => {
    const widths = (area: ListArea) => {
      const { container, unmount } = renderCard(area);
      const found = Array.from(container.querySelectorAll("th"), (head) =>
        Array.from(head.classList).filter((name) => name.startsWith("w-")),
      );
      const fixed = container.querySelector("table")?.classList.contains("table-fixed");
      unmount();
      return { found, fixed };
    };

    const skeleton = widths({ kind: "skeleton" });
    const filled = widths(rows([itemData()]));

    expect(skeleton.fixed).toBe(true);
    expect(skeleton).toEqual(filled);
    // 10rem: the ID column leaves the room to the summary, however wide the table is.
    expect(skeleton.found[0]).toEqual(["w-40"]);
    // The summary has no width of its own: it takes what the others leave.
    expect(skeleton.found[3]).toEqual([]);
  });
});
