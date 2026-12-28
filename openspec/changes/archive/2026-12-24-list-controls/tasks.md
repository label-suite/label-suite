# Tasks

依據：行為看 `specs/`，介面、鍵盤、字與數值看 [ui-design.md](./ui-design.md)（下稱 ui），理由看 [design.md](./design.md)（D1～D9）。

路徑縮寫：`LC/` 是 `frontend/src/components/list-controls/`（新），`UI/` 是 `frontend/src/components/ui/`，`DG/` 是 `frontend/src/pages/dev-gallery/`，`I18N/` 是 `frontend/src/lib/i18n/`。

## 怎麼做

一位前端開發者，照順序做。每個 task 一個 commit，提交前前端檢查全綠。

- **TDD**：先寫測試，看過它因為行為還沒做而失敗，再實作。測試檔和程式同目錄、同名加 `.test`。
- **不帶驗收編號**：測試標題用 Scenario 的名稱，不帶 `[NN-NN-Snnn]`，`scenario-ledger.json` 不改；那些列由 #1371、#1258、#771 驗。
- **鍵盤與念法**：`specs/list-controls/spec.md` 的每一張表是一則參數化測試（`it.each`），表的一列是一個案例，欄都要斷言：面板開或關與 `aria-expanded`、通知的次數與內容、`document.activeElement`。按鍵用 `userEvent`，按鈕前後各放一顆按鈕，不直接呼叫處理函式；拿掉那個鍵的處理時，該列要失敗。
- **不碰**：`frontend/src/features/`、`frontend/src/components/answer-controls/`、`frontend/src/components/sample-content/`、`UI/popover.tsx`、`UI/button.tsx`、`DG/dev-gallery-page.tsx`、`design/prototype/`、`design/system/tokens/`。需要改到時停下來回報。
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`

### 和正在做的單共用的檔案

| 檔案                                                                           | 也在改的單   | 怎麼合                                                                                        |
| :----------------------------------------------------------------------------- | :----------- | :-------------------------------------------------------------------------------------------- |
| `DG/variant-catalog.ts`、`DG/completeness.test.tsx`、`DG/gallery-nav.test.tsx` | #1338        | 它在 Badge 後加 Status Pill。兩邊的節都留；都合併後是 30 節、目錄 30 個連結、目前的以外 29 個 |
| `I18N/locales/` 兩種語言的 `devGallery.json`                                   | #1338        | 兩邊的鍵都留                                                                                  |
| `frontend/src/lib/date.ts`、`frontend/src/lib/date.test.ts`                    | #1338        | 它把 `deviceZone` 改成匯出的 `deviceTimeZone`；裝置的今天改用它，匯出清單兩邊都留             |
| `docs/diagrams/architecture/frontend-routes.mdx`                               | #1338、#1280 | 只改 ui §常駐文件異動 列的地方，別人的列都留                                                  |
| `openspec/specs/component-gallery/spec.md`（歸檔時）                           | #1338        | 後歸檔的以對方合併後的條文為底，重寫自己的 delta                                              |

## 1. 不是元件的部分

- [x] 1.1 `frontend/src/lib/date.ts` 加日曆日的計算：加減天數、換月（沒有那一天就到月底）、一個月的格子從星期幾開始與有幾天、裝置的今天（D5）。先寫 `frontend/src/lib/date.test.ts`：跨月、跨年、閏年二月、1 月 31 日的下個月；三個時區（`Asia/Taipei`、`America/New_York`、`Pacific/Kiritimati`）與夏令時間切換那兩天都不差一天；匯出清單那一則加上新的函式。驗證：該檔通過，既有的格式測試不改 [@frontend-developer]
- [x] 1.2 新增 `frontend/src/lib/list-sort.ts`：排序值的型別、八種值的種類、網址的讀與寫（ui §列表要給什麼「排序值」）。先寫 `frontend/src/lib/list-sort.test.ts`：list-controls「無效的排序用預設」「預設不寫進網址」「欄位名稱裡有點」。驗證：該檔通過 [@frontend-developer]
- [x] 1.3 新增語言檔 `I18N/locales/zh-TW/listControls.json` 與 `I18N/locales/en/listControls.json`（ui §畫面上的字，月份與星期也在裡面），在 `I18N/index.ts` 註冊並改檔頭的組數；新增 `LC/words.ts`：方向的字的鍵、第一次點的方向、中文欄位名稱前後留一格（D5）。先寫 `I18N/locales.test.ts` 的清單、`I18N/index.test.ts` 的啟動時就在，與 `LC/words.test.ts`：「八種方向的字」中英文、「欄位名稱是英數時留一格」。驗證：三個檔案通過 [@frontend-developer]

## 2. 篩選

- [x] 2.1 單選：新增 `LC/filter-trigger.tsx`、`LC/filter-panel.tsx`、`LC/option-panel.tsx`、`LC/single-filter.tsx`；`data-slot` 用 ui §selector 對照 的名字，`UI/popover.tsx` 不改（D2、D3）。先寫 `LC/single-filter.test.tsx`：「沒選時寫欄位名稱」「聽得到欄位與值」「點選項就套用並收合」「用 × 清掉」「按鈕照列表給的值」「鍵盤操作單選」整張表、「每一種按鈕與面板念成什麼」單選那一列、「選到的值不在選項裡」「還沒有選項」「找不到的值不顯示原文」，加上有已選與沒有已選時展開的焦點。驗證：該檔與 `UI/popover.test.tsx` 通過，後者不改 [@frontend-developer]
- [x] 2.2 多選：新增 `LC/people-filter.tsx`，`LC/option-panel.tsx` 加勾選的樣子。先寫 `LC/people-filter.test.tsx`：「多選時寫第一個值與人數」「多選勾選時不收合」「多選只認得其中一位」、「鍵盤操作多選」整張表、「每一種按鈕與面板念成什麼」多選那一列；選項更新後聚焦的那一個不見時焦點到第一個。驗證：該檔與 `LC/single-filter.test.tsx` 通過 [@frontend-developer]
- [x] 2.3 日期區間：新增 `LC/month-panel.tsx` 與 `LC/date-range-filter.tsx`。先寫 `LC/date-range-filter.test.tsx`：「日期區間寫兩端或一端」「只點一天不套用」「先點較晚的一天」「經過的範圍先畫出來」「不因時區差一天」「鍵盤操作日期區間」整張表（`Tab` 離開那一列有值與沒有值各一次）、「方向鍵跨年時月份跟著換」「換月到沒有那一天的月份」、「每一種按鈕與面板念成什麼」日期區間那一列、「換月與下一步念得出來」，加上同一天點兩次、只有訖日與兩端都沒有時展開的焦點、`today` 有給與沒給。驗證：該檔通過 [@frontend-developer]

## 3. 排序

- [x] 3.1 `UI/data-table.tsx` 的 `DataTable` 加 `sortable`（D6）。先寫 `UI/data-table.test.tsx`：給了，整排表頭是 13px、高 42px、不轉大寫、不加字距；沒給，class 和現在相同。驗證：該檔與 `UI/tokens-usage.test.ts` 通過，既有斷言不改 [@frontend-developer]
- [x] 3.2 新增 `LC/list-sorting.tsx` 與 `LC/sortable-head.tsx`，含播報（D3、D4）。先寫 `LC/list-sorting.test.tsx`：「第一次點與反轉」「用鍵盤按表頭」「只有可排序的欄有按鈕」「同一頁兩張表互不影響」「四種排序的播報」表頭那一半、「不是使用者換的不說」「樣本 ID 前後留一格」；列表沒有接受新的排序時不說。驗證：該檔通過 [@frontend-developer]
- [x] 3.3 新增 `LC/sort-menu.tsx`，沿用 `LC/option-panel.tsx`。先寫 `LC/sort-menu.test.tsx`：「排序按鈕與選項的字」「選了就套用」、「鍵盤操作手機的排序按鈕」整張表、「每一種按鈕與面板念成什麼」手機排序那一列、「四種排序的播報」選單那一半，768 以上隱藏的 class。驗證：該檔與 `LC/single-filter.test.tsx` 通過 [@frontend-developer]

## 4. 工具列

- [x] 4.1 `UI/list-toolbar.tsx` 的 `ListToolbar` 加 `layout`（`filters`、`sort-only`），新增 `ListToolbarClear`（D6）。先寫 `UI/list-toolbar.test.tsx`：兩種排列的順序與高度的 class、`sort-only` 在 768 以上不出現；「沒有選用時不變」：沒給 `layout` 時 class 和現在相同。驗證：該檔、`UI/tokens-usage.test.ts`，以及 `frontend/src/features/task-management/task-list/`、`frontend/src/features/admin/user-management/`、`frontend/src/features/task-management/task-detail/members/` 的既有測試不改也通過 [@frontend-developer]

## 5. 展示頁、文件與整合檢查

- [x] 5.1 新增 `DG/list-control-sections.tsx`，由 `DG/list-sections.tsx` 放進頁面並在 List Toolbar 加 `withFilters`、`sortOnly` 兩個樣本；改 `DG/variant-catalog.ts` 與兩種語言的 `devGallery.json`（ui §展示頁的樣本；D7）。新樣本的搜尋框用自己的名稱，既有測試以「搜尋範例」只找得到一個。先改 `DG/completeness.test.tsx`（29 節的名稱與順序、每個樣本、計數）與 `DG/gallery-nav.test.tsx`（29 個連結、目前的以外 28 個），再寫 `DG/list-control-sections.test.tsx`：component-gallery「List Filter 區塊展示三種篩選」「Sortable Table Head 與 List Toolbar 的樣本」。驗證：三個檔案與 `DG/dev-gallery-page.test.tsx` 通過 [@frontend-developer]
- [x] 5.2 新增 `e2e/system-health/dev-gallery-list-controls.spec.ts`（D8），在 `/dev/gallery` 驗：四種控制項都只用鍵盤展開，表裡的 `Tab` 與 `Shift`＋`Tab` 兩列在真的瀏覽器再驗一次（手機排序在 390 寬）；「面板不超出畫面」390 寬、靠近視窗底部時仍在按鈕下方；「篩選在左的排列」1470 與 390；「桌面沒有排序按鈕」與 767、768 兩邊；整段沒有送出 `/api/v1/` 請求。驗證：`cd e2e && pnpm exec playwright test system-health/dev-gallery-list-controls.spec.ts system-health/dev-gallery.spec.ts` 與 `pnpm --filter e2e test:static` 通過 [@frontend-developer]
- [x] 5.3 樣式比對：校正 `style-map.json` 的前端 selector，啟動自己的前端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/list-controls/style-map.json --frontend <網址>`。量不到的（滑過、焦點光暈、連續的淺底、截斷、面板對齊）照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。驗證：結束碼 0，回報輸出與看過的項目 [@frontend-developer]
- [x] 5.4 文件：依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動），以及 `design/system/components/list-toolbar.md` 的 §篩選按鈕、`design/system/components/data-table.md` 的 §排序，寫上程式在 `frontend/src/components/list-controls/`；「程式實作」欄不改（D9）。驗證：`pnpm check:specs` 與 `node scripts/check-component-reuse.mjs` 通過 [@frontend-developer]
- [x] 5.5 整合檢查：把 `origin/main` 合進分支，照「和正在做的單共用的檔案」處理；#1338 已合併時，節數改成 30，並以合併後的主規格為底回報 delta 要重寫的地方。`pnpm check:specs`、前端檢查、`pnpm exec openspec validate list-controls --strict` 通過；`frontend/package.json` 與 `pnpm-lock.yaml` 沒有因本單改變；`git diff --name-only origin/main...HEAD` 沒有「不碰」的檔案。完整的測試以 pull request 的 CI 確認 [@frontend-developer]

## Workflow follow-up

- 群組 5 完成後做一次程式審查與一次 Codex 審查，再驗收。
- 合併後由 `ops` 把 M-1、M-2 開成待確認單，並補進原型同步單。
- 「清除篩選」之後的焦點：在 #1371、#1372 註明要改主規格 `task-list`、`user-management` 的條文，照規格 03-01 §篩選按鈕 第 7 條到搜尋框。
