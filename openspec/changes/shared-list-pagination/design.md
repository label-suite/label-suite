# Design

## Context

動機與範圍見 [proposal.md](./proposal.md)，三份現有實作的差異見 [system-analysis.md](./system-analysis.md) D1–D16，元件側見 [ui-design.md](./ui-design.md)。沒有後端與 API 變更（system-design、api-contract 全文）。

決定做法的限制：

- 共用處理點 `frontend/src/lib/use-page-params.ts` 不得認得任何頁的參數（主規格 `page-url-params`「寫網址時保留不認識的參數」、clarification P1）。
- 每次寫入都要帶搜尋框目前的文字（D8），所以換頁與改每頁筆數也牽涉頁面自己的參數，不能只寫 `page`、`limit`。
- 既有測試不改斷言就要全過（clarification「交給後續產出」）。
- React Router 7.18.7 的 `setSearchParams(previous => …)`，`previous` 是**產生這個 setter 的那次渲染**的網址，不像 React 的 `setState` 會排隊累加。同一輪裡連續呼叫兩次，後一次會蓋掉前一次。所以「自家參數與頁次一起改」必須是一次呼叫。

下文「D1–D16」指 system-analysis 的差異，本檔的決策編號用「決策 N」。

## Goals / Non-Goals

**Goals:**

- `page`、`limit` 的整理、取代式寫入、`setPage`、`setLimit` 只有一份，三個列表都用它。
- 三份分頁列收成一個元件。
- 每個 commit 都能建置、測試全綠。

**Non-Goals:**

- 不改變寫入的底。不讓共用 hook 去讀比渲染更新的網址，也不處理同一輪連續兩次寫入；現況就是這樣，三個列表都沒有這種呼叫。
- 不抽關鍵字延遲套用（D10）。使用者列表與任務列表各有一份相近的程式，但不屬於 #1130 的兩條。
- 不新增元件展示頁的樣本，不建 F4 的自動檢查。

## Decisions

### 決策 1 共用 hook 收兩個改寫函式，另提供 `update`

對應 ui-design §狀態管理、clarification P1 與「交給後續產出」第 2 點。`frontend/src/lib/use-page-params.ts` 的公開介面如下；沒有列出的匯出（`PAGE_SIZES`、`PageSize`、`DEFAULT_PAGE_SIZE`、`PageParams`、`ApiRange`、`readPageParams`、`writePageParams`、`toApiRange`）不變。

```ts
/**
 * Rewrites a list's own URL parameters: takes the URL's query and returns the
 * query to write, without changing its input. It leaves the page and page-size
 * parameters alone; the shared hook writes those.
 */
export type RewriteOwnParams = (search: URLSearchParams) => URLSearchParams;

/** Options of {@link usePageParams}. */
export interface PageParamsOptions {
  /** Put before `page` and `limit` in the URL (`mm_` → `mm_page`, `mm_limit`); none by default. */
  prefix?: string;
  /**
   * Tidies the list's own parameters, in the same write that tidies the page.
   * Tidying twice must give the same query as tidying once. Default: unchanged.
   */
  tidyOwn?: RewriteOwnParams;
  /** Rewrites the list's own parameters whenever `setPage` or `setLimit` writes. Default: `tidyOwn`. */
  writeOwn?: RewriteOwnParams;
}

/** The page parameters and the ways to change them. */
export interface PageParamsControl {
  /** The page and page size read from the URL. */
  params: PageParams;
  /** The API range of {@link params}. */
  range: ApiRange;
  /** The URL is in its tidy form; false in the render before the tidying write lands. */
  isTidy: boolean;
  /** Goes to `page` (1-based, never below 1), keeping the page size. */
  setPage: (page: number) => void;
  /** Sets the page size and goes back to the first page. */
  setLimit: (limit: PageSize) => void;
  /** Writes the list's own parameters and the given page changes in one replacing write. */
  update: (rewriteOwn: RewriteOwnParams, pages: Partial<PageParams>) => void;
}

/** The tidy form of a query: the list's own parameters and the page together. */
export function tidyPageSearch(
  search: URLSearchParams,
  options?: Pick<PageParamsOptions, "prefix" | "tidyOwn">,
): URLSearchParams;

export function usePageParams(options?: PageParamsOptions): PageParamsControl;
```

三種寫入走同一條路：

| 動作                        | 寫進網址的內容                                                                                                          |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 整理                        | `tidyPageSearch(search, { prefix, tidyOwn })`；與現況不同才寫                                                           |
| `setPage(page)`             | `update(writeOwn, { page: Math.max(1, page) })`                                                                         |
| `setLimit(limit)`           | `update(writeOwn, { limit, page: 1 })`                                                                                  |
| `update(rewriteOwn, pages)` | `writePageParams(rewriteOwn(previous), { ...readPageParams(previous, prefix), ...pages }, prefix)`，`{ replace: true }` |

`isTidy` 在渲染當下算出，不放進 state。整理的 effect 只在 `!isTidy` 時寫一次。

本決策與 spec 所稱「目前的網址」，指最新一次渲染的網址（React Router 7.18.7 `useSearchParams`），取代 system-analysis D8 與 clarification 的「寫入當下的網址」。

為什麼是這個形狀：

- **函式，不是參數名稱清單**：自家參數可能是拿掉、改值或依名單判斷，只有頁面知道。使用者列表的 `offset` 就在它的改寫函式裡拿掉，共用層不必多一個選項。
- **`tidyOwn` 與 `writeOwn` 分開**：整理時關鍵字取自網址，換頁時關鍵字取自搜尋框（D3、D8）。合成一個的話，一進頁面或按上一頁時就可能把搜尋框的舊文字寫回網址。
- **`update` 用傳入的函式取代 `writeOwn`，不是疊在後面**：疊加會先刪掉 `keyword` 再補回，它在網址裡的位置會移到最後，任務列表修正超出頁次時的網址就變了。
- **`pages` 必填**：改篩選要不要回第 1 頁由呼叫端明寫 `{ page: 1 }`（D9），共用層不猜。

替代方案：

- 傳入泛型的 `{ read, write }`，由共用 hook 持有整份參數型別：共用層要合併頁面的型別，`{ page: 1 }` 對泛型的 `Partial<Params>` 也不成立，要靠型別斷言；否決。
- 只加 `update`，換頁與改每頁筆數由各功能自己包：`Math.max(1, …)` 與「回第 1 頁」又各寫一份，正是這次要消除的；否決。
- 「要拿掉的參數」選項：與主規格衝突（clarification P1）；否決。

這個介面已在工作區外的暫存副本試寫三個列表，`use-page-params`、使用者管理、任務列表與成員管理目錄的既有 459 個測試不改就全過。

### 決策 2 各功能保留什麼

對應 system-analysis D8–D12、clarification「交給後續產出」第 2–4 點。

| Hook                        | 保留                                                                                                                                                                               | 交給共用 hook                                                                    |
| :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| `use-user-list-params.ts`   | 讀 `q`、`role`、`status`；只寫這三個並拿掉 `offset` 的改寫函式；搜尋框文字與 300 毫秒延遲；`setRole`、`setStatus`、`clearFilters`；`hasFilters`                                    | 整理的 effect、`setPage`、`setLimit`、對 `writePageParams` 與 `setSearch` 的呼叫 |
| `use-task-list-params.ts`   | 讀四個篩選與名單判斷；只寫這四個的改寫函式；搜尋框文字、200 字上限與延遲；語言切換旗標、`correctOverflow`、`settleLanguage`；`ready`、`filtered`、`showClear`；`toListTasksParams` | 同上                                                                             |
| `use-member-list-params.ts` | 字首 `mm_`、`fitTotal`                                                                                                                                                             | 整理的 effect；不傳 `tidyOwn`、`writeOwn`                                        |

- 使用者列表與任務列表仍以 `const [search] = useSearchParams()` **只讀**自己的篩選，不取 setter。原因是 `writeOwn` 要用搜尋框文字，搜尋框文字的初值又來自網址，共用 hook 回傳之後才拿得到就成了循環。成員列表不再需要 `useSearchParams`。
- `readUserListParams`、`readTaskListParams` 照舊回傳含 `page`、`limit` 的整份參數（經 `readPageParams`），公開型別與既有測試都不變。寫入用的篩選型別是 `Omit<…, keyof PageParams>`。
- `tidyTaskListSearch` 改為呼叫 `tidyPageSearch`。hook 自己不再用它，保留匯出是因為既有測試經它驗整理結果，而 clarification 規定既有測試只能改 import。
- `clearFilters` 要先清搜尋框，再以 `q`（或 `keyword`）為空字串的改寫函式呼叫 `update`，不能依賴 `writeOwn`，那時它還帶著舊文字。
- `correctOverflow` 維持現況：關鍵字取網址上已套用的那個，不取搜尋框的（這是 D8 的唯一例外，system-analysis 沒有列出）。
- 篩選的 setter 維持在同檔的小 hook 裡。任務列表的 hook 若全部寫在一個函式會有 108 行，超過 F12 的 80 行。

### 決策 3 分頁元件照 ui-design 的 props，不改零件層

對應 ui-design §元件樹、§共用元件的 props。新增 `frontend/src/components/list-pagination.tsx`：

```ts
/** The words of {@link ListPagination}, already in the interface language. */
export interface ListPaginationLabels {
  /** The landmark's accessible name. */
  navigation: string;
  /** The previous button's accessible name. */
  previous: string;
  /** The next button's accessible name. */
  next: string;
  /** The page-size select's name; see `showPageSizeLabel`. */
  pageSize: string;
}

/** Props of {@link ListPagination}. */
export interface ListPaginationProps {
  /** Every match across all pages. */
  total: number;
  /** The current page, 1-based; may be past `pageCount` until the list corrects it. */
  page: number;
  /** How many pages there are; at least 1. */
  pageCount: number;
  /** Rows per page. */
  limit: PageSize;
  /** Goes to another page. */
  onPageChange: (page: number) => void;
  /** Changes the page size; called only with one of `PAGE_SIZES`. */
  onLimitChange: (limit: PageSize) => void;
  /** The words shown and read out. */
  labels: ListPaginationLabels;
  /** Shows `labels.pageSize` before the select; otherwise it is only the select's accessible name. */
  showPageSizeLabel?: boolean;
  /** Words the summary; `page` is never past `pageCount`. */
  formatInfo: (info: { total: number; page: number; pageCount: number }) => string;
  /** Words one page-size option. */
  formatPageSizeOption: (size: PageSize) => string;
}
```

- 呼叫端直接組文字，不留包裝元件；語言檔不動。語言檔的插值名稱是 `pages`，`formatInfo` 給的是 `pageCount`，呼叫端要對上：`t("pagination.info", { total, page, pages: pageCount })`。
- 導覽區的名稱三處**不同**：使用者與任務列表是「分頁」，成員清單是「成員清單分頁」（`taskDetail` 的 `members.pagination.label`）。以程式為準，因為無障礙名稱不得改變。
- 成員清單的頁數 `Math.max(1, Math.ceil(total / limit))` 移到 `MemberListPanel` 算。

替代方案：擴充 `components/ui/pagination.tsx`，已在 ui-design「已定事項」3 否決。

### 決策 4 測試怎麼搬

對應 clarification「交給後續產出」第 6、7 點、ui-design §畫面狀態與驗證。

- `member-list-pagination.test.tsx` 直接渲染被移除的元件，刪除；兩個案例搬到 `frontend/src/components/list-pagination.test.tsx`。只有呼叫端才驗得到的「成員清單分頁」名稱與頁數計算，補進 `member-list-panel.test.tsx`。
- `task-list-pagination.test.tsx` **留在原位、不改**。它渲染整個任務列表，沒有 import 被移除的元件，而且擁有 `[03-01-S15]`、`S24`–`S27`。併入共用元件的測試會丟掉畫面層的案例，也違反「只允許刪掉被移除元件的測試」。

### 決策 5 D1–D16 怎麼保留

「新增」是這次在 tasks 補的案例，其餘都已存在。hook 測試指各功能的 `use-*-params.test.tsx`。

| 差異 | 保留的方式                                                                                                                    | 由哪些測試鎖住                                                                                                                  |
| :--- | :---------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| D1   | 三處都呼叫 `usePageParams`                                                                                                    | 三支 hook 測試；驗收時搜尋 `features/` 沒有另外寫分頁參數                                                                       |
| D2   | `prefix`                                                                                                                      | `use-page-params.test.ts`「prefixed page parameters」                                                                           |
| D3   | `tidyOwn` 與頁次同一次整理；任務列表 `ready = isTidy && outputTypeKeys !== null`；名單未知時 `tidyOwn` 原樣保留 `output_type` | 任務列表「leaves an unknown output type in the URL and waits until the catalog is known」；新增：整理前 `isTidy` 為假、只寫一次 |
| D4   | 只有使用者列表的改寫函式刪 `offset`                                                                                           | `[06-01-S99]`、「tidies the URL on entry」；新增：任務與成員列表保留 `offset`                                                   |
| D5   | 共用 hook 一律 `replace: true`                                                                                                | `[03-01-S73]`、使用者列表「replaces the history entry instead of adding one」、E2E `[06-01-S97]`                                |
| D6   | `setPage` 內的 `Math.max(1, page)`，經 `writeOwn` 帶關鍵字                                                                    | 共用 hook「never goes below the first page」、`[06-01-S14]`                                                                     |
| D7   | `setLimit` 內的 `page: 1`                                                                                                     | `[06-01-S15]`、`[03-01-S15]`、成員列表「goes back to the first page on a page-size change」                                     |
| D8   | `writeOwn` 與篩選的改寫函式都帶搜尋框文字                                                                                     | 使用者列表 issue #952 那一組；新增：任務列表的同樣情境                                                                          |
| D9   | 呼叫端明寫 `{ page: 1 }`                                                                                                      | 使用者列表「drops the page when the keyword or a filter changes」、任務列表「goes back to the first page when a filter…」       |
| D10  | 不動，留在功能                                                                                                                | `[06-01-S10]`、任務列表「搜尋輸入停頓後才寫網址」                                                                               |
| D11  | 偵測留在 `use-user-list.ts`、`task-list-area.ts`、`fitTotal`；使用者與成員呼叫 `setPage(1)`，任務列表呼叫 `update`            | `[06-01-S95]`、任務列表「reads page=9…」、成員列表 S71                                                                          |
| D12  | 旗標留在任務列表                                                                                                              | `[03-01-S66]`、「uses the language mark once」                                                                                  |
| D13  | `writePageParams` 不動                                                                                                        | `use-page-params.test.ts`「writePageParams」                                                                                    |
| D14  | `readPageParams` 不動                                                                                                         | `use-page-params.test.ts`「readPageParams」                                                                                     |
| D15  | `showPageSizeLabel`；使用者列表不傳                                                                                           | 新增：`list-pagination.test.tsx` 兩種版型                                                                                       |
| D16  | 收進 `ListPagination`                                                                                                         | 新增：同上；`user-list.test.tsx`、`task-list-pagination.test.tsx` 的畫面層斷言                                                  |

## Risks / Trade-offs

- **[整理網址無限迴圈]** `tidyOwn` 重複套用結果不同，或改寫了頁次參數，每次渲染都會再寫一次 → 契約寫進 JSDoc；共用 hook 測試驗整理一次後不再寫入。`tidyOwn` 每次渲染都是新函式不會造成迴圈，只會重算，因為 effect 只在 `!isTidy` 時寫；仍要求呼叫端用模組層函式或 `useMemo`。
- **[任務列表用未整理的條件讀取]** `isTidy` 若放進 state 或 effect，名單剛回來的那次渲染會誤判為可以讀 → 在渲染當下計算，`tidyOwn` 隨名單以 `useMemo` 換新；由 D3 的測試鎖住。
- **[搜尋框舊文字蓋回網址]** `setPage`、`setLimit`、`update` 用的是產生它們那次渲染的關鍵字 → `writeOwn` 以 `useCallback`／`useMemo` 依賴目前關鍵字，`react-hooks/exhaustive-deps` 為 error。延遲套用維持 `useEffectEvent`，不因 `update` 換新而重新計時。呼叫端若跨 `await` 持有舊的 setter 仍會寫舊值，這是現況，本次不改。
- **[同一輪兩次寫入]** 後一次蓋掉前一次（見 Context）→ 一個動作只呼叫一次 `update`。整理與超出頁次的修正可能落在同一輪（成員列表有快取時）：共用 hook 的整理 effect 先跑，後面的 `setPage(1)` 本身也寫出整理過的完整網址，結果正確，與現況的順序相同。
- **[`replace` 漏掉]** 換頁會多一筆瀏覽紀錄 → `replace: true` 只寫在共用 hook 的兩處，功能端不再碰 `setSearch`；單元測試驗 `REPLACE`，E2E 驗上一頁。
- **[函式長度]** 呼叫端多了文字組裝 → `TaskTableCard`、`UserListArea`、`MemberListPanel` 都要維持在 F12 的 80 行內；超過就把文字組裝收成同檔的小 hook（ui-design §呼叫端的變化）。
- **[共用層衝突]** 與只改後端的 #767 並行（維護者 2026-12-22 同意）→ 後合併的先併入 main，再重跑完整檢查。
- **F4 沒有自動檢查**，不得回報為已通過；靠審查與 D1 的搜尋。

## Migration Plan

沒有資料、migration 或部署步驟。每一步各自可建置、測試全綠：

1. 擴充 `usePageParams`，同一組把成員列表的重複整理拿掉。使用者與任務列表此時還沒改，只用純函式，不受影響。
2. 使用者列表與任務列表改用共用 hook。先補鎖住現況的案例並在舊實作上跑綠，再換實作。
3. 新增 `ListPagination` 與測試，還沒有呼叫端。
4. 三個呼叫端逐一改用並刪掉舊檔，校正常駐文件。
5. 完整前端檢查與受影響的 E2E。

回滾：還原對應的 commit。步驟 4 可單獨還原；要還原步驟 1 須先還原步驟 2。
