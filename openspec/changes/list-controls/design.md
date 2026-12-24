# Design

## Context

動機見 [proposal.md](./proposal.md)，行為見 `specs/`。檔案、介面、鍵盤與數值都在 [ui-design.md](./ui-design.md)（下稱 ui），這裡只記決策與理由。後端沒有異動。

- 七張列表會用同一份元件，但本單一張都不套用，所以現有的畫面不能變。
- `components/` 不知道業務，也不能 import `features/`（F1）。
- 浮層用現有的 Popover，不加套件（Issue #1369）。它的預設是對話框、`Tab` 在裡面循環，和選單要的不同。

## Goals / Non-Goals

**Goals:** 樣子、鍵盤、焦點與念出來的字只有一份；列表只給欄位、選項與目前的值。

**Non-Goals:** 不查詢、不排資料、不寫網址、不回到第 1 頁；不改現有列表；不改主規格裡「清除篩選」之後的焦點（#1371、#1372）。

## Decisions

### D1. 放在 `components/list-controls/`，多選與日期區間也放這裡

依 ui §元件樹。F5 說只有一個 feature 用的元件留在那個 feature，而多選與日期區間目前只有任務詳情會用。這裡走 F5 的例外，理由有三個：

- 三種是同一顆按鈕、同一個面板，只差面板裡的內容；拆到 feature 會變成兩份鍵盤與焦點的規則。
- 規格 03-01 把三種寫成每張列表共用的一節。
- Issue #1369 指定一起做。

沒有放進 `components/ui/`：它們自己帶中英文的字，原語不帶。每個檔案直接 import，不做 `index.ts`（F1）。

### D2. 和 Popover 的差異都由 `FilterPanel` 傳進去

`popover.tsx` 不改（ui §面板和現有的 popover 有什麼不同），工作頁籤與作答控制項就不必重驗。考慮過在 `popover.tsx` 加變體：只有這裡用，卻要兩個現有的使用處一起負擔。

`Tab` 的做法是先同步把焦點移回按鈕，再收合，讓瀏覽器自己走到下一個；收合時擋掉自動還焦點。自己找「下一個可聚焦的元素」會漏掉不可見與停用的控制項。

### D3. 值只有一份，在列表手上

元件每次都照列表給的值畫（ui §列表要給什麼）。只有「面板開著」與「日期點了一半」是自己的狀態。存兩份的話，上一頁或別的地方改網址時會對不上。

播報因此分兩步：使用者換排序時先記下來，等列表給的排序真的變成那一個才說。列表沒有接受時就不說錯。

### D4. 排序用一層 Provider

`ListSorting` 以 React context 把欄位、目前的排序與通知交給裡面的 `SortableHead` 與 `SortMenu`，兩者用同一份欄位與方向（ui §列表要給什麼）。讓列表各傳一次的話，表頭與手機的選單可能不同。巢狀或並排的兩個各自獨立。

### D5. 字與規則放在不是元件的檔案

- `components/list-controls/words.ts`：方向的字的鍵、欄位名稱前後留一格、第一次點的方向。單元測試不必畫元件。
- `lib/list-sort.ts`：排序值的型別與網址讀寫，列表的網址 hook 也要用，所以放 `lib/`。它不認識 React，也不寫網址；寫入由列表和頁次在同一次更新裡做（`use-page-params.ts`）。
- `lib/date.ts`：日曆日的加減、換月與月份的格子。日曆日當成 UTC 的午夜計算，不經裝置時區；只有「今天」看裝置（F10）。

語言檔是新的 `listControls`，啟動時載入。放進 `common` 的話，那裡會多出只有列表用的三十多個鍵。

### D6. 選用項加在現有元件上，預設不變

`ListToolbar` 加 `layout`、`DataTable` 加 `sortable`（ui §現有元件加的選用項）。高度與表頭樣式由外層決定，裡面的搜尋框、按鈕與表頭不必各加 class。考慮過另做一組工具列與表格：七張列表會有兩套可選。

### D7. 展示頁的位置與名稱

「List Filter」（`#list-filter`）接在 List Toolbar 後面，「Sortable Table Head」（`#sort-head`）接在 Data Table 後面，名稱取自原型的展示頁。樣本放新檔 `pages/dev-gallery/list-control-sections.tsx`，由 `list-sections.tsx` 放進頁面；`dev-gallery-page.tsx` 不改，它已經接近長度上限。

### D8. 真的瀏覽器只驗 jsdom 驗不到的

字、通知、焦點與 `aria-*` 由元件測試驗；鍵盤與念法照 spec 的表，每一種控制項一則參數化測試。單選、多選與手機排序共用 `OptionPanel`，仍各跑一次整張表，因為接法各自不同。`Tab` 之後的焦點、面板的位置、768 的分界、高度與橫向捲動由一支 e2e 在展示頁驗。測試都不帶驗收編號，03-01 的列由 #1371 驗。

### D9. 設計系統只加說明，不改「程式實作」

`list-toolbar.md` 與 `data-table.md` 在篩選與排序那一節寫上程式在哪裡，欄位「程式實作」不動。那個欄位會進 `check-component-reuse.mjs` 的檔名比對，還要和 `MASTER.md`、`screen-inventory.md` 一起改，而 #1338 正在改那兩份。

## Risks / Trade-offs

- [新元件還沒有列表使用，問題可能到 #1371 才出現] → 展示頁的樣本都能操作，加上 e2e；#1371 在真的列表上重驗鍵盤那幾列。
- [`Tab` 的順序依賴 Popover 的收合時機，升級套件可能改變] → e2e 守著兩個方向。
- [#1338 也改展示頁的節數與 `lib/date.ts`] → 後合併的重跑測試。兩張都合併後是三十節，`component-gallery` 的條文要留著兩邊的節。
- [M-1、M-2 還沒經維護者確認] → 只在 `filter-trigger.tsx` 與各篩選怎麼算「已選」、能不能打開；改回來不影響列表的介面。
- [主規格的兩張列表寫「清除篩選」後焦點在表格，規格頁寫搜尋框] → 本單不決定焦點，由 #1371、#1372 改。

## Migration Plan

沒有資料或設定的 migration。展示頁不進正式建置，所以正式環境看不到新元件，只多一組啟動時載入的文字。回滾只要還原程式。
