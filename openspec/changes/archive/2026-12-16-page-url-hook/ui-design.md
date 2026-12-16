# UI Design

本次**沒有視覺變更**：不新增控制項、不新增文案，分頁列、表格、工具列的外觀與行為不變（Ready gate 對照紀錄，issue #1090，2026-12-16：規格與原型一致，無落差）。變的只有**網址狀態的記法與處理位置**：使用者管理的網址由 `offset` 改記 `page`，兩頁的 `page`、`limit` 都交給前端共用層的一個 hook 讀、整理、寫、換算。因為這是前端要照著做的結構，所以仍把網址狀態、hook 位置與四種狀態寫在這裡；沒有視覺差異，所以「版面與控制項對照」只寫「分頁列沒有改變」的回歸預期，沒有任何例外。

> 待決問題已由 `clarification.md` 定案（Q1–Q8），本份以「〔Q N〕」標出依賴它的地方；沒有未決問題。

## 頁面與路由

| 路由                         | 頁面                                                         | 對應的規格                                                                              | 需要的角色                                         |
| :--------------------------- | :----------------------------------------------------------- | :-------------------------------------------------------------------------------------- | :------------------------------------------------- |
| `/task-management/task-list` | `TaskListPage`（`pages/task-management-task-list/`，不變）   | 規格 03-01 §排序與分頁、§查詢條件保留在網址、§語言切換                                  | 登入後的平台成員與系統管理員（不變）               |
| `/admin/user-management`     | `UserManagementPage`（`pages/admin-user-management/`，不變） | 規格 06-01 §帳號列表（規格 06-01 的網址與超出頁次條文由 `spec-writing` 回寫，見〔Q1〕） | 系統管理員，包在 `RequireSystemAdminRoute`（不變） |

路由、進入方式、離開與返回都不變，沿用 `frontend-routes.mdx` 兩列與模組 Logic Flow 節點（任務管理模組 P1；系統管理模組 P1），本次不新增節點、不改連線。

### 兩頁的網址狀態（本次的重點）

| 項目                   | 任務列表                                                                                                                                                                                                                             | 使用者管理                                                                                                                                                                         |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 網址參數               | `keyword`、`output_type`、`run_stage`、`status`、`limit`、`page`                                                                                                                                                                     | `q`、`role`、`status`、`limit`、`page`（**`offset` 移除**）                                                                                                                        |
| `page`                 | 正整數，從 1 起算；第 1 頁不寫                                                                                                                                                                                                       | 同左                                                                                                                                                                               |
| `limit`                | 20／50／100，預設 20；20 不寫                                                                                                                                                                                                        | 同左                                                                                                                                                                               |
| 無效值正規化           | 非 20／50／100 的 `limit` 當 20；不是正整數的 `page` 當 1（判定：純數字、安全整數、大於 0；前導零 `007` 當第 7 頁並整理成 `page=7`；小數、負數、0、非數字、超過安全整數回第 1 頁，〔Q3〕）；以**取代**的方式整理網址，不留紀錄〔Q6〕 | 同左；進入頁面時也整理一次網址（現況使用者管理不整理，這是新增的行為，與任務列表一致）                                                                                             |
| 舊參數 `offset`        | 不適用                                                                                                                                                                                                                               | 忽略，以第 1 頁載入，並以取代的方式把 `offset` 從網址拿掉，不換算成頁次；工作頁籤裡已存著 `offset` 的網址同樣處理〔Q2〕；拿掉 `offset` 由使用者管理自己的 hook 做，不放進共用 hook |
| 其他不認得的參數       | 保留原位（現況）                                                                                                                                                                                                                     | 改為保留，只動自己認得的參數（現況會整條重組、丟掉不認得的）〔Q4〕                                                                                                                 |
| 寫入方式               | 一律取代（`replace`），改條件、換頁、整理網址都不進瀏覽紀錄〔Q6〕                                                                                                                                                                    | 同左（沿用原型 `replaceState`）                                                                                                                                                    |
| 換條件、換 `limit`     | `page` 回第 1 頁                                                                                                                                                                                                                     | 同左                                                                                                                                                                               |
| 網址 `page` 超出總頁數 | 以第 1 頁載入並以取代的方式整理網址（規格 03-01 §邊界情況、S20；〔Q1〕）。原型 `task-list.html:1192` 目前夾到最後一頁，由 Q1 的 `[UI]` 原型同步單處理，不擋本單                                                                      | 與任務列表一致，第 1 頁並以取代的方式整理網址〔Q1〕；現況程式與原型 `user-management.html:1024` 是拉回最後一頁，程式改掉，原型由同一張 `[UI]` 單處理                               |
| 結果變少造成目前頁超出 | 剛切換語言才停在最後一頁，其餘回第 1 頁（規格 03-01 §語言切換 第 2 條、Q25、S66）；這個判斷**留在任務列表自己的 hook**〔Q5〕                                                                                                         | 無此情境（刪除後的焦點移轉是既有行為，頁次超出同上一格，回第 1 頁）                                                                                                                |
| 傳給 API               | `limit`、`offset = (page − 1) × limit`，只由共用處理點算                                                                                                                                                                             | 同左                                                                                                                                                                               |

超出頁次需要知道總頁數，所以必須等第一次列表回應之後才判斷；判斷時機與現況任務列表的 `correctOverflow` 相同（總筆數已知、`page` > 總頁數、且總筆數為 0 時視為第 1 頁，不是超出）。共用處理點只負責「讀、整理、寫、換算」，**不負責超出後怎麼修正**〔Q5〕；修正是各頁自己用共用處理點的寫入功能做。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改）

| 節              | 異動 | 摘要                                                                                                                      |
| :-------------- | :--- | :------------------------------------------------------------------------------------------------------------------------ |
| §路由           | 改   | 使用者管理列網址由 `offset` 改記 `page`，頁次與每頁筆數經 `lib/use-page-params`；移除「目前實作仍用 `offset`」的句子      |
| §頁面與功能元件 | 改   | `TaskListPage`、`UserManagementPage` 兩列註明 `limit`、`page` 交給 `lib/use-page-params`，使用者管理不再自己換算 `offset` |
| §目錄           | 改   | `lib/` 列加上 `use-page-params`                                                                                           |
| §決策紀錄       | 加   | 2026-12-16 一列，來源 issue #1090                                                                                         |

## 元件樹

沒有新增或移除畫面上的元件；兩頁的元件樹與 `frontend-routes.mdx` 的 `TaskListPage`、`UserManagementPage` 兩列相同，下面只列「受本次影響」的部分：網址狀態的 hook 層。畫面元件一律沿用既有程式實作。

```text
共用層
└─ usePageParams（頁次與每頁筆數的網址處理點）
     設計系統無對應元件規格（不是畫面元件，是 hook）：新建，放 frontend/src/lib/use-page-params.ts
     同檔匯出：每頁筆數選項 PAGE_SIZES（20／50／100）與 PageSize 型別、讀取與整理頁次與每頁筆數的函式、
     寫入（預設值省略、保留其他參數、取代歷史紀錄）、把頁次與每頁筆數換成 API 的 limit／offset 的函式
     單元測試放 frontend/src/lib/use-page-params.test.ts（名稱與匯出的最終簽章由 system-design 定，本份只定位置與職責）

TaskListPage
└─ TaskListView（features/task-management/task-list/）
   ├─ useTaskListParams        不是元件，沿用 frontend/src/features/task-management/task-list/use-task-list-params.ts
   │                           改：limit、page 的讀、整理、寫、換算改呼叫 usePageParams；保留關鍵字、輸出類型、階段、狀態、
   │                           搜尋停頓 300 毫秒、換語言後停最後一頁的判斷（correctOverflow、settleLanguage）
   ├─ TaskListFilters          list-toolbar.md：沿用 frontend/src/components/ui/list-toolbar.tsx（不變）
   ├─ TaskTable／骨架／空狀態   data-table.md：沿用 frontend/src/components/ui/data-table.tsx；
   │                           skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；
   │                           empty-state.md：沿用 frontend/src/components/ui/empty.tsx；
   │                           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（不變）
   └─ TaskListPagination       pagination.md：沿用 frontend/src/components/ui/pagination.tsx（不變，task-list-pagination.tsx 是它的業務包裝）

UserManagementPage
└─ UserManagementView（features/admin/user-management/）
   ├─ useUserListParams        不是元件，沿用 frontend/src/features/admin/user-management/use-user-list-params.ts
   │                           改：移除 offset 與自己換算的頁次；q、role、status、搜尋停頓 300 毫秒保留；limit、page 改呼叫 usePageParams；
   │                           進入時整理網址、拿掉 `offset`（新，〔Q2〕）；列表回來後頁次超出回第 1 頁（新，〔Q1〕）
   ├─ AdminTabs                content-tabs.md：沿用 frontend/src/components/ui/content-tabs.tsx（不變）
   ├─ UserListToolbar          list-toolbar.md：沿用 frontend/src/components/ui/list-toolbar.tsx（不變）
   ├─ UserTable／骨架／空狀態   data-table.md：沿用 frontend/src/components/ui/data-table.tsx；
   │                           skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；
   │                           empty-state.md：沿用 frontend/src/components/ui/empty.tsx；
   │                           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（不變）
   └─ UserListPagination       pagination.md：沿用 frontend/src/components/ui/pagination.tsx（不變，user-list-pagination.tsx 是它的業務包裝）
```

放置理由：這個 hook 不屬於任何一個 feature，兩個以上 feature 都會用（之後還有 #738、#773、#775），依 F5 只能放 `frontend/src/lib/`；`lib/` 本來就有 `use-locked-submit`、`use-access-loss` 這類跨 feature 的 hook。依賴方向：`features/` 可以 import `lib/`，反過來不行，所以 `usePageParams` 不得 import 任何 feature；`PAGE_SIZES` 因此從兩個 feature 各一份收成 `lib/` 一份，兩個 feature 的 `use-*-params.ts` 改為 re-export 或直接改 import 由 system-design 決定。共用處理點**只管 `page` 與 `limit`，不管篩選條件**，各頁的篩選參數仍留在各頁自己的 hook（system-analysis §跨模組依賴）。

## 資料來源

資料來源不變，只改「`offset` 由誰算」。

| 區塊                   | operationId                               | 查詢參數與網址狀態                                                                                                                                                                            | 快取鍵／失效時機                                                                                              |
| :--------------------- | :---------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| 任務列表表格與分頁列   | `listTasks`（現況 hook 為 `useTaskList`） | 網址 `keyword`、`output_type`、`run_stage`、`status`、`limit`、`page` → API `keyword`、`outputType`、`annotationStage`、`status`、`limit`、`offset`；`offset` 由 `usePageParams` 的換算函式給 | 不變；快取鍵沿用現況（帶 API 參數與介面語言），網址 `page` 與 API `offset` 一對一，所以快取鍵不會因此多出分支 |
| 使用者管理表格與分頁列 | `listUsers`（hook 為 `useListUsers`）     | 網址 `q`、`role`、`status`、`limit`、`page` → API `q`、`role`、`status`、`limit`、`offset`                                                                                                    | 不變；`useCreateUser` 成功後仍使 `listUsers` 失效並回第 1 頁（寫入 `page` 而非 `offset`）                     |

API 契約不變（`limit`／`offset` 維持，A3），本次沒有新 operationId；`api-contract.md` 由 sd 處理，與本份的對應關係只有「`offset` 由前端共用處理點換算」。

## 狀態管理

| 類別          | 放哪裡                                                                                                                                                        |
| :------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 伺服器狀態    | TanStack Query：`listTasks`、`listUsers`（不變）                                                                                                              |
| URL 狀態      | `page`、`limit` 與各頁篩選參數放 query string（可分享、可重新整理）；頁碼式表格記 `page`（從 1 起算）與 `limit`，不記 `offset`                                |
| 純 UI 狀態    | 搜尋框打字中的文字、語言剛切換的一次性標記（只在任務列表）；不進網址、不進全域 store                                                                          |
| 全域 store    | 不需要；兩頁的狀態一直在網址上與元件內                                                                                                                        |
| mutation 之後 | 不變：任務列表刪除成功後使 `listTasks` 失效；使用者管理各寫入使 `listUsers` 與相關 `listAccountChanges` 失效。新增使用者成功後回第 1 頁，改為把 `page` 設為 1 |

換算只在 `usePageParams` 一處：頁面、元件、`toListTasksParams`、`useUserList` 都不得再寫 `(page - 1) * limit` 或 `offset / limit`（F4 反例、A3 反例；F4 的自動檢查「待建置」，本單不建，靠審查，〔Q7〕）。

## 畫面狀態

四種狀態與現況相同，**本次不改任何呈現**；下表只標出與頁次有關的兩個接點。

| 狀態             | 任務列表                                                                                                                                                                 | 使用者管理                                                                                                                                                                                                                                    |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading          | 第一次讀取畫表頭加骨架列、不畫分頁列；改條件或換頁保留目前的列（不變）。請求用正規化後的值送出，不等網址整理完成、沒有擋住請求的旗標（輸出類型名單回來前不送，維持現況） | 第一次讀取畫骨架；換頁或改篩選保留舊列並標 `aria-busy`（不變）。**新增**：請求用正規化後的值送出，不等網址整理完成、沒有擋住請求的旗標；格式不對的 `page` 與舊的 `offset` 不會進到請求，格式正確但超出的 `page` 先送一次，回來後修正為第 1 頁 |
| error            | 表格內的讀取失敗列加重試，不畫分頁列（不變）                                                                                                                             | 錯誤橫幅加「重試」（不變）                                                                                                                                                                                                                    |
| empty            | 「尚無任務」或「找不到符合條件的任務」（不變）；**頁次超出且總筆數為 0** 不算超出，不改網址                                                                              | 「清除篩選」的空狀態（不變）；同左                                                                                                                                                                                                            |
| 無權限           | `401`／`403 PERMISSION_DENIED` 內容區換成「無法開啟任務列表」無權限畫面（不變）                                                                                          | 導向儀表板（不變），頁面不掛載、不送請求                                                                                                                                                                                                      |
| 欄位被遮蔽       | 本次不涉及                                                                                                                                                               | 本次不涉及                                                                                                                                                                                                                                    |
| 表單驗證／送出中 | 本次不涉及                                                                                                                                                               | 本次不涉及（三個對話框的送出中鎖定不變）                                                                                                                                                                                                      |

超出頁次的修正發生在**第一次成功回應之後**，不顯示錯誤、不顯示提示，畫面從第 1 頁（任務列表的語言切換情境為最後一頁）重新載入；格式正確但超出的 `page` 會先送一次請求；那次回來的空列不得顯示成「空白」或「無資料」（修正完成前維持保留舊列／骨架）。

## 版面與控制項對照

沒有視覺變更（保留完整內容的寫法見〔Q8〕），所以沒有新的版面預期；下表是**回歸預期**：分頁列與每頁筆數控制項的位置、排列與停用條件在兩頁都與改版前相同。原型視圖用 `design/system/handoff/manifest.json` 的視圖 ID。

| 區塊                                                     | 視窗寬度  | 原型視圖                                  | 畫面狀態             | 可驗證的預期                                                                                                                                                                                        | 例外 |
| :------------------------------------------------------- | :-------- | :---------------------------------------- | :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 任務列表的分頁列（總筆數與頁次、每頁筆數選單、頁碼按鈕） | 桌面 1470 | `task-management/task-list#state-default` | 已載入、多於一頁     | 分頁列在表格卡片下方；顯示「共 N 筆 · 第 X / Y 頁」，目前頁碼按鈕為使用中樣式；第 1 頁時上一頁停用、最後一頁時下一頁停用；網址帶 `?page=2&limit=50` 重新載入後，使用中頁碼為 2、每頁筆數選單顯示 50 | 無   |
| 任務列表的分頁列                                         | 手機 390  | `task-management/task-list#state-default` | 已載入、多於一頁     | 與桌面相同的控制項，不新增或移除；排列方式不變（沿用 `pagination.md` 的斷點行為）                                                                                                                   | 無   |
| 使用者管理的分頁列                                       | 桌面 1470 | `admin/user-management#state-default`     | 已載入、多於一頁     | 同上；點第 3 頁後網址是 `?page=3`（不含 `offset`），上一頁回第 2 頁時網址是 `?page=2`，回第 1 頁時網址沒有 `page`；改每頁筆數為 50 後網址是 `?limit=50`（沒有 `page`），選單顯示 50                 | 無   |
| 使用者管理的分頁列                                       | 手機 390  | `admin/user-management#state-default`     | 已載入、多於一頁     | 與桌面相同的控制項，不新增或移除；沿用現況排列                                                                                                                                                      | 無   |
| 使用者管理，帶舊網址                                     | 桌面 1470 | `admin/user-management#state-default`     | 以 `?offset=20` 進入 | 顯示第 1 頁、使用中頁碼為 1，網址變成沒有 `offset`（〔Q2〕）                                                                                                                                        | 無   |

有變體的控制項（按鈕、徽章等）都沿用現況，**本次不改任何控制項的元件變體與底色**，所以不另列原型 class 與前端變體對照。

### 已核可例外

無。

### 待維護者確認

無。

## 元件與 design token

沒有新增或變動的 token、圖示與元件；兩頁所有元件沿用 `design/system/components/` 與既有語意 token，沒有新的語意需求。a11y 與響應式沿用現況：分頁按鈕的可讀名稱、`aria-current`、鍵盤操作與焦點不變，頁次整理網址不搶焦點、不重設捲動位置、不彈出提示。

## 待決問題

無。`system-analysis.md` 待決 1–7 與本份先前的待決 8–10 都已由 `clarification.md` 定案：

| 編號 | 內容                     | 結論                                                                                                                                            |
| :--- | :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1   | 網址頁次超出最後一頁     | 兩頁都回第 1 頁並以取代的方式整理網址；任務列表換語言後停最後一頁（03-01 Q25）不變；規格 06-01 由 `spec-writing` 補條文，原型另開 `[UI]` 單同步 |
| Q2   | 使用者管理舊 `?offset=N` | 忽略並拿掉，第 1 頁，不換算；由使用者管理自己的 hook 拿掉                                                                                       |
| Q3   | `page=007`               | 第 7 頁，網址整理成 `page=7`                                                                                                                    |
| Q4   | 不認得的參數             | 兩頁都保留                                                                                                                                      |
| Q5   | 共用 hook 邊界           | 只管讀、正規化、寫、換算；超出修正留在各頁                                                                                                      |
| Q6   | 整理網址                 | 一律取代                                                                                                                                        |
| Q7   | F4 自動檢查              | 本單不建，驗收註明待建置                                                                                                                        |
| Q8   | 本份寫法                 | 保留完整網址狀態表與 hook 位置                                                                                                                  |

## 自檢紀錄

- prototype 已打開並對過：`admin/user-management.html:958`–`:991`（只認 `/^[1-9]\d*$/` 的 `page`，預設值省略，`replaceState`）、`task-management/task-list.html:851`、`:1532`、`:1189`–`:1193`。
- UXC-11、`navigation.mdx` §網址參數（1.4.1）、F4、A3 均核對：`page` 從 1 起算、不記 `offset`、換算在共用 hook 一處。
- `design-gaps.md` 沒有與頁次網址相關的登記；`pagination.md` §外觀已寫「每個清單頁各自算頁數」，與本次共用處理點不衝突（本次不碰頁碼按鈕的顯示算法）。
- 標記清單、標記工作區、資料集分析列表尚未實作，不在本次範圍。
