# System Design

本次無後端變更：沒有新的 Router、Service、Repository、Model、Pydantic schema，沒有端點、欄位或錯誤碼異動，沒有資料表異動，也沒有 `backend/app/core/` 的共用元件異動。後端列表端點的 `limit`／`offset` 契約維持不變（api-agent-rules A3）。本設計只處理前端資料流的邊界：網址的 `page`／`limit` 由哪一處讀取、整理與換算，以及怎麼交給既有的列表 API 呼叫。

## 分層與類別

後端沒有 Router → Service → Repository 的新增或修改，所以不畫後端類別。下圖是前端的職責邊界：共用層新增一個「頁次與每頁筆數」的處理點，兩頁的網址 hook 各自保留自己的篩選條件，只把頁次部分委派給它。

共用處理點放在 `frontend/src/lib/`（建議檔名 `use-page-url-params.ts`；最終命名由 planner 在 tasks 定）。搜過：`frontend/src/lib/` 沒有任何頁次或分頁的共用函式；兩頁各自宣告 `PAGE_SIZES`、`readLimit`、`readPage`（任務列表）與 `readLimit`、`readOffset`、`(page-1)*limit`（使用者管理），因此是「兩處既有實作收斂成一處」，不是憑空新增（R1）。

```mermaid
classDiagram
  class PageUrlParams {
    <<lib: 共用處理點>>
    +PAGE_SIZES: 20, 50, 100
    +DEFAULT_PAGE_SIZE: 20
    +readPageParams(search URLSearchParams) PageParams
    +writePageParams(base URLSearchParams, params PageParams) URLSearchParams
    +toApiRange(params PageParams) LimitOffset
    +clampPage(page number, totalPages number) number
  }
  class PageParams {
    +limit: PageSize
    +page: number
  }
  class LimitOffset {
    +limit: number
    +offset: number
  }
  class UseTaskListParams {
    <<features/task-management/task-list>>
    +readTaskListParams(search, outputTypeKeys) TaskListParams
    +toListTasksParams(params) ListTasksParams
    +fixOutOfRangePage(languageSwitched, totalPages)
  }
  class UseUserListParams {
    <<features/admin/user-management>>
    +readUserListParams(search) UserListParams
    +toListUsersParams(params) ListUsersParams
  }
  class useListTasks {
    <<generated: listTasks>>
  }
  class useListUsers {
    <<generated: listUsers>>
  }
  PageUrlParams ..> PageParams
  PageUrlParams ..> LimitOffset
  UseTaskListParams --> PageUrlParams : 頁次與每頁筆數
  UseUserListParams --> PageUrlParams : 頁次與每頁筆數
  UseTaskListParams ..> useListTasks : limit, offset
  UseUserListParams ..> useListUsers : limit, offset
```

資料流邊界（每一條都是本設計的約束）：

- 網址只有 `page`（1 起算）與 `limit`；頁面元件、查詢 hook、分頁列都只看到 `page`，不碰 `offset`（F4）。
- `offset = (page - 1) * limit` 只在共用處理點的 `toApiRange` 算一次；兩頁的 `toListTasksParams`、`toListUsersParams` 呼叫它，不自寫乘法（A3 反例）。使用者管理現有的 `page = floor(offset / limit) + 1` 反向換算一併移除。
- 共用處理點只管頁次與每頁筆數的讀取、正規化、寫回與換算；篩選條件（`keyword`、`q`、`role`、`status`、`output_type`、`run_stage`）仍由各頁 hook 管，共用處理點不認識它們，也不改動網址上它不認識的參數（沿用現行 `writeTaskListParams` 的寫法）。對應待決 3。
- 超出總頁數後怎麼修正（回第一頁或停最後一頁）由各頁決定，共用處理點只提供 `clampPage` 之類的純函式，不自己改網址。任務列表保留 Q25 的「語言切換後停最後一頁」，其餘情況回第一頁。
- 寫網址一律取代目前這一筆瀏覽紀錄（replace）。對應待決 5。

## 關鍵情境

標題沿用規格 03-01 的驗收標準名稱；使用者管理沒有對應的規格 Scenario（待決 2），先以「建議答案」畫出，clarification 定案後再對名稱。畫到 API 呼叫送出為止，不畫畫面。

### Scenario: 網址頁次無效或超出時載入第一頁並整理網址（03-01-S20；使用者管理比照，待決 2）

```mermaid
sequenceDiagram
  participant Browser as 網址（?page=…&limit=…）
  participant Page as 列表頁
  participant PageHook as 頁面網址 hook
  participant Shared as 共用處理點（lib）
  participant Api as listTasks / listUsers
  Browser->>Page: 進入頁面
  Page->>PageHook: 讀取網址
  PageHook->>Shared: readPageParams(search)
  alt page 不是純數字、不是安全整數或不大於 0
    Shared-->>PageHook: page = 1
  else limit 不是 20／50／100
    Shared-->>PageHook: limit = 20
  end
  PageHook->>Shared: writePageParams(search, params)
  Shared-->>PageHook: 預設值省略後的網址
  PageHook->>Browser: replace（不留瀏覽紀錄）
  PageHook->>Shared: toApiRange(params)
  Shared-->>PageHook: limit, offset = (page - 1) * limit
  PageHook->>Api: GET limit, offset（加上各頁自己的篩選）
  alt 回應 total_pages 小於 page（網址頁次超出）
    Api-->>PageHook: items 為空、total_pages = N
    PageHook->>Browser: 以第一頁整理網址並重取（任務列表：語言切換後改停最後一頁）
  end
```

### Scenario: 換條件或換每頁筆數回第一頁，換頁只改 page（03-01 §排序與分頁、§查詢條件保留在網址；06-01 §帳號列表 第 6 條）

```mermaid
sequenceDiagram
  participant User as 使用者操作
  participant PageHook as 頁面網址 hook
  participant Shared as 共用處理點（lib）
  participant Browser as 網址
  participant Api as listTasks / listUsers
  User->>PageHook: setPage(n) / setLimit / 篩選條件
  alt 換頁
    PageHook->>Shared: writePageParams({ limit, page: max(1, n) })
  else 換條件或換每頁筆數
    PageHook->>Shared: writePageParams({ limit, page: 1 })
  end
  Shared-->>PageHook: 新網址（保留不認識的參數）
  PageHook->>Browser: replace
  PageHook->>Shared: toApiRange(params)
  PageHook->>Api: GET limit, offset
  Api-->>PageHook: envelope（items, total, total_pages）
```

### Scenario: 使用者管理舊連結 `?offset=N`（待決 1、7）

```mermaid
sequenceDiagram
  participant Browser as 網址（?offset=20）
  participant PageHook as UseUserListParams
  participant Shared as 共用處理點（lib）
  participant Api as listUsers
  Browser->>PageHook: 進入頁面
  PageHook->>Shared: readPageParams(search)
  Note over Shared: 只讀 page 與 limit，不讀 offset
  Shared-->>PageHook: page = 1
  PageHook->>Browser: replace，網址不含 offset
  PageHook->>Api: GET limit=20, offset=0
```

整理網址時要連帶移除 `offset`：這是使用者管理 hook 自己的一行處理（它是該頁已退役的參數），不放進共用處理點，共用處理點仍不認識它不管的參數。若 clarification 選擇保留 `offset` 原樣，這條 Scenario 改為「不認識的參數維持原樣」，其餘不變。

## 常駐文件異動

本次無常駐文件異動（`backend-modules.mdx`、字典、ER 都不動；前端共用層沒有對應的常駐文件）。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（`backend/app/core/` 未變更）。前端共用處理點的呼叫約定：純函式加一個薄 hook，同步執行，不丟例外（無效輸入一律正規化成預設值，不屬使用者可修正的拒絕，也不是伺服器故障）；無非同步、無重試或清理；不持有狀態，生命週期隨呼叫它的頁面 hook；下一個已知呼叫者是標記清單、標記工作區、資料集分析列表（尚未實作），它們只傳入自己的 `URLSearchParams`，取得 `page`、`limit` 與 `limit`／`offset`。

## 權限檢查點

無變更。沒有新端點，權限與欄位遮蔽維持後端現狀；網址的 `page`／`limit` 只影響取哪一段，不繞過授權。

測試集答案隔離：無風險。共用處理點只處理頁次與每頁筆數，不碰回應內容；任務列表與使用者管理的回應欄位與遮蔽不變。

## 待決問題

延續 system-analysis 的 7 題，下列是對本設計的影響與採用的建議答案；全部仍待 clarification 在停點定案，本設計不替維護者選邊。

| #   | 設計採用的建議答案                                                              | 若不同意的影響                                                                                                         |
| :-- | :------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------- |
| 1   | 忽略 `offset`、第一頁載入並從網址移除（使用者管理 hook 一行處理）               | 若要轉換：共用處理點多一個相容分支，違背「換算只在一處」的單純性；應重新設計                                           |
| 2   | 使用者管理超出頁次比照任務列表，視同無效、回第一頁；規格 06-01 缺條文需維護者補 | 現況 `use-user-list.ts` 是把超出頁次移到最後一頁，與此建議不同，採建議答案就要改該行為與其測試（`user-list.test.tsx`） |
| 3   | 共用處理點只管讀取、正規化、寫回、換算，超出修正由各頁決定                      | 若共用處理點也管超出修正，需介面增加「語言切換」概念，與任務列表耦合                                                   |
| 4   | 沿用任務列表現行判定：`/^\d+$/`、安全整數、大於 0，其餘第一頁；`007` 的處理待定 | 影響共用處理點單元測試的邊界案例集合（原型 `/^[1-9]\d*$/` 會把 `007` 視為無效，現行程式視為第 7 頁）                   |
| 5   | 兩頁一律 replace                                                                | 若進入時整理網址要 push，需讓寫入函式多一個模式參數                                                                    |
| 6   | 不建 F4 自動檢查，驗收報告記「檢查待建置」                                      | 若要建，另開單，不併入本單                                                                                             |
| 7   | 同待決 1（頁籤保存的舊 `offset` 同樣被忽略）                                    | 同待決 1                                                                                                               |

技術面另記兩點：(a) 交易邊界與 session 不適用（無後端變更）；(b) 效能無疑慮，請求次數與現況相同，超出頁次的修正沿用現行「取到空頁再重取一次」的做法。
