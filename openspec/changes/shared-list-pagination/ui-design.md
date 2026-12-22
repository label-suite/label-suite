# UI Design

> 本次是前端內部重構（issue #1130 第二條）：三份各自拼的分頁列收成一個共用元件。**畫面、文案、網址、焦點順序與無障礙名稱都不變**，沒有新畫面、沒有新路由。所以這一份只寫元件側：元件樹前後、共用元件的位置與 props、沿用 `components/ui/pagination.tsx` 的哪些部分，以及每個畫面狀態沿用哪裡已有的行為。
>
> 已定的三點（system-analysis 待決問題 1 至 3，建議答案都是保留現狀）：兩種版型都保留；只有使用者列表整理網址時拿掉舊的 `offset`；超出頁數的處理留在各功能。這一份照此寫，不重開。

## 頁面與路由

本次沒有新增或變更路由與頁面。受影響的是下表三個既有畫面裡的分頁列，路徑、進入方式、離開與返回都不變，角色與權限也不變。

| 路由                                   | 頁面                    | 對應的規格                                    | 需要的角色     | 原型來源                                                                                                                                                                    |
| :------------------------------------- | :---------------------- | :-------------------------------------------- | :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/admin/users`                         | 使用者管理              | 06-01 §帳號列表 第 6–11 條                    | 依 06-01，不變 | `design/prototype/pages/admin/user-management.html`（視圖 `admin/user-management#state-default`，`<nav id="paginationNav">` 在 `:433`）                                     |
| `/tasks`                               | 任務列表                | 03-01 §排序與分頁 第 2、3、4、7 條            | 依 03-01，不變 | `design/prototype/pages/task-management/task-list.html`（視圖 `task-management/task-list#state-default`，`.page-size-label` 在 `:373`）                                     |
| `/tasks/:taskId?tab=member-management` | 任務詳情 › 成員管理分頁 | 03-03 §成員管理 第 20 條、§網址與畫面狀態同步 | 依 03-03，不變 | `design/prototype/pages/task-management/task-detail.panels/member-management.html`（視圖 `task-management/task-detail#tab-member-management`，`.page-size-label` 在 `:81`） |

路徑以 `docs/diagrams/architecture/frontend-routes.mdx` §路由 為準；本次不碰。進入方式與離開依各頁規格的 §導向其他頁面，分頁列本身不導向其他頁，只改網址的 `page`／`limit`（成員列表為 `mm_page`／`mm_limit`）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節                                                                                          | 異動                     | 摘要                                                                                                                                                                                                                                                                                                                                                                   |
| :------------------------------------------------------------------------------------------ | :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §頁面與功能元件（任務列表那一列 `TaskTableCard`、任務詳情成員列表那一列、使用者管理那一列） | **待改（見待決問題 1）** | 三個 feature 內的 `TaskListPagination`、`MemberListPagination`、`UserListPagination` 不再存在，改由 `TaskTableCard`、`MemberListPanel`、`UserManagementView` 直接用 `components/list-pagination`（`ListPagination`）；三列裡「`components/ui/pagination`（與 `NativeSelect`）」的括號註記一併改成 `components/list-pagination`。路由、規格編號與 Logic Flow 節點都不變 |
| §前端骨架                                                                                   | 無異動                   | 單一 HTTP 邊界、生成的 hooks 與 MSW mock、元件展示頁都沒動                                                                                                                                                                                                                                                                                                             |

這份規劃只被允許提交 `ui-design.md`，所以常駐文件這次沒有在規劃階段先改，改動留給 tasks 的一項（實作校正時一併做）；這是對「規劃時先改常駐文件」的偏離，列在待決問題 1。

## 元件樹

「前」是現況（三個 feature 各一份，每份自己組 `Pagination`、`PaginationInfo`、`NativeSelect`、`PaginationControls`、自己 `useTranslation`）。「後」是一個共用元件，三個畫面只負責把文字與資料傳進去。

設計系統的 `design/system/components/pagination.md`（程式實作 `frontend/src/components/ui/pagination.tsx`）規範的是**零件**：容器、總筆數資訊列、頁碼按鈕與省略號、每頁筆數選單的樣式與「最多五顆可見頁碼」。**它沒有「完整列表分頁」這個組合的規格**，所以共用元件在設計系統無對應規格，只是把規格裡已有的零件按固定順序組起來，不新增版式、不新增狀態。

前：

```text
UserManagementView > UserListPagination   （features/admin/user-management/user-list-pagination.tsx，t("admin")）
TaskTableCard      > TaskListPagination   （features/task-management/task-list/task-list-pagination.tsx，t("taskList")）
MemberListPanel    > MemberListPagination （features/task-management/task-detail/members/member-list-pagination.tsx，t("taskDetail")，自己算頁數）
        每一份都是：Pagination > PaginationInfo(總筆數文字 + NativeSelect) + PaginationControls
```

後：

```text
UserManagementView ┐
TaskTableCard      ├─ ListPagination      pagination.md、list-toolbar.md：新建，放 frontend/src/components/list-pagination.tsx
MemberListPanel    ┘   ├─ Pagination          pagination.md：沿用 frontend/src/components/ui/pagination.tsx（容器，nav）
                       ├─ PaginationInfo      pagination.md：沿用 frontend/src/components/ui/pagination.tsx（左側資訊群）
                       │   ├─ 總筆數與頁次文字（span，文字由 formatInfo 產生）
                       │   └─ 每頁筆數選單     list-toolbar.md：沿用 frontend/src/components/ui/list-toolbar.tsx 的 NativeSelect（size="sm"）
                       └─ PaginationControls  pagination.md：沿用 frontend/src/components/ui/pagination.tsx（上一頁、頁碼最多五顆加省略號、下一頁）
```

- 刪除 `user-list-pagination.tsx`、`task-list-pagination.tsx`、`member-list-pagination.tsx` 三個檔案；它們的測試（現有 `task-list-pagination.test.tsx`、`member-list-pagination.test.tsx`，使用者列表沒有單元測試）併入 `frontend/src/components/list-pagination.test.tsx`，涵蓋兩種版型（見 §畫面狀態與驗證）。
- **位置**：`frontend/src/components/list-pagination.tsx`，不放 `components/ui/`。理由：它由 `components/ui/` 的三個零件組成、屬於 F1 說的「由共用元件組成的共用元件」，而 `components/ui/` 放的是沒有業務的原語；同時它被三個以上畫面用到，依 F5 只能放 `components/`。這種組合目前在 `components/ui/` 尚未出現，`frontend-agent-rules` F1 的拆 `primitives/`／`composites/` 門檻不因此觸發（本元件由三個零件組成，是否算「3 個以上共用元件組成的共用元件」要請 sd 確認，列為待決問題 2）。
- 元件沒有業務與 i18n 知識：不 import `react-i18next`、不 import 任何 `features/`、不認得「任務」「帳號」「成員」；所有可見與無障礙文字由 props 傳入。允許 import 的只有 `components/ui/*`、`lib/use-page-params` 的 `PAGE_SIZES` 與 `PageSize`（它是純常數與型別，沒有業務）、`lucide-react` 與 `react`。
- **沿用 `components/ui/pagination.tsx` 的部分**：`Pagination`、`PaginationInfo`、`PaginationControls` 三個元件與 `pageItems` 頁碼計算，全部**原樣沿用、不改一行**，包含「最多五顆頁碼加省略號」「目前頁帶 `aria-current="page"`」「第一頁停用上一頁、最後一頁停用下一頁」「不對目前頁呼叫 `onPageChange`」「`pageCount` 小於 1 當 1」。**不在 `ui/pagination.tsx` 裡擴充**（issue 備註寫「擴充 `components/ui/pagination.tsx`」，這裡改放 `components/`，理由是擴充會讓 `ui/` 的原語反向依賴 `NativeSelect` 與 `lib/use-page-params`，列為待決問題 3 供確認）。`pages/dev-gallery` 直接用零件，保持不動。
- 沿用 `list-toolbar.tsx` 的 `NativeSelect` 與 `size="sm"`，三處現況一致。

### 共用元件的 props

只描述形狀，不貼實作。

| prop                             | 型別                                                                   | 必填               | 說明                                                                                                                                                                                                                                                                                                                         |
| :------------------------------- | :--------------------------------------------------------------------- | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `total`                          | `number`                                                               | 必填               | 所有符合條件的筆數                                                                                                                                                                                                                                                                                                           |
| `page`                           | `number`（1 起算）                                                     | 必填               | 目前頁；可能大於 `pageCount`（網址帶超出的頁次、尚未被各功能改正時），元件顯示取 `min(page, pageCount)`，與現況三份一致                                                                                                                                                                                                      |
| `pageCount`                      | `number`                                                               | 必填               | 總頁數；成員列表現況自己用 `Math.ceil(total / limit)` 算，仍由成員列表的呼叫端算好傳入（頁數怎麼來是各功能的事，不收進元件）                                                                                                                                                                                                 |
| `limit`                          | `PageSize`（20、50、100）                                              | 必填               | 目前每頁筆數                                                                                                                                                                                                                                                                                                                 |
| `onPageChange`                   | `(page: number) => void`                                               | 必填               | 直接轉給 `PaginationControls`                                                                                                                                                                                                                                                                                                |
| `onLimitChange`                  | `(limit: PageSize) => void`                                            | 必填               | 選單 `onChange` 時，在 `PAGE_SIZES` 裡找出對應值，找不到就不呼叫（現況三份的「選到的值要驗證」收進元件）                                                                                                                                                                                                                     |
| `labels.navigation`              | `string`                                                               | 必填               | `<nav>` 的 `aria-label`（現況三份都是各自語言檔的 `pagination.label`，畫面文案「分頁」）                                                                                                                                                                                                                                     |
| `labels.previous`、`labels.next` | `string`                                                               | 必填               | 上一頁、下一頁按鈕的無障礙名稱（「上一頁」「下一頁」）                                                                                                                                                                                                                                                                       |
| `labels.pageSize`                | `string`                                                               | 必填               | 每頁筆數選單的名稱（「每頁顯示」）；見下一列如何呈現                                                                                                                                                                                                                                                                         |
| `showPageSizeLabel`              | `boolean`                                                              | 選填，預設 `false` | `false`：選單沒有看得見的文字，`labels.pageSize` 當選單的 `aria-label`（使用者列表版型）。`true`：選單前顯示看得見的 `labels.pageSize` 文字，並用同一個 `<label>`（`inline-flex`、間距 `--space-sm`）包住文字與選單，選單**不另加** `aria-label`（任務列表與成員列表版型）。兩種版型的可及名稱都是「每頁顯示」，只是來源不同 |
| `formatInfo`                     | `(info: { total: number; page: number; pageCount: number }) => string` | 必填               | 產生「共 N 筆 · 第 X / Y 頁」；傳入的 `page` 已是元件算好的 `min(page, pageCount)`。呼叫端以自己的語言檔組字串，所以元件不需要知道語言與詞序                                                                                                                                                                                 |
| `formatPageSizeOption`           | `(size: PageSize) => string`                                           | 必填               | 選項文字（「20 筆/頁」等）                                                                                                                                                                                                                                                                                                   |

- 不需要 `className`、`children`、`variant`：三處版面一致，沒有第三種版型；要新版型時再加，不預先留彈性（R4）。
- 為什麼用格式函式而不是模板字串：現有三份用 `t("…", { total, page, pages })`；函式讓呼叫端保留既有 i18n 鍵與插值，**語言檔一個字都不改**（`admin`、`taskList`、`taskDetail` 三份的 `pagination.*` 鍵維持原樣），文案因此不可能被這次重構改到。
- 呼叫端各自：使用者列表傳 `showPageSizeLabel` 預設值；任務列表與成員列表傳 `showPageSizeLabel`；顯示與否的條件（見下節）仍在呼叫端。

### 呼叫端的變化

| 畫面                 | 現況呼叫                                 | 改後                                                                                                    | 備註                                                 |
| :------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------ | :--------------------------------------------------- |
| `UserManagementView` | `<UserListPagination pageCount=… />`     | `<ListPagination pageCount=… labels=… formatInfo=… formatPageSizeOption=… />`，不傳 `showPageSizeLabel` | 傳 `t("pagination.*")`，命名空間 `admin`             |
| `TaskTableCard`      | `<TaskListPagination totalPages=… />`    | 同上，`pageCount={area.totalPages}`，傳 `showPageSizeLabel`                                             | 命名空間 `taskList`                                  |
| `MemberListPanel`    | `<MemberListPagination />`（內部算頁數） | `pageCount={Math.max(1, Math.ceil(total / limit))}` 由 `MemberListPanel` 算，傳 `showPageSizeLabel`     | 命名空間 `taskDetail`、鍵前綴 `members.pagination.*` |

文字組裝（`t(...)`）由各 feature 的呼叫端提供；每個呼叫端只多一個小物件，不是新的 feature 元件，所以不再為此建 feature 內的包裝檔（避免把三個舊檔換成三個新的薄包裝，違反 R4 的不過度抽象）。若呼叫端的 props 組裝讓元件函式超過 F12 的長度上限，再把 `t` 組裝收進該 feature 的一個小 hook，屬實作細節，不在這一份決定。

## 資料來源

分頁列自己**不讀資料**，只收 `total`、`page`、`pageCount`、`limit` 並回呼。資料與 operationId 都在各自的列表區塊，**本次不變**：

| 區塊               | operationId                                                    | 查詢參數與網址狀態                                                           | 快取鍵／失效時機                          |
| :----------------- | :------------------------------------------------------------- | :--------------------------------------------------------------------------- | :---------------------------------------- |
| 使用者列表的分頁列 | `listUsers`（生成 hook `useListUsers`，與列表同一次讀取）      | 網址 `page`、`limit`（頁碼式，記 `page` 從 1 起算與 `limit`，不記 `offset`） | 不變                                      |
| 任務列表的分頁列   | `listTasks`                                                    | 網址 `page`、`limit`                                                         | 不變；刪除後使 `listTasks` 失效的行為不變 |
| 成員列表的分頁列   | `getTaskMemberOverview` 的生成 hook `useGetTaskMemberOverview` | 網址 `mm_page`、`mm_limit`                                                   | 不變                                      |

`api-contract.md` 這次沒有新契約（沒有 API 變更）；上表 operationId 取自現有程式用的生成 hook（`useListUsers`、`useGetTaskMemberOverview`）與 `frontend-routes.mdx`。

網址狀態怎麼讀寫（共用 hook）屬 system-design 的範圍；對分頁列的介面只有「`page`、`limit`、`setPage`、`setLimit`」四個值，**元件不碰網址**。

## 狀態管理

- 伺服器狀態：不變，仍在各列表的 Query。
- 網址狀態：不變，`page`／`limit`（或字首版）由各功能的 params hook 提供，傳給 `ListPagination` 當 props。
- 純 UI 狀態：`ListPagination` **沒有內部狀態**（受控元件）：`<select>` 的值來自 `limit`，不用 local state。
- 全域 store：不需要。
- mutation 後的失效：本次不新增 mutation，不變。

## 畫面狀態

分頁列的四種狀態**完全沿用現況，不新設計**。共用元件沒有 loading、error、empty、無權限的自己的畫面；「顯不顯示分頁列」由呼叫端決定，這個決定原樣保留：

| 狀態                 | 使用者列表                                              | 任務列表                            | 成員列表                                   | 現行為與依據                                                                                                                                 |
| :------------------- | :------------------------------------------------------ | :---------------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| loading（首次讀取）  | 不顯示分頁列（只有骨架）                                | 不顯示（`area.kind` 為 `skeleton`） | 見下方備註                                 | 依各自 `*-view.tsx`／`task-table-card.tsx` 的分支；依據 06-01 §帳號列表、03-01 §排序與分頁                                                   |
| 換頁時載入中         | 顯示，列表 `busy`                                       | 顯示，列表 `busy`，保留先前畫面     | 顯示，`paging` 時列 `busy`，保留上一頁     | 03-01 Q25／S66、03-03 S71；超出頁數的改正與等待期間畫面（使用者列表載入中、任務列表與成員列表保留先前列）都留在各功能（system-analysis D11） |
| error                | 不顯示（只有 `UserListLoadError`）                      | 不顯示（`area.kind` 為 `error`）    | 依成員列表現有區塊的錯誤分支               | 不變                                                                                                                                         |
| empty                | 不顯示（`UserListFilteredEmpty`，總筆數 0）             | 不顯示（`area.kind` 為 `empty`）    | 現況照舊                                   | 不變                                                                                                                                         |
| 無權限（403）        | 整頁由頁面守門或 `use-access-loss` 處理，不會走到分頁列 | 同左                                | 同左，成員管理分頁無權限由 03-03 §權限處理 | 與本次無關，不變                                                                                                                             |
| 欄位被遮蔽           | 不適用：分頁列只有筆數與頁碼，沒有被後端遮蔽的欄位      | 同左                                | 同左                                       | —                                                                                                                                            |
| 表單驗證錯誤、送出中 | 不適用：分頁列沒有表單                                  | 同左                                | 同左                                       | 每頁筆數選單選到的值先驗證，不在 `PAGE_SIZES` 內就不回呼（與現況一致），不是使用者可見的錯誤                                                 |

- 備註（成員列表）：現況 `MemberListPagination` 在 `MemberListPanel` 裡無條件渲染（沒有顯示條件）；本次保持，**不為了對齊另兩處而新增或移除顯示條件**。這個差異屬現況，是否算缺陷由 03-03 與原型判定，不在本次處理（見觀察 O2）。
- 單頁（`pageCount` 為 1）時，三處現況都照常顯示「第 1 / 1 頁」與唯一一顆頁碼，上一頁、下一頁停用，元件沿用 `PaginationControls`，行為不變。
- **測試集答案不外露**：分頁列只有筆數與頁碼，不含任何標準答案或測試集辨識資訊；使用者列表、任務列表、成員列表也都不是標記員標註畫面。共用元件只收 `total`、`page`、`pageCount`、`limit`，沒有新增顯示的資料。

## 版面與控制項對照

受影響的區塊：三個畫面的分頁列。**這次沒有任何視覺變更**：改前改後，同一個畫面在同一個視窗寬度應該逐項相同。驗收做法是改前改後各截一次圖比對，並確認下表每條預期仍成立。

斷點依 `design/system/brand.md`：桌面 min-width 768px、手機 max-width 767px。分頁列在手機寬度的行為是 `Pagination` 容器 `flex-wrap`，左右兩群換成上下兩列（`ui/pagination.tsx` 檔頭註解），三個畫面一致。

| 區塊             | 視窗寬度            | 原型視圖                                            | 畫面狀態           | 可驗證的預期                                                                                                                                                                                                | 例外 |
| :--------------- | :------------------ | :-------------------------------------------------- | :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 使用者列表分頁列 | 桌面 1470           | `admin/user-management#state-default`               | 已載入、總頁數 ≥ 2 | 在表格卡片底部；左側「共 N 筆 · 第 X / Y 頁」後接每頁筆數下拉；右側為上一頁、頁碼、下一頁；下拉**前面沒有**看得見的「每頁顯示」文字，但螢幕閱讀器念出的名稱是「每頁顯示」；目前頁是實心主色、其餘為框線按鈕 | 無   |
| 使用者列表分頁列 | 手機 390            | `admin/user-management#state-default`               | 已載入、總頁數 ≥ 2 | 左群與右群換成上下兩列、不水平捲動；每顆頁碼按鈕為可點的方形，不變形；頁碼最多 5 顆加省略號                                                                                                                 | 無   |
| 任務列表分頁列   | 桌面 1470           | `task-management/task-list#state-default`           | 已載入             | 在任務表格卡片底部；左側「共 N 筆 · 第 X / Y 頁」，後接看得見的「每頁顯示」與下拉，文字與下拉在同一列；右側同上；三種空與錯誤狀態整條隱藏                                                                   | 無   |
| 任務列表分頁列   | 手機 390            | `task-management/task-list#state-default`           | 已載入             | 同使用者列表的兩列堆疊；「每頁顯示」文字與下拉不被拆到兩行                                                                                                                                                  | 無   |
| 成員列表分頁列   | 桌面 1470           | `task-management/task-detail#tab-member-management` | 已載入             | 在成員表格框內底部（框線 `rounded-md`，分頁列頂部有一條分隔線）；格式與任務列表一致，有看得見的「每頁顯示」                                                                                                 | 無   |
| 成員列表分頁列   | 手機 390            | `task-management/task-detail#tab-member-management` | 已載入             | 兩列堆疊；成員表格框不撐出水平捲軸                                                                                                                                                                          | 無   |
| 全部三處         | 桌面 1470、手機 390 | 同上                                                | 鍵盤操作           | Tab 順序：每頁筆數下拉 → 上一頁 → 頁碼（左到右）→ 下一頁；第一頁時上一頁不可聚焦（停用），最後一頁時下一頁不可聚焦；焦點環可見（G-05）                                                                      | 無   |

**變體與底色**：分頁列沒有主要按鈕、危險按鈕等有變體的控制項。`.page-btn` 在 `design/system/components/pagination.md` §變體 寫明「只有一種版式」，三種外觀（預設、目前頁、停用）是狀態不是變體：

| 控制項                   | 原型 class          | 前端變體                                              | 底色 token                                                                                                                       |
| :----------------------- | :------------------ | :---------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| 頁碼、上一頁、下一頁按鈕 | `.page-btn`         | `PaginationControls` 的 `pageButtonClasses`（無變體） | 預設 `--color-white`（卡片底 `bg-card`）加 `--color-border` 邊框                                                                 |
| 目前頁                   | `.page-btn.active`  | `aria-[current=page]` 樣式                            | `--color-primary`，文字 `--color-on-cta`（前端用 `primary-foreground`，`theme.css` 把它對到 `--color-on-cta`，與 G-12 兩邊一致） |
| 每頁筆數下拉             | `.page-size-select` | `NativeSelect size="sm"`                              | `--color-white` 底、`--color-border-control` 邊框、`--color-ink` 文字                                                            |

### 已核可例外

| 編號 | 區塊                       | 與原型的差異                                                                           | 依據                                                                            |
| :--- | :------------------------- | :------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| E1   | 三處分頁列的頁碼按鈕與下拉 | 前端有可見的焦點環（`focus-visible`）、停用時 `pointer-events: none`；原型沒有焦點樣式 | `design/system/design-gaps.md` G-05（焦點樣式幾乎全面缺席）；本次沿用現況不新增 |

### 待維護者確認

無。

### 觀察（不列為這次的工作）

比對原型與現有前端時看到、**與這次重構無關、這次也不處理**的現況差異，供日後另開單參考：

- O1：原型使用者列表的 `.pagination-info` 與下拉被一層 inline style 的 `div` 包起來（`user-management.html:434`），前端以 `PaginationInfo` 容器對應；視覺上等價，沒有可見差異，僅記錄。
- O2：成員列表分頁列在前端沒有顯示條件，原型只畫了預設狀態，沒有畫成員清單空或錯誤時分頁列是否隱藏；與任務列表（空、錯誤時隱藏）不同。原型沒有對應畫面，不自行定規則。

## 元件與 design token

分頁列用到的語意 token（沿用 `pagination.md` §token，本次沒有新增、沒有改）：

| 用途             | 語意 token                                                                         |
| :--------------- | :--------------------------------------------------------------------------------- |
| 分頁列頂部分隔線 | `--color-border`                                                                   |
| 容器內距與列間距 | `--space-lg`（水平）、`--space-md`（垂直與群內間距）、`--space-xs`（頁碼按鈕間距） |
| 總筆數文字       | `--color-text-soft`（前端以 `text-muted-foreground`、字級 `--text-meta`）          |
| 頁碼按鈕底與邊框 | `--color-white`（`bg-card`）、`--color-border`；hover 邊框 `--color-primary`／環色 |
| 目前頁           | `--color-primary`、文字 `--color-on-cta`                                           |
| 停用             | 底 `--color-control-disabled`、文字 `--color-text-soft`                            |
| 圓角             | `--radius-md`                                                                      |
| 動態             | `--dur-fast`；`motion-reduce` 時關閉過渡                                           |
| 圖示             | Lucide `ChevronLeft`、`ChevronRight`（`aria-hidden`）                              |

不寫色碼、不自訂間距、不依賴某一套主題；深色主題由 token 處理，與現況相同。

## 響應式與無障礙

- 響應式：同上表，容器 `flex-wrap`，手機寬度下左右兩群上下堆疊；元件本身不引入新的斷點。
- 無障礙（維持現況，逐項在測試鎖住）：
  - `<nav>` 有 `aria-label`（「分頁」），三處相同。
  - 上一頁、下一頁是帶 `aria-label` 的圖示按鈕，頁碼按鈕的名稱就是頁碼數字，目前頁帶 `aria-current="page"`，省略號 `aria-hidden`。
  - 每頁筆數下拉的可及名稱是「每頁顯示」：使用者列表由 `aria-label` 提供，任務與成員列表由包住它的 `<label>` 的可見文字提供；**兩種來源不可同時出現**（同時有會讓名稱重複念兩次）。
  - 焦點順序與上表「鍵盤操作」列一致；Tab 到停用的按鈕會被跳過。
  - 對比：目前頁文字用 `--color-on-cta`，兩種主題都已由 G-12 與 `tokens.css` 處理。

## 畫面狀態與驗證（給 tasks 與測試）

- 單元測試：`frontend/src/components/list-pagination.test.tsx` 要涵蓋兩種版型：（1）預設版型：沒有看得見的「每頁顯示」文字、`getByRole("combobox", { name })` 取得；（2）`showPageSizeLabel` 版型：有看得見的文字、同樣用角色與名稱取得，且 `aria-label` 沒有同時出現；兩者都要驗證 `page` 大於 `pageCount` 時顯示的頁次是 `pageCount`、選到不在 `PAGE_SIZES` 內的值不回呼、單頁時上一頁與下一頁停用、`formatInfo` 與 `formatPageSizeOption` 的結果真的被渲染。使用者列表現況沒有分頁列單元測試，這是補上。
- 既有測試（`use-user-list-params.test.tsx`、`use-task-list-params.test.tsx`、`use-member-list-params.test.tsx` 與各頁測試、E2E）不改文案斷言，用來證明畫面沒變。
- 元件展示頁（`pages/dev-gallery`）：本次不新增展示，避免與 system-design 範圍重疊；若維護者要把 `ListPagination` 的兩種版型放進展示頁，另列 tasks 一項（見待決問題 4）。

## 待決問題

| #   | 問題                                                                                                             | 影響                                                   | 建議答案                                                                                                                                                                                         |
| :-- | :--------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `frontend-routes.mdx` 三列的元件名稱要改，但這份規劃只被允許提交 `ui-design.md`，所以沒有在規劃階段先改。        | 偏離「規劃時先改常駐文件」；審閱者核對時會對不上       | 由主 session 在同一個分支補一個只改 `frontend-routes.mdx` 的提交（我沒有改，因為被要求只提交 `ui-design.md`），或明列進 tasks 讓 `frontend-developer` 實作時校正（常駐文件的規則允許實作後校正） |
| 2   | `components/` 裡出現「由三個以上共用元件組成的共用元件」，是否觸發 F1 的 `primitives/`／`composites/` 拆分門檻？ | 若觸發要動 `eslint.config.js` 與目錄                   | 不觸發：F1 的拆分門檻寫在 `components/ui/` 內部；本元件放 `components/` 外層，不屬 `ui/`。請 sd 在 `system-design.md` 確認                                                                       |
| 3   | issue 寫「擴充 `components/ui/pagination.tsx`」，這裡改成新建 `components/list-pagination.tsx` 並沿用原檔零件。  | 與 issue 文字不同；位置也和 sd 的 system-design 要一致 | 同意放 `components/`：`ui/` 的原語不應依賴 `NativeSelect`（`list-toolbar`）與 `lib/use-page-params`；原零件與其測試完全不動                                                                      |
| 4   | 元件展示頁要不要加 `ListPagination` 的兩種版型？                                                                 | tasks 多一項；展示頁與其完整性測試也要更新             | 不加：它只是現有零件的組合、畫面與既有展示的「分頁」相同；若要加由 sd 決定                                                                                                                       |
