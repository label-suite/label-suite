# UI Design

規格 03-01 任務列表這一頁的前端結構：路由與網址條件、元件樹、資料來源、四種畫面狀態、工作頁籤的行為、token 對應與版面預期。畫面長相以 `design/prototype/pages/task-management/task-list.html` 為準；prototype 沒畫、而規格已逐字定下的畫面（骨架列、頁籤內無權限畫面、儀表板被帶回的說明、資料集分析被擋下的說明位置、「新增任務」被關掉），文字與位置以規格 03-01 Q25–Q33 為準。這一份不重新設計畫面，只寫前端要照著做的結構與狀態。

寫作時的限制：Ready gate 核可的 artifact（[#730 留言：文案定稿表](https://claude.ai/artifact/GA679eJH3JtFLc1GM1f1Nx)）需要登入 claude.ai 才能開，我開不了；它的內容已由 #993 逐字寫進規格 03-01 Q31，所以版面與文案都以規格為準，沒有靠 artifact 補任何東西。

clarification 的決議（Q1–Q3，維護者 2026-12-10；D1–D24）已落進下列各節，每一項落在畫面的哪裡見文末「clarification 決議對畫面的影響」。規格 03-01 第 7 條（Q2）與 S48（Q1）由獨立的 spec-writing docs PR 回寫，本份在那之前以 clarification 的決議為依據。

## Prototype 對照

| 畫面                                   | prototype 來源                                                                                          | 規格編號                                                             | 說明                                                                                       |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| 預設列表（工具列、表格、分頁列、通知） | `design/prototype/pages/task-management/task-list.html`，視圖 `task-management/task-list#state-default` | 03-01 §進到任務列表、§任務列的欄位、§篩到要處理的那一筆、§排序與分頁 | 版面基準                                                                                   |
| 篩不到                                 | 同上，視圖 `task-management/task-list#state-filtered-empty`                                             | 03-01 §空狀態與載入失敗 第 2 種                                      | 表格內一列，保留表頭                                                                       |
| 完全沒有任務                           | 同上，視圖 `task-management/task-list#param-view-empty`                                                 | 03-01 §空狀態與載入失敗 第 1 種、§新增任務 第 2 條                   | 沒有第二顆「新增任務」                                                                     |
| 載入失敗                               | 同上，視圖 `task-management/task-list#param-view-error`                                                 | 03-01 §空狀態與載入失敗 第 3 種                                      | 表格內的錯誤列，保留表頭                                                                   |
| 刪除確認與刪除失敗通知                 | 同上，視圖 `task-management/task-list#sim-delete-error`                                                 | 03-01 §刪除任務                                                      | 確認視窗與右下角通知                                                                       |
| 列上依角色減少的操作欄                 | 同上，視圖 `task-management/task-list#role-task-role`                                                   | 03-01 §使用角色、§刪除任務 第 1 條                                   | 實作依列表回應的 `canDelete` 決定，不實作 `task_role` 模擬參數                             |
| 「無權限檢視任務詳情」通知             | 同上，視圖 `task-management/task-list#param-unauthorized`                                               | 03-01 §點任務進入任務詳情 第 3、4 條                                 | 實作不用 `unauthorized` 參數，改由 `canViewDetail` 與 router state `taskDetailDenied` 觸發 |
| 第一次載入的骨架列                     | prototype 沒畫                                                                                          | 03-01 §空狀態與載入失敗 第 7、8 條、S70                              | 規格逐字寫了結構；元件沿用 `design/system/components/skeleton.md`                          |
| 頁籤內的無權限畫面（無法開啟任務列表） | prototype 沒畫                                                                                          | 03-01 §誰看得到哪些任務 第 10、11 條、S06、S69；07-03 §無權限的畫面  | 版型沿用 07-03 與個人設定頁的先例（`frontend/src/components/blocked-screen.tsx`）          |
| 儀表板被帶回時的說明                   | prototype 沒畫                                                                                          | 03-01 §誰看得到哪些任務 第 7 條、S04、S05                            | 沿用儀表板既有的擋下說明位置與樣式                                                         |
| 資料集分析被擋下落在這一頁的說明       | prototype 沒畫                                                                                          | 03-01 §頁面的內容 第 6 條；07-01 §進入模組的條件 第 3 條             | 位置是頁首下方、工具列之上                                                                 |
| 「新增任務」被關掉的樣子               | prototype 沒畫                                                                                          | 03-01 §頁面的內容 第 7 條、§空狀態與載入失敗 第 9 條、S74            | 整頁不畫那顆按鈕，空狀態只留第一句                                                         |

整頁的外殼（側欄、工作頁籤列、手機底部導覽）見 `design/system/pages/shared-app-shell.md`，本頁不重畫。這一頁用到的元件清單見 `design/system/pages/task-management-task-list.md`。

## 頁面與路由

| 路由                         | 頁面                                                              | 對應的規格                                                                                         | 需要的角色                                                                                                                                                                                                                                 |
| :--------------------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/task-management/task-list` | `TaskListPage`（`frontend/src/pages/task-management-task-list/`） | 03-01 全頁；07-01 §進入模組的條件 第 3 條；07-02 §頁籤的標題、§權限或資料失效；07-03 §無權限的畫面 | 已登入的平台成員或系統管理員，且權限矩陣「檢視任務列表」那一格對他的角色允許；任務成員身分不影響進入，只影響那一列有沒有「刪除」與點進去看不看得了詳情（看不看得了同時看任務角色與「檢視任務詳情」那一格，由後端算進 `canViewDetail`，Q3） |

路徑沿用 `frontend/src/lib/route-paths.ts` 既有的 `TASK_LIST_HREF`，側欄「任務管理」、儀表板卡 A 與資料集分析被擋下時的落點都已指向它。新增的路徑常數見元件樹下方的「共用層異動」。

### 網址上的查詢條件

依 clarification D8：沿用原型的名稱與值，只把偏移量換成頁次；API 參數是 camelCase，由前端換算（見「網址與 API 參數的換算」）。

| 參數          | 值                                                                                                  | 預設（不寫進網址） | 無效時                                                                                                          |
| :------------ | :-------------------------------------------------------------------------------------------------- | :----------------- | :-------------------------------------------------------------------------------------------------------------- |
| `keyword`     | 去掉前後空白後的文字；空字串不寫                                                                    | 無                 | 空白等於沒有                                                                                                    |
| `output_type` | 八個輸出類型的 key（由 `getTaskOutputTypeCatalog` 回的名單決定）                                    | 無                 | 不在名單內：忽略並整理網址。名單回來之前不判，原樣留在網址上；名單讀不到時整區是載入失敗（D21），也不從網址拿掉 |
| `run_stage`   | `dry_run`、`official_run`                                                                           | 無                 | 忽略（「未建立清單」不是階段，不在選項裡）                                                                      |
| `status`      | `draft`、`dry_run_in_progress`、`waiting_iaa_confirmation`、`official_run_in_progress`、`completed` | 無                 | 忽略                                                                                                            |
| `limit`       | `20`、`50`、`100`                                                                                   | `20`               | 用 20                                                                                                           |
| `page`        | 從 1 起算的整數                                                                                     | `1`                | 不是正整數：用 1。是正整數但超出結果的頁數：見下方「頁次超出」                                                  |

- 無效值一律忽略、改用預設，並以取代歷史紀錄的方式把網址整理成乾淨的樣子，不報錯（S18、S19、S20）。
- 改關鍵字、篩選、每頁筆數與換頁，全部以取代的方式寫網址，不留瀏覽紀錄（S73）。改關鍵字、任一篩選、每頁筆數時 `page` 歸 1。
- 網址上帶任何「要看哪些人的任務」的參數都不讀；範圍只由後端依當下身分與那一格決定（S07）。不認得的參數保持不動，不寫成條件。
- 儀表板「查看全部」與「等待 IAA 確認」之後帶 `status=…` 進來，走同一組參數，不需要另一套（D8）。
- **頁次超出**（P1）：要等回應的 `totalPages` 才知道，分兩種，不照搬使用者管理一律停在最後一頁的做法。
  - 切換語言之後重新比對、結果變少而超出 → 停在新結果的最後一頁，`page` 以取代的方式改成最後一頁（S66；規格 03-01 Q25）。「剛切換語言」由一個一次性的標記記住，下一個回應用過就清掉。
  - 其餘所有情形（網址帶進來的頁次、重新整理、切回頁籤後重查、兩次讀取之間任務變少）→ 以第一頁載入，`page` 以取代的方式從網址拿掉（S20；規格 03-01 §查詢條件保留在網址 第 4 條、§卡控機制「網址上的頁次或篩選值無效」）。
  - 結果是 0 筆時兩種都回第一頁，畫對應的空狀態，不畫分頁列。
  - 超出那一次回來的空 `items` 不畫成空狀態：第一次載入維持骨架列，其餘保留目前的列，等修正後的頁次回來才換掉。

### 進入、離開與返回

依模組 `docs/specs/03-task-management/index.mdx` §Logic Flow：

| 方向 | 來源或去處                                                   | 節點                              | 做法                                                                                                                                                                                                                      |
| :--- | :----------------------------------------------------------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 進入 | 側欄「任務管理」、儀表板卡 A、資料集分析被擋下的落點         | 分段一第 1–2 條 X1 → D1 → P1      | 一般導覽；網址不帶條件。資料集分析被擋下時帶一次性 router state，頁面用 `BlockedNotice` 顯示                                                                                                                              |
| 進入 | 從新增任務被帶回（沒有建立任務權限）                         | 分段二第 6 條 D3 否 → D1          | 回來之後這一頁自己再判一次「檢視任務列表」那一格；「無權限建立任務」那一句由 03-02 顯示，本頁不顯示（Q30、Q31）                                                                                                           |
| 進入 | 從任務詳情因權限被退回                                       | 03-01 §點任務進入任務詳情 第 4 條 | 本頁收到一次性 router state `taskDetailDenied` 時，右下角顯示錯誤通知「無權限檢視任務詳情」，讀到後以取代的方式清掉 state，重新整理、上一頁都不再出現（D7）。送出這個 state 的那一端由 #763 實作，本單驗列表端            |
| 離開 | 點任務列或「編輯」，看得了詳情                               | 分段一第 3–4 條 P1 → D2 → P3      | 看不看得了以該列的 `canViewDetail` 為準（Q3）。看得了：先顯示「前往任務詳情…」再前往；看不了：停在本頁並顯示「無權限檢視任務詳情」，不跳頁                                                                                |
| 離開 | 點「新增任務」                                               | 分段一第 6 條 P1 → P2             | 前往新增任務頁                                                                                                                                                                                                            |
| 離開 | 「檢視任務列表」那一格缺列或被關掉，且是這次到達才新開的頁籤 | 分段一第 7 條 D1 否 → X3          | 移除這個新開的頁籤，以取代的方式導向儀表板，router state 帶 `taskListView`。只開著帶條件的任務列表頁籤時點側欄「任務管理」也是這一列：側欄的網址不帶條件，依 07-02 的同一性不算已開著，所以新開一個頁籤，接著被移除（Q2） |
| 停留 | 頁籤已開著，那一格被關掉                                     | 07-02 §權限或資料失效 第 1 條     | 不離開、不關頁籤，內容區換成無權限畫面，唯一出口「回儀表板」。發生在切回這個頁籤，或點側欄而依 07-02 切到它的時候；側欄只會切到不帶條件的那個頁籤，帶條件的頁籤要使用者自己切回去才顯示（Q2）                             |

前往的目的頁（03-02 新增任務、03-03 任務詳情）目前沒有註冊路由，點下去會照既有的「其他路徑」規則經 `/` 回到儀表板；這一點在 03-02、03-03 建好之前是預期行為（D7）：本單驗連結的去處與列表端，到達目的頁、被退回與舊連結的部分移交 #759、#763（clarification「移出本次的驗收標準」）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節             | 異動       | 摘要                                                                                                                         |
| :------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------- |
| 路由           | 新增列     | `/task-management/task-list`：頁面元件、頁籤宣告、四種畫面狀態、網址條件、失權處理、對應的規格與任務管理模組 Logic Flow 節點 |
| 路由           | 改段首文字 | 在開發模式與正式建置都註冊的頁面清單加上「任務列表」                                                                         |
| 頁面與功能元件 | 新增列     | `TaskListPage` 的功能元件、定案的 operationId、文案 namespace `taskList`                                                     |
| 決策紀錄       | 新增一列   | 2026-12-09，任務列表頁、擋下說明第四種 `taskListView`、送出中鎖住的 hook 與空狀態儲存格尺寸往下搬                            |

前端骨架（單一 HTTP 邊界、生成的 hooks 與 MSW mock、元件展示頁）本次不改，但實作時要補下列與骨架有關的事，由 `tasks.md` 列入：

- `components/ui/empty` 加「表格儲存格」尺寸、`components/ui/badge` 加 `official` 變體、`styles/theme.css` 加三個語意名稱之後，元件展示頁的 variant 清單與完整性測試要同步；Token 對照區塊不加新的對照，仍只顯示已核可 artifact 的四組（見 design 決策 10）；常駐文件「元件展示頁」的原語清單（`badge` 的變體）與決策紀錄 2026-12-09 那一列，也在同一個 task 依實作補上 `badge` 的新變體與對照層的新語意名稱（D18）。
- `api/generated/` 隨 api-contract 重新生成。
- MSW 預設替身不需要為這一頁加（列表的 handler 由測試各自提供）。

## 元件樹

位置依 `docs/development/rules/frontend-agent-rules.mdx` F1：頁面在 `pages/`，業務元件在 `features/task-management/task-list/`（原型模組 `task-management` 對到一個 feature，這一頁是它下面的流程子目錄；之後的新增任務與任務詳情各自一個子目錄）。共用元件只放 `frontend/src/components/`。

```text
TaskListPage                         新建，放 frontend/src/pages/task-management-task-list/task-list-page.tsx
│                                    （組合層：讀網址、決定畫哪一種畫面、接工作頁籤；設計系統無對應頁元件）
├─ useTaskListTabMarks               新建，放 frontend/src/pages/task-management-task-list/use-task-list-tab-marks.ts
│                                    （照 pages/account-profile/use-profile-tab-marks.ts：新開頁籤失權就移除並導向儀表板，已開著就標 blocked）
├─ BlockedNotice                     design/system/components/alert-banner.md：沿用 frontend/src/features/app-shell/blocked-notice.tsx
│                                    （info 樣式；擋下種類新增 taskListView，見下方共用層異動）
├─ BlockedScreen（denied）            design/system/pages/shared-app-shell.md 的無權限畫面；沿用 frontend/src/components/blocked-screen.tsx
│                                    （只在頁籤已開著且失權時畫；headingLevel 用 1，因為此時頁首不畫）
└─ TaskListView                      新建，放 frontend/src/features/task-management/task-list/task-list-view.tsx
   ├─ TaskListHeader                 新建，放 frontend/src/features/task-management/task-list/task-list-header.tsx（主標題 h1、副標題）
   ├─ TaskListToolbar                design/system/components/list-toolbar.md：沿用 frontend/src/components/ui/list-toolbar.tsx，業務組合新建於 frontend/src/features/task-management/task-list/task-list-toolbar.tsx
   │  ├─ 搜尋框（ListToolbarSearch）  沿用 components/ui/list-toolbar.tsx，寬度上限傳入 280px 以對齊原型
   │  ├─ 三個篩選器（NativeSelect）   沿用 components/ui/list-toolbar.tsx，原生下拉；選項來自 getTaskOutputTypeCatalog 與固定的階段、狀態清單
   │  ├─ 「清除篩選」                 design/system/components/button.md：沿用 frontend/src/components/ui/button.tsx（outline 變體、前置 Lucide X）
   │  └─ 「新增任務」                 design/system/components/button.md：沿用 frontend/src/components/ui/button.tsx（default 變體、asChild 包 Link、前置 Lucide Plus）
   ├─ TaskTableCard                  design/system/components/card.md：沿用 frontend/src/components/ui/card.tsx（表格與分頁列的外框，圓角 radius-lg、overflow hidden）
   │  ├─ TaskTable                   design/system/components/data-table.md：沿用 frontend/src/components/ui/data-table.tsx，列組合新建於 frontend/src/features/task-management/task-list/task-table.tsx
   │  │  ├─ TaskRow                  新建，放 frontend/src/features/task-management/task-list/task-row.tsx（整列可點；名稱欄是連結，見下方互動）
   │  │  │  ├─ OutputTypeTags        設計系統的 badge.md 有「任務型別」變體但 components/ui/badge.tsx 沒有；新建於 frontend/src/features/task-management/task-list/output-type-tags.tsx，以 Badge 為底、顏色取 data-palette（資料色屬於 feature 元件，不進 components/ui）
   │  │  │  ├─ RunStageBadge         design/system/components/badge.md：沿用 frontend/src/components/ui/badge.tsx（試標與未建立清單用 neutral，正式標記用新增的 official 變體，見共用層異動）；新建於 frontend/src/features/task-management/task-list/run-stage-badge.tsx
   │  │  │  ├─ TaskStatusBadge       design/system/components/badge.md：沿用 frontend/src/components/ui/badge.tsx（neutral／warning／info／success；neutral 沿用既有變體，底色依 D25 見待決問題 UI-7，已結案）；新建於 frontend/src/features/task-management/task-list/task-status-badge.tsx
   │  │  │  └─ TaskRowActions        design/system/components/button.md：沿用 frontend/src/components/ui/button.tsx（xs；「刪除」error-soft、「編輯」default 且 asChild 包 Link）；新建於 frontend/src/features/task-management/task-list/task-row-actions.tsx
   │  │  ├─ TaskTableSkeleton        design/system/components/skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx，組合新建於 frontend/src/features/task-management/task-list/task-table-skeleton.tsx（真的表頭加骨架列，UXC-08）
   │  │  ├─ TaskListEmpty            design/system/components/empty-state.md：沿用 frontend/src/components/ui/empty.tsx 並新增「表格儲存格」尺寸（見共用層異動）；業務組合新建於 frontend/src/features/task-management/task-list/task-list-empty.tsx（尚無任務／找不到符合條件兩種文案）
   │  │  └─ TaskListLoadError        design/system/components/empty-state.md 的 .error-row 接法：沿用 components/ui/empty.tsx 的同一個尺寸，標題用 error 色；「重試」用 components/ui/button.tsx 的 outline 並支援 loading；新建於 frontend/src/features/task-management/task-list/task-list-load-error.tsx（列表或輸出類型名單讀不到都畫這一列）
   │  └─ TaskListPagination          design/system/components/pagination.md：沿用 frontend/src/components/ui/pagination.tsx，組合新建於 frontend/src/features/task-management/task-list/task-list-pagination.tsx（共 N 筆、每頁筆數下拉、上一頁、頁碼最多五顆、下一頁）
   └─ DeleteTaskDialog              design/system/components/modal.md：沿用 frontend/src/components/ui/dialog.tsx，組合新建於 frontend/src/features/task-management/task-list/delete-task-dialog.tsx（alertdialog；點遮罩不關；送出中鎖住）
```

通知不在這棵樹裡：頁面不放自己的 Toast Provider，一律經 `frontend/src/features/app-shell/toast-store.ts` 的 `showToast`（`design/system/components/toast.md`，沿用 `frontend/src/components/ui/toast.tsx`），帶 `placement: "bottom-end"`。外殼只有一則通知，新的取代舊的。

非畫面的 hooks（新建，放 `frontend/src/features/task-management/task-list/`）：

| Hook                      | 職責                                                                                                                                                                                                                                                                                                                                                                                     |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `use-task-list-params.ts` | 解析與寫回網址上的六個條件，並換算成 API 參數（`page` → `offset`）；關鍵字輸入框的文字由它持有，限 200 字，停頓 300 毫秒（與使用者管理同一個值）後才寫回網址；每次寫入都是取代；改條件歸 1 頁；持有「剛切換語言」的一次性標記，頁次超出時依它回第一頁或停在最後一頁（見「頁次超出」）                                                                                                    |
| `use-task-list.ts`        | 等名單回來、網址整理完才呼叫 `useListTasks`；名單讀不到時不送列表，整區當成載入失敗，「重試」把名單與列表一起重讀（D21）；條件改變時保留目前的列（不閃回骨架）；回應顯示頁次超出時交給 `use-task-list-params.ts` 修正，那一次的空結果不畫成空狀態；四個端點任一個遇 `isAccessLoss` 都交給 `frontend/src/lib/use-access-loss.ts`，並把結果收成 `loading`、`ready`、`error`、`denied` 四種 |
| `use-delete-task.ts`      | 呼叫 `useDeleteTask`；把結果分成成功、被擋下（沒有刪除權限、`404`、不是草稿）、失敗、失去檢視權限四種，各自決定通知與是否重讀（見「`deleteTask` 的回應分類」）                                                                                                                                                                                                                           |
| `use-task-list-access.ts` | 呼叫 `useGetTaskListAccess`，供「新增任務」顯不顯示                                                                                                                                                                                                                                                                                                                                      |

### 共用層異動

| 檔案                                                                                                                                                     | 異動                                                                                                                                                                                                                                                                                                                                                           | 為什麼                                                                                                                                                                                    |
| :------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/features/app-shell/blocked-notice-state.ts`                                                                                                | `blockedNoticeKinds` 加第四個 `taskListView`；`frontend/src/lib/i18n/locales/{zh-TW,en}/appShell.json` 的 `blocked` 加 `taskListView`（無權限檢視任務列表／No permission to view the task list）                                                                                                                                                               | 儀表板被帶回時要顯示這一句；儀表板已經畫 `BlockedNotice`，不必改儀表板頁                                                                                                                  |
| `frontend/src/lib/route-paths.ts`                                                                                                                        | 加新增任務位址 `/task-management/task-new` 與前往任務詳情的連結產生函式 `/task-management/task-detail?task_id=<id>`（只組字串，不判斷誰能去；兩個位址取自 `docs/prototype/navigation.mdx` 的 Outgoing，見決策 12）                                                                                                                                             | 本頁「新增任務」「編輯」「點任務列」都要連過去；目的頁由 03-02、03-03 建，見 D7                                                                                                           |
| `frontend/src/lib/use-locked-submit.ts`（新建，自 `frontend/src/features/admin/user-management/dialog-lock.ts` 搬出 `useLockedSubmit` 與 `closeEvents`） | 結果型別自帶，不再引用 `use-user-actions`                                                                                                                                                                                                                                                                                                                      | 送出中鎖住所有出口（UXC-06）是使用者管理已有的、與本頁同一個概念；第二個 feature 要用，依 F5 往下搬，不複製。使用者管理改 import 新位置，行為不變                                         |
| `frontend/src/components/ui/empty.tsx`                                                                                                                   | 加「表格儲存格」尺寸：不畫虛線框與圖示，最寬 520px 置中，標題 20px／粗體                                                                                                                                                                                                                                                                                       | `design/system/components/empty-state.md` 的 `.empty-state-cell`，目前只有 panel 尺寸；本頁的三種空與錯誤都放在表格儲存格裡                                                               |
| `frontend/src/styles/theme.css`                                                                                                                          | 淺色區塊加三個語意名稱 `--official-run`、`--official-run-bg`、`--official-run-border`，分別指向 `tokens.css` 既有的 `--color-accent`、`--color-accent-bg`、`--color-accent-border`；`@theme inline` 對應加 `--color-official-run`、`--color-official-run-bg`、`--color-official-run-border`。深色區塊不寫，`tokens.css` 在深色主題已重新宣告 `--color-accent*` | 「正式標記」徽章的紫色（設計系統 `.badge-official`）。對照層的 `--accent` 已指向淺主色，與 `tokens.css` 的 `--color-accent` 同名不同義，所以另取名；只指向既有 token，不新增 token（D18） |
| `frontend/src/components/ui/badge.tsx`                                                                                                                   | `badgeVariantValues` 加 `official`，樣式只用上面三個語意名稱                                                                                                                                                                                                                                                                                                   | 設計系統 `.badge-official`；feature 不直接讀 `tokens.css`（design-token-mapping「元件只用語意變數且對照層不寫色值」；D18）。任務詳情與標記清單的階段徽章之後也用它                        |
| `frontend/src/app/router.tsx`                                                                                                                            | 註冊路由與 `handle`（`navKey: "taskManagement"`；`workspaceTab`：`kind: "taskList"`、`title: "workspaceTabs.pageName.taskList"`、`iconNavKey: "taskManagement"`、`identity: "viewState"`、`reportsUnsaved: false`）                                                                                                                                            | 見下方「工作頁籤的行為」                                                                                                                                                                  |

## 資料來源

operationId 與欄位名依 `api-contract.md`。API 的查詢參數是 camelCase，網址上的參數維持前述名稱，由前端換算（見下方「網址與 API 參數的換算」）。

| 區塊                                   | operationId                                                      | 查詢參數與快取鍵／失效時機                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :------------------------------------- | :--------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 列表（表格、分頁列、空狀態、載入失敗） | `listTasks`（hook `useListTasks`）                               | 參數：`keyword`（前端去掉前後空白、最多 200 字）、`outputType`、`annotationStage`、`status`、`limit`、`offset`；`Accept-Language` 由單一 HTTP 邊界帶，搜尋比對的語言取自它（D16）。每列：`id`、`name`（任務只有這一個名稱，不隨介面語言改變，Q1）、`outputTypes`（只有 key）、`annotationStage`（草稿是 `null`，顯示「未建立清單」）、`status`、`updatedAt`、`canDelete`、`canViewDetail`（見下方「每列的兩個旗標」）；另有 `total`、`totalPages`、`nextOffset` 等分頁欄位。快取鍵含全部送出的參數與目前語言（語言切換要重查）。第一個 `listTasks` 要等名單回來、網址整理完才送，因為後端對無效值一律回 `422`。刪除成功後使整組 `listTasks` 失效 |
| 輸出類型篩選與標籤                     | `getTaskOutputTypeCatalog`（hook `useGetTaskOutputTypeCatalog`） | 不帶參數；回 `outputTypes: [{ key, name, group }]`，`name` 依 `Accept-Language`，`group` 是標籤顏色分組（`single`、`scoring`、`sequence`、`relation`、`pairs`，缺漏用預設群組）。快取鍵含語言。名單與順序來自後端設定檔，前端不寫死八種（Hard Rule 5，D2）。列只回輸出類型的 key，顯示名稱一律查這份名單。讀不到時不降級，整區當成列表載入失敗（D21，見「畫面狀態」）                                                                                                                                                                                                                                                                            |
| 「新增任務」顯不顯示                   | `getTaskListAccess`（hook `useGetTaskListAccess`）               | 不帶參數；回 `canCreateTask`，那一格關閉時是 `false`、不是拒絕。獨立於列表，所以列表載入失敗或改條件時按鈕照實顯示、不閃。查詢鍵含登入者 ID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 刪除確認視窗的「刪除」                 | `deleteTask`（語意是移到封存，成功 `204` 無 body，D17）          | 路徑參數：`taskId`。成功：使整組 `listTasks` 失效、網址的 `page` 歸 1、顯示成功通知。其餘回應見下方「`deleteTask` 的回應分類」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### 讀取設定與快取

- 三個讀取（`listTasks`、`getTaskOutputTypeCatalog`、`getTaskListAccess`）用同一組設定：
  - 每次掛載重新檢查（`staleTime` 為 0）：已讀過的頁籤先畫快取、同時重查，就是 07-02 §切換頁籤與狀態還原 第 3 條的「先顯示上次的內容，同時重新檢查」。
  - 視窗回焦與重新連線都不重查：三個讀取沿用全站預設（`frontend/src/app/query-client.ts` 已把 `refetchOnWindowFocus`、`refetchOnReconnect` 設為關閉，#1012／PR #1023），本頁不在每個查詢逐一覆寫，比照個人設定與角色設定（clarification P4、P7，#1012）：07-02 §權限或資料失效 第 4 條只在切回頁籤時重新檢查。
  - 快取活到頁籤關閉，不採預設的五分鐘回收：閒置的頁籤切回時，要靠列表、名單與 `canCreateTask` 的快取畫上次的內容；被回收就會畫成骨架，違反「已載入過的頁籤不顯示載入中」（07-02-S20）。
- 改條件、換頁、語言切換時，列表與名單都沿用上一份結果直到新的回來，不閃回骨架（S14）；語言切換後新語言的名單回來之前，標籤與篩選器的選項先沿用上一個語言的名稱。
- 失去權限（任一個端點回 `403 PERMISSION_DENIED`）時，只移除發現失權的這一頁、目前條件的那一筆 `listTasks` 快取；名單、`canCreateTask` 與其他條件的 `listTasks` 快取不動。理由：別的任務列表頁籤（例如 Q2 那個帶條件的頁籤）切回時，07-02 §權限或資料失效 第 5 條與 07-02-S28 要它先畫上次的內容、重查後才換成無權限畫面，整組清掉會讓它切回時只剩骨架。已知失權的這一頁本來就不再畫任何任務：新開的頁籤重查期間畫骨架，已開著的換成無權限畫面（見「工作頁籤的行為」）。
- 介面文字的來源（P4）：輸出類型的名稱取自名單，是「介面文字取自語言檔」的例外（Hard Rule 5；例外由 planner 寫進 frontend-i18n 的 delta）。狀態、標記階段（含「未建立清單」）與其餘字面都取自前端語言檔 `taskList`，逐字照規格 03-01 Q31。後端 `statuses.py` 另有一份同樣的狀態與標記階段文字供搜尋比對（D15），兩份與 Q31 一致由 `tasks.md` 的比對測試把關。

### 每列的兩個旗標

兩個旗標都只描述呼叫者自己，由後端算好。前端只讀布林，不自己用系統角色、任務角色、權限矩陣或任務狀態推，點擊時也不再送請求。

| 旗標            | 為真的條件                                                                                                                                                                                                                                     | 畫面                                                                                                                                       |
| :-------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `canDelete`     | 任務是草稿，且呼叫者是系統管理員或該任務的有效專案負責人；不看「刪除草稿任務」那一格（D3，那一格尚未啟用）                                                                                                                                     | 為假時整顆「刪除」不畫，只剩「編輯」                                                                                                       |
| `canViewDetail` | 呼叫者在該任務有有效的專案負責人或審核員角色，**而且**權限矩陣「檢視任務詳情」那一格對那個任務角色開著（Q3）。判定在後端，經 #1019 的任務層授權（讀任務成員身分，再判任務層權限格）；本單以 blocked-by 排在 #1019 之後，前端不為它多做任何判斷 | 為假時點任務列或「編輯」停在本頁並顯示「無權限檢視任務詳情」。標記員、沒有任務角色的系統管理員，以及那一格被關掉的專案負責人或審核員都是假 |

### `deleteTask` 的回應分類

前端靠 `code` 分，不靠 HTTP 狀態：

| 回應                                                                                   | 畫面                                                                                                                                                                                  |
| :------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 成功（`204`）                                                                          | 視窗關閉、任務從列表消失、回到第 1 頁、成功通知「任務已移至封存」                                                                                                                     |
| `403 PERMISSION_DENIED`：「檢視任務列表」那一格被關掉                                  | 視窗關閉、任務不變、整個內容區換成無權限畫面（不是通知，Q33）                                                                                                                         |
| `403 TASK_DELETE_FORBIDDEN`：沒有刪除權限；任務同時不是草稿時也是這個                  | 視窗關閉、錯誤通知「無權限刪除任務」、重讀列表（S61）                                                                                                                                 |
| `404 NOT_FOUND`：任務不存在、已被移到封存，或呼叫者在那個任務已沒有任何有效角色（D13） | 視窗關閉、錯誤通知「無權限刪除任務」、重讀列表；重讀後那一列若已不在範圍內就自然消失（D20）                                                                                           |
| `409 TASK_NOT_DRAFT`                                                                   | 視窗關閉、錯誤通知「此任務狀態不允許刪除」、重讀列表（S75）                                                                                                                           |
| 逾時、連不上、`5xx`、其他錯誤                                                          | 視窗關閉、錯誤通知「刪除未完成，任務仍在列表上，請重試」（不自動消失）、不重讀：任務本來就在列表上，重讀若也失敗會把列表換成載入失敗，違反 S43 與規格 03-01 §空狀態與載入失敗 第 5 條 |

- 被擋下的三種（`TASK_DELETE_FORBIDDEN`、`404`、`TASK_NOT_DRAFT`）比照失敗關閉視窗並顯示通知，另外重讀列表，讓不能刪的列依規格 03-01 §任務列的欄位 第 6 條不再顯示「刪除」（D19）。
- `404` 一律顯示「無權限刪除任務」：D13 之後前端分不出「任務已不在」與「沒有任何角色」兩種 `404`，而 S61 要這一句，也不必另創文案（D20）。

### 網址與 API 參數的換算

| 網址          | API               | 換算                                                                                                                                                                                |
| :------------ | :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keyword`     | `keyword`         | 前端去掉前後空白，最多 200 字（輸入框加上限）；空字串不送                                                                                                                           |
| `output_type` | `outputType`      | 名單回來且值在名單內才送                                                                                                                                                            |
| `run_stage`   | `annotationStage` | 只送 `dry_run`、`official_run`                                                                                                                                                      |
| `status`      | `status`          | 同名，值是五個狀態 key                                                                                                                                                              |
| `limit`       | `limit`           | 同名                                                                                                                                                                                |
| `page`        | `offset`          | `offset = (page - 1) × limit`；上一頁、下一頁用回應的 `nextOffset` 與 `offset - limit`，點頁碼 N 跳頁由前端換算，頁碼總數取自回應的 `totalPages`（D14：A3 的 P1，不必為 A3 開例外） |

- 後端對無效值一律回 `422`，所以網址上的無效值要先整理（忽略並以取代方式更新網址）再送；第一個 `listTasks` 等名單回來才送，名單讀不到時不送（D21）。
- 頁次超出時回應是空 `items`（`offset` 大於等於 `total` 時不回 `404`）：依「網址上的查詢條件」的「頁次超出」回第一頁或停在最後一頁並重新請求，網址以取代方式更新。
- 失權判斷不能只看 `listTasks`：四個端點都可能回 `403 PERMISSION_DENIED`（那一格被關掉），任一個遇到都走同一條失權路徑（`isAccessLoss` 交給 `useAccessLoss`）；沒有被擋下的其他讀取不顯示成載入失敗。快取怎麼移除見「讀取設定與快取」。

## 狀態管理

| 種類             | 放哪裡                                          | 內容                                                                                                                                                                                                   |
| :--------------- | :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 伺服器狀態       | TanStack Query（生成的 hooks）                  | 列表、輸出類型名單、新增任務的權限、刪除。三個讀取的重查與快取設定見「讀取設定與快取」；重試用 `refetch`，不另存失敗旗標                                                                               |
| URL 狀態         | `useSearchParams`，經 `use-task-list-params.ts` | 六個查詢條件。可分享、可重新整理還原、是工作頁籤的檢視狀態                                                                                                                                             |
| 純 UI 狀態       | 元件 local state                                | 搜尋框尚未套用的輸入文字、刪除確認視窗開關與它指向的那一列、哪個按鈕開的視窗（關閉時焦點回去）、「剛切換語言，頁次超出時停在最後一頁」的一次性標記                                                     |
| 跨頁的一次性資訊 | router state                                    | 資料集分析被擋下的說明（由 `BlockedNotice` 讀取）；從任務詳情被退回的 `taskDetailDenied`（本頁讀到後顯示錯誤通知「無權限檢視任務詳情」，再以取代的方式清掉，D7）。不進網址，重新整理、上一頁都不再出現 |
| 工作頁籤的標記   | `features/app-shell` 的頁籤 store               | 這次到達是否新開（`useActiveTabFresh`）、是否停在無權限畫面（`useActiveTabBlocked`、`reportBlocked`）、移除頁籤（`removeTab`）、結束新開標記（`consumeFresh`）                                         |

不需要全域 store：任務列表沒有跨頁要共用的客戶端資料，查詢快取與頁籤 store 已涵蓋。

mutation 成功後的失效：刪除成功使整組 `listTasks` 失效；不動 `getTaskListAccess` 與輸出類型名單。儀表板目前沒有任務區塊，沒有要連動失效的查詢（之後儀表板的任務區塊上線時要加入這個清單，記在 #733）。

## 工作頁籤的行為

任務列表宣告成一種頁籤，宣告寫在路由的 `handle.workspaceTab`，頁籤層不列舉頁面種類：

| 項目   | 值                                                                                                         | 依據                                             |
| :----- | :--------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| 種類   | `taskList`                                                                                                 | 07-02 §頁籤的標題 第 2 條                        |
| 標題   | 只顯示頁面名稱，沒有小標籤；中文「任務列表」、英文 `Task List`，用既有的 `workspaceTabs.pageName.taskList` | 07-02 Q20；03-01 Q31                             |
| 圖示   | 任務管理導覽項的圖示                                                                                       | 07-02 §頁籤列                                    |
| 同一性 | 完整檢視狀態：路徑加上排序後、去掉預設值的查詢條件（D5）                                                   | 07-02 §開啟頁籤與去重 同一性規則「其餘所有頁面」 |
| 未儲存 | 不回報                                                                                                     | 這一頁沒有可編輯的內容                           |

行為：

- **去重**：網址正規化後（預設值不寫、無效值已整理）與另一個已開頁籤相同時，點側欄只是切過去。從側欄來的網址不帶條件，所以只會對到「沒有任何條件」的那一個頁籤；只開著帶條件的頁籤時，依 07-02 的同一性不算已開著，側欄會新開一個不帶條件的頁籤（Q2）。
- **頁籤內改條件撞到另一個頁籤**：依 07-02 §開啟頁籤與去重 第 4 條，切到那個頁籤、原頁籤維持原狀並顯示頁籤層的說明（D5）。這是頁籤層既有行為，本頁只需保證每次改條件都是一次取代導覽，且搜尋輸入要等停頓後才寫網址，避免輸入到一半就被切走。
- **切回還原**：頁籤只記網址。切回時重新掛載頁面，由網址還原六個條件，捲動位置由頁籤層還原；先畫快取中的上次列表、不畫骨架，同時重查（見「讀取設定與快取」）。重查發現沒有權限，才把內容換成無權限畫面。
- **新開的頁籤進不去**：這次到達才新開、且「檢視任務列表」被拒（重查後仍是拒絕）→ 重查期間一律畫骨架（不畫快取的舊內容）；結果是拒絕就 `removeTab`（不推進最近關閉清單）並以取代方式導向儀表板，router state 帶 `taskListView`。做法與個人設定頁一致，`frontend/src/lib/use-access-loss.ts` 的 `outcome` 決定走哪條。只開著帶條件的頁籤時點側欄「任務管理」也走這一條：新開的不帶條件頁籤被移除，帶回儀表板並顯示「無權限檢視任務列表」，帶條件的頁籤不動（Q2）。
- **已開著的頁籤失權**：內容區換成無權限畫面（`BlockedScreen`，kind `denied`），頁首、擋下說明、工具列、表格、分頁列都不畫；頁籤標成 blocked，不自動關閉；切回時先畫無權限畫面再重讀，重讀成功（那一格又被打開）就恢復列表並取消 blocked 標記。
- **帶條件的頁籤在別處失權之後切回**（Q2）：失權是在另一個頁籤發現的，這個頁籤沒有被標成 blocked，快取也還在（失權只移除發現的那一頁目前條件的快取），所以照「切回還原」先畫上次的列表、同時重查；重查是拒絕就換成無權限畫面並標成 blocked，不自動關閉、不帶回儀表板（07-02 §權限或資料失效 第 5 條、07-02-S28）。
- **失權畫面的字**（逐字，規格 03-01 §誰看得到哪些任務 第 10 條、Q31）：標題「無法開啟任務列表」／Can't open the task list；說明「目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。」／Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.；返回「回儀表板」／Back to Dashboard，連到儀表板。畫面不得出現任何任務名稱、筆數或快取內容。
- **停在頁籤上時被擋下**（Q33）：搜尋、篩選、換頁、改每頁筆數、重試的讀取遇 403，與刪除送出遇「那一格關掉」，都走同一條失權路徑：移除這一頁目前條件的那一筆 `listTasks` 快取、關掉開著的確認視窗、換成無權限畫面；不顯示成載入失敗或空列表；重試後也不是再畫一次載入失敗。
- **兩個以上的任務列表頁籤同時失權**：各自獨立；切到哪個、哪個先重查。

## 畫面狀態

下列每一塊都有四種狀態。「無權限」在這一頁只有兩種含意：整頁被擋下（檢視那一格關掉），以及局部的操作被擋下（刪除、看不了詳情）。

### 列表區（表格加分頁列）

| 狀態                                    | 呈現                                                                                                                                                                                                                                                                                                                                  |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| loading（第一次）                       | 頁首、工具列、表頭照常畫，表格內是骨架列（五列，每格的灰條寬度貼近該欄的文字，操作欄是兩顆小按鈕大小），不畫分頁列；表格容器標 `aria-busy`，另有只給輔助技術讀的「載入中」。這不是「尚無任務」也不是載入失敗（S70）。名單與列表都回來才換掉骨架。搜尋框、篩選器此時可以操作；輸出類型篩選器在名單回來之前只有「全部輸出類型」一個選項 |
| loading（改條件、換頁、語言切換後重查） | 表格保留目前的列，新結果回來才換掉，不退回骨架（S14）；分頁列照舊顯示。頁次超出那一次的空結果也不換掉目前的列（見「頁次超出」）                                                                                                                                                                                                       |
| loading（重試）                         | 錯誤列裡的「重試」按鈕顯示載入中並停用，整列錯誤畫面維持到結果回來；名單與列表一起重讀（D21）                                                                                                                                                                                                                                         |
| error（讀不到，非權限）                 | 列表或輸出類型名單任一個讀不到（D21）：表頭保留，表格內一列錯誤：標題「任務列表載入失敗」（錯誤色）、說明「請重試或稍後再回到任務列表。」、「重試」。不畫分頁列。絕不畫成空資料（S34），名單讀不到時也不退成標籤只剩 key 的列表。不顯示後端的 `message`；這一列沒有放追蹤碼的位置，規格也沒寫，所以不放                               |
| empty：尚無任務                         | 沒有任何條件（去空白後的關鍵字與三個篩選都沒有）且總筆數為 0：表頭保留，表格內「尚無任務」與「你目前沒有任何任務。建立第一個任務以開始標記工作流程。」，不放第二顆「新增任務」，不畫分頁列。「建立新任務」那一格關掉時說明只留「你目前沒有任何任務。」（S74）                                                                         |
| empty：找不到符合條件                   | 有任何條件且總筆數為 0（包括完全沒有任務卻帶著條件進來，S71）：表格內「找不到符合條件的任務」與「請調整搜尋條件或清除篩選，重新查詢。」加「清除所有篩選」；不畫分頁列                                                                                                                                                                 |
| 無權限（403 `PERMISSION_DENIED`）       | 整頁：新開頁籤導向儀表板，已開著的頁籤換成無權限畫面（見上節）。這一頁不再畫任何任務；快取的移除見「讀取設定與快取」                                                                                                                                                                                                                  |
| 欄位被遮蔽                              | 沒有。這一頁不含標記結果與標準答案（S68）；每列只有名稱、輸出類型、標記階段、狀態、更新時間。骨架、錯誤與無權限畫面都不含任何任務或資料集辨識資訊                                                                                                                                                                                     |

### 列上的操作

| 狀態                           | 呈現                                                                                                                                                                                         |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 「刪除」                       | 只有 `canDelete` 為真才畫（草稿，且使用者是該任務的專案負責人或系統管理員）；其他列整顆不畫（不是停用，Q30），只剩「編輯」。前端不自己用角色與狀態推斷                                       |
| 點任務列或「編輯」，看不了詳情 | `canViewDetail` 為假（沒有專案負責人或審核員角色，或那個任務角色的「檢視任務詳情」那一格被關掉，Q3）：停在本頁，右下角錯誤通知「無權限檢視任務詳情」（錯誤、不自動消失、可手動關閉）；不跳頁 |
| 點任務列或「編輯」，看得了     | `canViewDetail` 為真：右下角提示通知「前往任務詳情…」（提示，約 5 秒自動消失），然後前往                                                                                                     |
| 修飾鍵點擊                     | 按住 Ctrl、⌘ 或用中鍵點「編輯」、任務名稱連結時不攔截，交給瀏覽器開新的瀏覽器分頁，也不顯示「前往任務詳情…」（Ready gate 裁定、07-02 §開啟頁籤與去重 第 5 條）                               |

### 刪除確認視窗

| 狀態   | 呈現                                                                                                                                                                                                                                                                                              |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 開啟   | 標題「確認刪除任務」，內文「將「〈任務名稱〉」移到封存？移到封存後不會再出現在任務列表。」，按鈕「取消」「刪除」（刪除用破壞性樣式）；焦點落在「取消」（與原型一致，`design/system/design-gaps.md` G-45 的複核寫「焦點留在『取消』」），不承諾可以復原；Esc、「取消」關閉且任務不變；點遮罩不關閉 |
| 送出中 | 「刪除」顯示載入中，「取消」「刪除」、Esc、右上角關閉都不能用，用同步旗標擋住同一輪渲染前的第二次送出（UXC-06）                                                                                                                                                                                   |
| 錯誤   | 視窗關閉，錯誤通知（見「`deleteTask` 的回應分類」）                                                                                                                                                                                                                                               |
| 無權限 | 「那一格被關掉」（`PERMISSION_DENIED`）：視窗關閉並換成無權限畫面；「沒有刪除權限」（`TASK_DELETE_FORBIDDEN` 或 `404`）：視窗關閉、通知「無權限刪除任務」並重讀列表                                                                                                                               |

### 「新增任務」

| 狀態    | 呈現                                                                                                 |
| :------ | :--------------------------------------------------------------------------------------------------- |
| loading | 權限讀取回來之前不畫這顆按鈕（不是停用的樣子），工具列其餘照畫；按鈕在最右端，出現時不推動其他控制項 |
| error   | 權限讀取失敗時不畫按鈕，列表照常；使用者按列表的「重試」或重新整理時一併重讀                         |
| empty   | 不適用                                                                                               |
| 無權限  | 「建立新任務」那一格不允許：整頁都不畫這顆按鈕，包括空狀態裡                                         |

### 表單驗證與送出中

搜尋框與三個篩選器不做驗證，輸入的空白視為沒有條件（不寫進網址，也不讓「清除篩選」出現，S22）；網址上的無效值由上面「網址上的查詢條件」處理。刪除是唯一的送出，防重複見確認視窗。

### 擋下說明與通知

| 項目                       | 呈現                                                                                                                                                                                 |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 資料集分析被擋下而落在本頁 | 頁首下方、工具列上方一則 info 樣式的說明（`BlockedNotice`），文案由 07-01 定，只出現一次，重新整理後不再出現；失權畫面出現時不畫它（D22）                                            |
| 儀表板被帶回               | 儀表板頁首下方的 `BlockedNotice`「無權限檢視任務列表」，只出現一次；資料集分析被擋下又失權時也只顯示這一句（D6）                                                                     |
| 從任務詳情被退回           | 右下角錯誤通知「無權限檢視任務詳情」（不自動消失），由 router state `taskDetailDenied` 觸發，只出現一次（D7）                                                                        |
| 通知                       | 外殼唯一的通知，放視窗右下角、寬度 767 以下在底部導覽上方；成功 3 秒（只有「任務已移至封存」）、提示 5 秒（只有「前往任務詳情…」）、錯誤不自動消失、都有關閉鈕；這一頁沒有警告類通知 |

## design token 對應

只用語意 token（`design/system/tokens/tokens.css` 與 `data-palette.css`），經 `frontend/src/styles/theme.css` 的對照層取用，不寫色碼、不自訂間距。原型的副標、更新時間等次要文字用已淘汰的別名 `--color-text-soft`，前端一律用正式名稱 `--color-ink-muted`（`openspec/specs/design-token-mapping/spec.md`「前端不得使用已淘汰的 token 別名」；淺色同值）。

| 用途                                 | token                                                                                                                                                                                                                                                                                        |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 頁面底色、表格卡片底色               | `--color-surface`、`--color-white`                                                                                                                                                                                                                                                           |
| 主標題（襯線）、副標題               | `--font-serif-display`、`--color-ink`；副標 `--color-ink-muted`                                                                                                                                                                                                                              |
| 頁面內距、區塊間距、工具列元件間距   | `--space-lg`、`--space-md`、`--space-sm`、`--space-xs`；手機底部留白 `--space-xl`                                                                                                                                                                                                            |
| 表格卡片外框與圓角                   | `--color-border`、`--radius-lg`                                                                                                                                                                                                                                                              |
| 表頭文字與底色                       | `--color-ink-muted`、`--color-slate-50`、`--color-border`                                                                                                                                                                                                                                    |
| 表格列分隔線、列 hover 底色          | `--color-border-muted`、`--color-slate-50`；`--dur-fast`                                                                                                                                                                                                                                     |
| 任務名稱、更新時間                   | `--color-ink`；`--color-ink-muted`                                                                                                                                                                                                                                                           |
| 輸入框與下拉框外框、焦點環           | `--color-border-control`、`--color-primary`、`--radius-md`                                                                                                                                                                                                                                   |
| 「清除篩選」「清除所有篩選」「重試」 | `--color-border`、`--color-ink-muted`、hover `--color-primary`、`--color-ink`                                                                                                                                                                                                                |
| 「新增任務」「編輯」                 | `--color-primary`、`--color-on-cta`                                                                                                                                                                                                                                                          |
| 「刪除」（列上與視窗內）             | `--color-error`、`--color-error-bg`、`--color-error-border`；視窗內實心樣式字色 `--color-on-cta`                                                                                                                                                                                             |
| 輸出類型標籤（五個色群組與預設）     | `--data-task-type-single-*`、`-sequence-*`、`-relation-*`、`-pairs-*`、`-scoring-*`（fg／bg／border）；預設群組 `--color-ink-muted`、`--color-slate-50`、`--color-border`                                                                                                                    |
| 狀態徽章                             | 草稿與試標中：`Badge` 的 neutral，經對照層是 `--color-ink-muted`／`--color-border-muted`／`--color-border`（原型 `.badge-draft` 的底色是 `--color-slate-50`，依 D25 沿用 neutral，見待決問題 UI-7）；等待 IAA 確認 `--color-warning*`；正式標記中 `--color-info*`；已完成 `--color-success*` |
| 標記階段徽章                         | 試標與未建立清單：`Badge` 的 neutral（同上，依 D25 沿用 neutral，見 UI-7）；正式標記：`Badge` 的 `official` 變體，經對照層 `--official-run`、`--official-run-bg`、`--official-run-border` 指向 `--color-accent`、`--color-accent-bg`、`--color-accent-border`（D18）                         |
| 分頁按鈕、目前頁、停用               | `--color-border`、`--color-ink`；目前頁 `--color-primary` 底加 `--color-on-cta` 字；hover `--color-primary-soft-bg`、`--color-primary-strong`；停用降低不透明度                                                                                                                              |
| 分頁資訊文字                         | `--color-ink-muted`；字級 `--text-meta`                                                                                                                                                                                                                                                      |
| 空狀態與錯誤列標題、說明             | 標題 `--color-ink`（錯誤列 `--color-error`）；說明 `--color-ink-muted`；字級 20px 標題照 `empty-state-cell`（沿用元件，不另寫值）                                                                                                                                                            |
| 骨架                                 | 沿用 `skeleton.md`：`--color-slate-50` 底加 `--color-border` 掃光                                                                                                                                                                                                                            |
| 確認視窗                             | `--z-modal`、`--radius-xl`、`--shadow-xl`、`--color-white`、`--space-lg`；標題 `--color-ink`，內文 `--color-ink-muted`                                                                                                                                                                       |
| 通知                                 | `--z-toast`、`--radius-md`、`--shadow-md`；四個語意色組                                                                                                                                                                                                                                      |
| 字級                                 | 主標題 `--text-h2`（與儀表板、個人設定頁的頁首一致）、內文 `--text-caption`、表頭與徽章 `--text-label`、分頁資訊 `--text-meta`                                                                                                                                                               |

需要新語意時列為待決問題，不自己發明：「正式標記」的紫色已由 D18 定案為對照層的一組語意名稱，目前沒有其他新語意。

## 響應式與 a11y

斷點依 `design/system/brand.md`：手機 `max-width: 767px`、桌面 `min-width: 768px`、小螢幕 `max-width: 420px`（工具列的「新增任務」會撐滿）；內容最大寬度 1280px。

- **工具列**：桌面是一列：三個篩選器、「清除篩選」、搜尋框靠它們右邊，「新增任務」在最右；放不下時換行，不重疊。手機改為垂直堆疊、全寬；「清除篩選」只在有條件時出現，靠左且不撐滿；「新增任務」在最下面，768–421 靠右、420 以下撐滿。
- **表格**：任何寬度都保留六欄。欄位放不下時表格容器可以橫向捲動，但整頁不出現橫向捲軸；輸出類型標籤在儲存格內換行（儲存格寬度上限 280px），不截斷、不重疊。
- **分頁列**：桌面左邊是「共 N 筆 · 第 X / Y 頁」與每頁筆數，右邊是上一頁、頁碼、下一頁；手機放不下時換行，資訊不重疊。
- **通知與擋下說明**：通知右下角，手機在底部導覽之上不被擋住（S67）。
- **鍵盤**：Tab 順序是篩選器、清除、搜尋、新增任務、各列（名稱連結、刪除、編輯）、分頁。整列可點但不攔截 Tab；整列的點擊是滑鼠的方便，鍵盤用名稱欄的連結與「編輯」。「刪除」開啟的視窗是 `alertdialog`，焦點落在「取消」，Tab 在視窗內循環，關閉後焦點回到按下的那顆「刪除」；若那一列已消失，回到表格。
- **標籤與名稱**：搜尋框的名稱是「搜尋任務名稱、輸出類型、標記階段與狀態」（提示文字只有「搜尋」）；三個篩選器依序是「依輸出類型篩選」「依標記階段篩選」「依狀態篩選」；工具列區域「任務搜尋與篩選」；表格「任務列表」；分頁的兩顆箭頭「上一頁」「下一頁」；每一列的輸出類型標籤整組讀成「輸出類型：實體辨識、關係識別」；英文逐字見規格 03-01 Q31。**所有 aria-label 都走語言檔**，不寫死中文（原型的缺陷，不要照搬）。
- **焦點**：新開頁籤進入時焦點照外殼既有的規則；失權畫面出現時焦點移到它的標題；刪除成功後焦點回到「新增任務」或第一列，原則同使用者管理的刪除後落點。
- **對比與色彩**：輸出類型、狀態、階段都以文字標籤表達，顏色只是輔助（S39）；用 token 對比已由設計系統驗過，不另外調。
- **動態**：骨架與轉場在 `prefers-reduced-motion` 下停用動畫。

## 版面與控制項對照

視窗寬度用 1470 與 390 驗收。原型視圖 ID 見「Prototype 對照」；原型沒畫的區塊，來源寫規格條文或 clarification 的決議。

### 頁首

| 斷點      | 預期                                                                                                                                                 | 原型視圖                                                                  |
| :-------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ |
| 桌面 1470 | 主標題「任務列表」與副標題「查看與管理所有標記任務」在內容區左上，標題在上、副標題在下；頁首下方沒有額外的右側按鈕（「新增任務」在工具列，不在頁首） | `task-management/task-list#state-default`                                 |
| 手機 390  | 同樣上下堆疊靠左，內容區左右內距比桌面窄                                                                                                             | `task-management/task-list#state-default`                                 |
| 手機 390  | 主標題與副標題完整顯示、不截斷，副標題過長時換行；頁首與工具列之間只有在資料集分析被擋下時才多一則說明                                               | `task-management/task-list#state-default`；規格 03-01 §頁面的內容 第 6 條 |

### 工具列

| 斷點      | 預期                                                                                                                                     | 原型視圖                                                                                        |
| :-------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| 桌面 1470 | 同一列由左到右：輸出類型、標記階段、狀態三個下拉，「清除篩選」，搜尋框；「新增任務」在列的最右端。搜尋框寬度不超過 280px                 | `task-management/task-list#state-default`                                                       |
| 桌面 1470 | 沒有條件時「清除篩選」不可見也不可聚焦，但位置保留，搜尋框不因它出現或消失而左右移動                                                     | `task-management/task-list#state-default`；`design/system/components/list-toolbar.md` §適用狀態 |
| 桌面 1470 | 建立新任務那一格關掉時，列的最右端沒有任何按鈕，其餘控制項位置不變                                                                       | 原型沒畫，規格 03-01 §頁面的內容 第 7 條                                                        |
| 手機 390  | 垂直堆疊且全寬：三個下拉、（有條件時才有的）「清除篩選」靠左、搜尋框、「新增任務」；「新增任務」撐滿寬度。沒有條件時「清除篩選」不佔高度 | `task-management/task-list#state-default`（`task-list.html` 的小螢幕規則）                      |
| 手機 390  | 資料集分析被擋下的說明出現在頁首與工具列之間，寬度與內容區同寬                                                                           | 原型沒畫，規格 03-01 §頁面的內容 第 6 條                                                        |

### 表格

| 斷點       | 預期                                                                                                                                                          | 原型視圖                                                                          |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------- |
| 桌面 1470  | 欄位由左到右：任務名稱、輸出類型、標記階段、狀態、更新時間、操作；任務名稱粗體；更新時間顯示 YYYY-MM-DD，靠左不換行；操作欄「刪除」在左、「編輯」在右，同一列 | `task-management/task-list#state-default`                                         |
| 桌面 1470  | 輸出類型欄寬度不超過 280px，三個以上標籤在格內換行，不截斷、不重疊；整頁沒有橫向捲軸                                                                          | `task-management/task-list#state-default`                                         |
| 桌面 1470  | 不是草稿或沒有刪除權限的列，操作欄只有「編輯」，沒有停用的「刪除」                                                                                            | `task-management/task-list#role-task-role`                                        |
| 桌面 1470  | 切換成英文後，每一列的任務名稱與切換前相同；輸出類型標籤、標記階段與狀態徽章換成英文                                                                          | `task-management/task-list#state-default`（原型會依語言換任務名稱，見已核可例外） |
| 手機 390   | 整頁沒有橫向捲軸；表格在自己的容器內可左右捲動，六欄資訊不重疊；輸出類型標籤仍在格內換行                                                                      | `task-management/task-list#state-default`                                         |
| 桌面與手機 | 骨架狀態：表頭照常，下面是五列灰條；沒有分頁列                                                                                                                | 原型沒畫，規格 03-01 §空狀態與載入失敗 第 7 條                                    |

### 空狀態與錯誤

| 斷點      | 預期                                                                                                                    | 原型視圖                                                                                   |
| :-------- | :---------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| 桌面 1470 | 三種情況都在表頭下方的一列內置中顯示；內容寬度不超過 520px；標題比說明大且粗；表頭仍在；分頁列整條不在                  | `task-management/task-list#param-view-empty`、`#state-filtered-empty`、`#param-view-error` |
| 桌面 1470 | 錯誤列的標題用錯誤色，附「重試」；篩不到的有「清除所有篩選」；尚無任務的沒有任何按鈕                                    | 同上                                                                                       |
| 桌面 1470 | 輸出類型名單讀不到、列表讀得到時，表格內同樣是「任務列表載入失敗」那一列與「重試」，不是標籤只剩 key 的列表；沒有分頁列 | `task-management/task-list#param-view-error`；clarification D21                            |
| 手機 390  | 同樣在表格容器內置中，文字不被截斷，按鈕不超出容器                                                                      | 同上                                                                                       |
| 手機 390  | 表頭仍在表格容器內，分頁列整條不在                                                                                      | 同上                                                                                       |

### 分頁列

| 斷點      | 預期                                                                                                                                                                                            | 原型視圖                                                                       |
| :-------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- |
| 桌面 1470 | 左：「共 24 筆 · 第 1 / 2 頁」加「每頁顯示」與下拉（選項「20 筆/頁」「50 筆/頁」「100 筆/頁」）；右：上一頁、至多五顆頁碼、下一頁。第一頁時上一頁停用，最後一頁下一頁停用，只有一頁時兩顆都停用 | `task-management/task-list#state-default`（文案以規格 Q31 為準，見已核可例外） |
| 桌面 1470 | 用 `page` 大於總頁數的網址進入：顯示第 1 頁，分頁資訊是「第 1 / N 頁」，網址上沒有 `page`                                                                                                       | 原型沒畫此情境，規格 03-01-S20；clarification P1                               |
| 桌面 1470 | 在第 3 頁切換語言、新結果只有 2 頁：停在第 2 頁，分頁資訊是「… · Page 2 / 2」，網址上的 `page` 是 `2`                                                                                           | 原型沒畫此情境，規格 03-01-S66、Q25                                            |
| 手機 390  | 左右兩組放不下時換行，資訊不重疊；仍在表格卡片內、表格下方                                                                                                                                      | `task-management/task-list#state-default`                                      |
| 手機 390  | 上一頁、頁碼、下一頁與每頁筆數下拉都看得到、點得到，不被底部主導覽擋住                                                                                                                          | `task-management/task-list#state-default`；規格 03-01-S67                      |

### 刪除確認視窗與通知

| 斷點      | 預期                                                                                                   | 原型視圖                                                                                     |
| :-------- | :----------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| 桌面 1470 | 視窗置中，遮罩蓋住整頁；標題在上、內文在中、「取消」「刪除」在右下；「刪除」是紅色實心；點遮罩視窗不關 | `task-management/task-list#sim-delete-error`                                                 |
| 桌面 1470 | 通知在視窗右下角，距右與下各一個 `--space-lg`，寬度不超過 384px；錯誤通知有關閉鈕                      | `task-management/task-list#sim-delete-error`；`task-management/task-list#param-unauthorized` |
| 手機 390  | 視窗不超出視窗寬度；通知在底部主導覽之上，不被導覽擋住                                                 | 原型小螢幕規則；規格 03-01 §頁面的內容 第 5 條                                               |
| 手機 390  | 確認視窗的「取消」「刪除」都在視窗內看得到、點得到，不必捲動整頁                                       | 原型小螢幕規則；規格 03-01 §不同螢幕寬度的呈現 第 1 條                                       |

### 頁籤內的無權限畫面

| 斷點      | 預期                                                                                                                                                                                     | 原型視圖                                                                                                                |
| :-------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| 桌面 1470 | 內容區只有一張卡：標題「無法開啟任務列表」、說明、一顆「回儀表板」按鈕；沒有頁首、工具列、表格、分頁列；頁籤列仍在，該頁籤沒有被關閉                                                     | 原型沒畫，規格 03-01 §誰看得到哪些任務 第 10 條；版型同 `frontend/src/components/blocked-screen.tsx` 在個人設定頁的用法 |
| 桌面 1470 | 只開著帶條件的任務列表頁籤、停在儀表板的頁籤上，「檢視任務列表」被關掉後點側欄「任務管理」：停在儀表板，頁首下方一則「無權限檢視任務列表」；頁籤列的頁籤數與點之前相同，帶條件的頁籤仍在 | 原型沒畫，clarification Q2；規格 03-01 §誰看得到哪些任務 第 7 條                                                        |
| 桌面 1470 | 接著點那個帶條件的頁籤：先出現上次的列表，重查回來後內容區換成「無法開啟任務列表」那張卡，頁籤沒有關閉，也沒有被帶回儀表板                                                               | 原型沒畫，clarification Q2；規格 07-02-S28                                                                              |
| 手機 390  | 同一張卡，滿寬；按鈕不超出卡片                                                                                                                                                           | 同第一列                                                                                                                |
| 手機 390  | 「回儀表板」在底部主導覽之上，不被導覽擋住                                                                                                                                               | 同第一列；外殼的窄視窗規則替內容區留出底部主導覽的高度（`design/system/components/app-shell.md`）                       |

### 已核可例外

與原型不同、但規格或決議已定案的地方：

| 區塊                         | 與原型的差異                                                                                                                                 | 依據                                                                                                                                                              |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工具列                       | 實作可依規格不畫「新增任務」；原型永遠畫                                                                                                     | 規格 03-01 Q32                                                                                                                                                    |
| 工具列                       | 搜尋框與篩選器的名稱逐字依 Q31（原型的搜尋框名稱是「搜尋」，英文的名稱寫死中文）                                                             | 規格 03-01 Q31；#730 留言「另一份 03-01 比對」第 1 項                                                                                                             |
| 表格                         | 更新時間只到日、依瀏覽者時區；輸出類型標籤依目前語言                                                                                         | 規格 03-01 Q29、Q31                                                                                                                                               |
| 表格、確認視窗               | 任務名稱只有一個，切換語言後不變；原型的列與確認視窗內文依語言顯示 `nameZh`／`nameEn`                                                        | clarification Q1（維護者 2026-12-10）；規格 03-01 §資料欄位 的任務名稱只有一欄                                                                                    |
| 表格                         | 草稿任務的標記階段欄顯示「未建立清單」，不在篩選器裡                                                                                         | 規格 03-01 Q2                                                                                                                                                     |
| 表格                         | 名稱、「編輯」、「新增任務」是連結，支援 Ctrl／⌘／中鍵；原型不是連結                                                                         | #730 Ready gate 留言「照規格實作」第 3 項；07-02 §開啟頁籤與去重 第 5 條                                                                                          |
| 分頁列                       | 每頁筆數前加「每頁顯示」，選項寫「20 筆/頁」；原型是「20 / 頁」。英文 `Rows per page`、`20 / page`                                           | 規格 03-01 §排序與分頁 第 2 條、Q31                                                                                                                               |
| 分頁                         | 網址記頁次 `page`，原型記偏移量 `offset`                                                                                                     | #730 Ready gate 留言「照規格實作」第 2 項；clarification D8                                                                                                       |
| 通知                         | 刪除成功寫「任務已移至封存」，不含「（軟刪除）」；錯誤類通知不自動消失並有關閉鈕；位置在右下角                                               | 規格 03-01 Q28、Q31；`design/system/design-gaps.md` G-39                                                                                                          |
| 確認視窗                     | 點遮罩不關閉                                                                                                                                 | 規格 03-01 Q22；`design/system/design-gaps.md` G-45                                                                                                               |
| 表格（狀態、標記階段徽章）   | 草稿、試標中、試標、未建立清單的底色沿用 neutral（經對照層是 `--color-border-muted`），不是原型與設計系統的 `--color-slate-50`               | clarification D25；design 決策 10                                                                                                                                 |
| 主標題                       | 字級沿用 `--text-h2`（24px，與儀表板、個人設定頁的頁首一致），原型 `.page-main-title` 是 28px                                                | ui-design §token 對應「字級」（主標題 `--text-h2`）；主 session 依維護者 2026-12-10 授權裁定，維持 ui-design 的選擇                                               |
| 工具列                       | 「新增任務」沿用 `button.tsx` 的 `default` 變體，顏色是 `--color-primary`、`--color-on-cta`；原型 `btn-primary` 是 CTA 綠色（`--color-cta`） | ui-design §元件樹「新增任務」（沿用 `button.tsx` default 變體）與 §token 對應「新增任務」「編輯」；主 session 依維護者 2026-12-10 授權裁定，維持 ui-design 的選擇 |
| 骨架列、無權限畫面、擋下說明 | 原型沒有；依規格新增                                                                                                                         | 規格 03-01 Q27、Q30、Q33                                                                                                                                          |
| 空狀態與錯誤列               | 沿用 `design/system/components/empty-state.md` 的儲存格尺寸，不另做圖示                                                                      | `design/system/design-gaps.md` G-26、G-37 已登記的原型自己重複定義的情形，不重開                                                                                  |
| 整頁的次要文字               | 原型的副標、更新時間用已淘汰的 `--color-text-soft`，前端用正式名稱 `--color-ink-muted`：淺色同值，深色略有不同                               | `openspec/specs/design-token-mapping/spec.md`「前端不得使用已淘汰的 token 別名」                                                                                  |

## clarification 決議對畫面的影響

clarification 的決議已全部落進上面各節；下表只標出每一項落在畫面的哪裡，方便回查。沒有畫面影響的也列出來。

| 項目                                    | 決議                                                                                                              | 畫面上的結果                                                                                                                                   |
| :-------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| 待決 1 本單落地多少任務資料             | D1：最小集合；`task`、`task_config_version`、`task_membership` 三張表都隨 #1019 落地，本單沿用、不建資料表（D24） | 無；畫面靠測試種子驗收                                                                                                                         |
| 待決 2 輸出類型的來源                   | D2：後端設定檔，經 `getTaskOutputTypeCatalog` 提供                                                                | 篩選器選項、標籤順序與顏色群組都來自回應，前端不寫死                                                                                           |
| 待決 3 任務有沒有中、英兩個名稱         | Q1：A，單一名稱                                                                                                   | 名稱欄與確認視窗都顯示那一個名稱，切換語言不變；「搜尋只比對目前語言」改由 03-01-S48 改寫後的 Given 驗（spec-writing 回寫）                    |
| 待決 4 「刪除草稿任務」那一格           | D3：不收窄，不使用 `task.delete`                                                                                  | 「刪除」只看 `canDelete`                                                                                                                       |
| 待決 5 成員被停用                       | D4：停用、移除都從列表消失                                                                                        | 無；範圍由後端決定                                                                                                                             |
| 待決 6 「看不了詳情」的判準             | Q3：B，也看「檢視任務詳情」那一格；任務層授權拆成 #1019，排在本單之前                                             | 只讀 `canViewDetail`；那一格被關掉的專案負責人或審核員點列時停在本頁並顯示「無權限檢視任務詳情」                                               |
| 待決 7 改條件撞到另一個已開的頁籤       | D5：同一性是完整檢視狀態；搜尋停頓 300 毫秒才寫網址                                                               | `identity: "viewState"`                                                                                                                        |
| 待決 8 帶條件的頁籤開著時點側欄         | Q2：A，照 07-02 的同一性                                                                                          | 側欄新開不帶條件的頁籤後移除，帶回儀表板並顯示「無權限檢視任務列表」；帶條件的頁籤切回時才顯示無權限畫面；失權只移除發現的那一頁目前條件的快取 |
| 待決 9 資料集分析被擋下又失權           | D6：只顯示「無權限檢視任務列表」                                                                                  | 失權時本頁不畫資料集分析的說明                                                                                                                 |
| 待決 10 目的頁還沒建                    | D7：本單驗連結去處與列表端；被退回用 router state `taskDetailDenied`                                              | 收到 state 時顯示「無權限檢視任務詳情」；到達目的頁的部分移交 #759、#763                                                                       |
| 待決 11 網址參數                        | D8：沿用原型名稱，偏移量換成 `page`；API 參數由前端換算                                                           | 見「網址上的查詢條件」                                                                                                                         |
| 待決 12 英文介面的日期                  | D9：中英文都用 YYYY-MM-DD                                                                                         | 日期不依語言換格式                                                                                                                             |
| 待決 13 封存要不要寫稽核                | D10：不寫                                                                                                         | 無                                                                                                                                             |
| 待決 14 07-02-S25、S69                  | D11：S69 全驗；S25 驗列表端                                                                                       | 上一頁不跳頁籤、頁籤數不變                                                                                                                     |
| 待決 15 任務設定版本由哪一張單落地      | D24：併進 #1019                                                                                                   | 無                                                                                                                                             |
| E1 沒有角色的非管理員刪除               | D13：後端回 `404`                                                                                                 | `404` 顯示「無權限刪除任務」                                                                                                                   |
| E2 點頁碼直接跳頁                       | D14：P1，API 維持 `limit`／`offset`                                                                               | 點頁碼 N 時前端換算 `offset`                                                                                                                   |
| E3 搜尋比對範圍                         | D15：分類欄位比對目前語言的顯示文字與內部的值                                                                     | 無；比對在後端，「未建立清單」也搜得到                                                                                                         |
| E4 搜尋語言                             | D16：取自 `Accept-Language`                                                                                       | 快取鍵含語言，語言切換要重查                                                                                                                   |
| E5 刪除的方法                           | D17：`DELETE`，成功 `204`                                                                                         | 無                                                                                                                                             |
| UI-1 「正式標記」的紫色                 | D18：對照層一組語意名稱加 `Badge` 變體                                                                            | `official` 變體；feature 不直接讀 `tokens.css`                                                                                                 |
| UI-2 刪除被擋下                         | D19：比照失敗關閉視窗、顯示通知，另外重讀列表                                                                     | 見「`deleteTask` 的回應分類」                                                                                                                  |
| UI-3 刪除遇 `404`                       | D20：一律「無權限刪除任務」，關閉視窗並重讀列表                                                                   | 同上                                                                                                                                           |
| UI-5 輸出類型名單讀不到                 | D21：整區當成列表載入失敗，「重試」一併重讀名單                                                                   | 不降級；第一個 `listTasks` 等名單回來才送                                                                                                      |
| UI-6 資料集分析說明與無權限畫面同時成立 | D22：無權限畫面優先                                                                                               | 失權畫面出現時不畫說明                                                                                                                         |
| P1 頁次超出                             | 網址帶進來的超出回第一頁；只有切換語言後超出才停在最後一頁                                                        | 見「頁次超出」                                                                                                                                 |
| P2 任務名稱的語言                       | 隨 Q1                                                                                                             | 同待決 3                                                                                                                                       |
| P4 介面文字的來源                       | 輸出類型名稱由名單提供（frontend-i18n 的例外）；狀態與標記階段的文字在語言檔，另有比對測試                        | 見「讀取設定與快取」                                                                                                                           |
| P7 回焦重查                             | 不在視窗回焦、重新連線時重查                                                                                      | 三個讀取只在掛載（進入或切回頁籤）時重新檢查                                                                                                   |

## 待決問題

這一份自己發現的問題。UI-1～UI-6 已在 clarification 結案；UI-7 是這次回修時發現的，已依 D25 結案。

| #    | 問題                                                                   | 狀態與說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :--- | :--------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| UI-1 | 「正式標記」徽章的紫色用哪個語意名稱？                                 | 已結案（D18）：對照層加一組語意名稱指向 `--color-accent*`，`Badge` 加 `official` 變體，feature 不直接讀 `tokens.css`；落點見「共用層異動」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| UI-2 | 刪除被「不是草稿」或「沒有權限」擋下時，視窗要不要關、要不要重讀列表？ | 已結案（D19）：比照失敗關閉視窗、顯示通知，另外重讀列表                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| UI-3 | 刪除遇 404 怎麼顯示？                                                  | 已結案（D20）：一律顯示「無權限刪除任務」，關閉視窗並重讀列表                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| UI-4 | 「新增任務」的顯示與列表是否讀得到無關                                 | 已結案：api-contract 定案 `getTaskListAccess` 獨立，不併進 `listTasks`，載入失敗時按鈕照實顯示，與原型 `#param-view-error` 一致                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| UI-5 | 輸出類型名單讀不到時的降級                                             | 已結案（D21）：不降級，整區當成列表載入失敗，「重試」一併重讀名單                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| UI-6 | 資料集分析說明與失權畫面同時成立時                                     | 已結案（D22）：無權限畫面優先，整頁不畫說明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| UI-7 | 中性徽章（草稿、試標中、試標、未建立清單）的底色用哪一個？             | **已結案（D25）**：採選項 (a)，中性徽章沿用 neutral，淺色底色的差異登記為已核可例外；不改 `badge.tsx`、對照層與設計系統。以下是裁定前的說明：原型 `task-list.html:96`–`:103` 的 `.badge-draft`、`.badge-dry-run-status`、`.badge-dry-run`、`.badge-run-unmaterialized` 與設計系統 `badge.md`（#420 定的中性徽章）都用 `--color-slate-50`；`components/ui/badge.tsx` 的 neutral 用 `bg-muted`，經對照層是 `--color-border-muted`。兩者淺色的值不同、深色相同，畫面上是中性徽章的底色深淺不一。可選：(a) 沿用 neutral，把差異登記為已核可例外；(b) 對齊設計系統：改 neutral 的底色會連帶改到已上線的使用者管理、角色設定、異動紀錄等用預設變體的地方，另加一個變體則多一個對照名稱。元件樹與 token 表目前照既有元件寫沿用 neutral，裁定前不動 |
