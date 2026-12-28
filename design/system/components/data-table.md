# Data Table

> 正典章節：`MASTER.md` 無對應章節（`shared/list-page.css` 自己是來源）｜批次 `b1-shared-account` ｜交付包 commit `b1fd43c` ｜未標檔名的行號指 `design/prototype/pages/shared/list-page.css`
>
> 程式實作：`frontend/src/components/ui/data-table.tsx`

## 結構

| 部分 | 必填 | 依據 |
| :--- | :--- | :--- |
| `.task-table-wrap`（`overflow-x: auto`、`-webkit-overflow-scrolling: touch`） | 必填 | `pages/shared/list-page.css:49` |
| `.task-table`（`border-collapse: collapse`、`white-space: nowrap`、左對齊） | 必填 | `:50`–`:56` |
| `<th>`（可以排序的清單是 13px，見〈排序〉；其餘 11px 大寫、字距 0.05em、`--color-slate-50` 底、下框線） | 必填 | `:57`–`:67` |
| `<td>`（`padding: 14px 20px`、`--color-border-muted` 下框線、垂直置中） | 必填 | `:68`–`:72` |

結構用**元素選擇器**（`.task-table th`／`td`），不是 class。

`white-space: nowrap`（`:54`）表示儲存格一律不換行，長內容靠外層橫向捲動——所以 `.task-table-wrap` 是必填的，少了它表格會撐破版面。

名稱叫 `task-table` 但它是**通用**的清單表格：`dataset-analysis-list`、`annotation-list` 也用同一組 class → `../design-gaps.md` G-26。

## 排序

規則在規格 [`03-01` §表頭排序](../../../docs/specs/03-task-management/01-task-list.mdx)；樣式與行為在 `design/prototype/pages/shared/list-controls.css` 與 `list-controls.js`（#1368）。`task-management/task-list`、`admin/user-management` 與 `task-management/task-detail` 的成員清單、成員進度、標記結果、工時紀錄（#1432）、`dataset/dataset-analysis-list`（#1433）、`admin/report-management`（#1434）使用；`annotation/annotation-list` 沒有表頭排序。

- 用到的表格加上 `.sort-table`：表頭 13px、高 42px，不轉大寫、不加字距（`list-controls.css:66`）。
- 可以排序的表頭裡是一顆 `.sort-btn`（`list-controls.css:67`）：還沒用來排序的是上下箭頭；目前那一欄是 `--color-primary-strong` 加方向箭頭（`list-controls.css:70`）。不能排序的只有文字。
- 方向寫在 `<th>` 的 `aria-sort`，一次只有一欄有；換了排序由 `role="status"` 讀出「已依任務名稱排序：筆劃少到多」。
- 第一次按：日期由新到舊，姓名、文字與數字由小到大；再按一次反過來。沒有值的列（「—」）不論方向都排最後。
- 比出來相同的列只比畫面上看得到的內容（`sortRows()` 的 `tie`），不用受保護的欄位，也不用來源檔的順序；單位不同的值分組（`group`），不放在一起比。
- 手機上表頭要橫捲才看得到，改由工具列的排序按鈕選（[List Toolbar](list-toolbar.md) 的 `.sort-menu`）。

前端的可排序表頭與播報在 `frontend/src/components/list-controls/`（`ListSorting` 包住工具列與表格，裡面用 `SortableHead`、`SortMenu`）；表格加 `DataTable` 的 `sortable`。還沒有列表套用。

樣本在 `components-showcase.html:1463` 的 Sortable Table Head。

## 變體

只有一種。空列與錯誤列的樣式由 [Empty State](empty-state.md) 的 `.empty-state-td`／`.empty-state-dense`／`.empty-state-row`／`.error-row` 提供——它們是為這個表格寫的，但住在另一個檔。

## 適用狀態

| 狀態 | 有沒有 | 依據 |
| :--- | :--- | :--- |
| 預設 | 有 | `list-page.css:50` |
| 列 hover | **不在這個檔裡**。`empty-state.css:19`–`:20` 用 `background: transparent !important` **取消** hover，反推可知一般列的 hover 是由各頁面自己定義的 | `empty-state.css:19` |
| 空 | 有，見 [Empty State](empty-state.md) | `empty-state.css:11`–`:21` |
| 錯誤 | 有，`.error-row` 把標題改成 `--color-error` | `empty-state.css:21` |
| focus／disabled／載入中 | 未觀察到 | 全檔無偽類 |
| 排序中 | 有，見〈排序〉。`list-page.css` 自己沒有，由 `list-controls.css` 的 `th[aria-sort] .sort-btn` 加上 | `list-controls.css:70` |

## token

`--color-border`、`--color-border-muted`、`--color-ink-muted`、`--color-slate-50`。零寫死色值。

內距（12px 20px／14px 20px）、字級（14px／13px／11px）、字距（0.05em）是字面值；前端表頭的 11px 維持字面值，登錄為 `tokens-usage.test.ts` 的例外（字級刻度最小為 12px）。

## 鍵盤與焦點

原生 `<table>`，語意由使用頁面的 markup 決定。這個檔**不提供** `scope`、`<caption>`；`aria-sort` 由 `list-controls.js` 寫。橫向捲動容器沒有 `tabindex="0"`，所以**鍵盤無法捲動它** → `../design-gaps.md` G-27。

## 樣式出處

`design/prototype/pages/shared/list-page.css:49`–`:72`。空／錯誤列在 `design/prototype/pages/shared/empty-state.css:11`–`:21`。

## 可重現樣本

本批次**沒有可重現的視圖**：b1 的九個畫面都沒有表格。最近的樣本在 b2 的 `task-management/task-list#state-default`。→ `../design-gaps.md` G-21

**#1368 補上**：`components-showcase#state-default` 的 Sortable Table Head（`components-showcase.html:1463`）。

**b2 補上**：`task-management/task-list#state-default`、`admin/role-settings#state-default`（可鍵盤捲動的矩陣）、`task-management/task-detail#tab-member-management`。

## shadcn 對照

候選原語 `Table`（`TableHeader`、`TableBody`、`TableRow`、`TableHead`、`TableCell`、`TableCaption`），通常搭 TanStack Table。

- **我們有而它沒有**：`nowrap` ＋ 外層橫捲這個明確取捨。
- **它有而我們沒有**：`TableCaption`、結構 class（我們用元素選擇器，所以表格內不能有第二層 `<td>`）、選取的整套接法。
- **語意對不上**：shadcn 的 Table 是純版面、資料邏輯交給 TanStack；我們的排序由 `list-controls.js` 接上，對照的只是外觀那一層。

## 用到它的畫面

| 畫面 | 怎麼用 |
| :--- | :--- |
| `components-showcase#state-default` | 可以排序的表頭（`#comp-sorthead`，`components-showcase.html:1463`） |
| `task-management/task-list`（`#state-default`、`#role-task-role`） | `.task-table`，本頁 `<style>` 又定義一次（`task-list.html:81`–`:83`） |
| `admin/user-management#state-default` | 本頁的表格（`user-management.html:321`–`:424`） |
| `admin/role-settings#state-default` | `.matrix-table`（`role-settings.html:88`），sticky 首欄與表頭（`:111`、`:140`），外層 `role="region" tabindex="0"`——**鍵盤可捲**，與 G-27 相反 |
| `task-management/task-detail`（`#tab-member-management`、`#tab-annotation-progress`、`#tab-annotation-results`、`#tab-work-log`） | `.member-table`（`member-management.html:19`；`annotation-progress.html:34`；`annotation-results.html:20`；`work-log.html:23`） |
| `annotation/annotation-list`（`#state-default`、`#role-*`） | `.task-table`（`annotation-list.html:657`）。兩種角色的列都只給滑鼠點（`bindRowOpen`，`:1579`），不進 Tab 順序；鍵盤用那一列的「編輯」「仲裁」連結（`buildRowLink`，`:1543`，#1273）；空狀態**不放進表格**，另用 [Empty State](empty-state.md) |
| `dataset/dataset-analysis-list`（`#state-default`、`#state-filtered-empty`、`#param-view-empty`） | `.task-table`（`dataset-analysis-list.html:299`），一列 `tr role="button" tabindex="0"`（`dataset-analysis-list.view.js:20`–`:21`）；焦點環原本寫死 rgba，#438 起改 `color-mix`（`dataset-analysis-list.html:86`–`:88`）→ `../design-gaps.md` G-02 |
| `dataset/dataset-analysis-detail`（`#tab-quality`、`#state-quality-*`） | 本頁 `.annotator-table`（`dataset-analysis-detail.html:139`–`:143`、markup `:451`–`:467`）；各 `quality-*` partial 的清單與排名表，`aria-label` 由區塊標題加型別名稱組成，填資料時寫入（`fillLowConsistency`，`dataset-analysis-detail.quality-view.js:37`；`fillRanking`，`dataset-analysis-detail.quality-view.js:60`），換語言跟著換（#435，#1262 改寫）；主檔的三個共用表帶 `data-i18n-aria-label`→ G-10 |

b2 已補上（見上表）。b3 已補上（見上表）。b4 已補上（見上表）。
