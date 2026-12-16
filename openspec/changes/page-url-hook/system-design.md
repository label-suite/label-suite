# System Design

本次無後端變更：沒有新的 Router、Service、Repository、Model、Pydantic schema，沒有端點、欄位或錯誤碼異動，沒有資料表異動，也沒有 `backend/app/core/` 的共用元件異動。後端列表端點的 `limit`／`offset` 契約維持不變（api-agent-rules A3）。本設計只處理前端資料流的邊界：網址的 `page`／`limit` 由哪一處讀取、整理與換算，以及怎麼交給既有的列表 API 呼叫。

## 分層與類別

後端沒有 Router → Service → Repository 的新增或修改，所以不畫後端類別。下圖是前端的職責邊界：共用層新增一個「頁次與每頁筆數」的處理點，兩頁的網址 hook 各自保留自己的篩選條件，只把頁次部分委派給它。

共用處理點放在 `frontend/src/lib/`（檔名 `frontend/src/lib/use-page-params.ts`，匯出 `usePageParams`）。搜過：`frontend/src/lib/` 沒有任何頁次或分頁的共用函式；兩頁各自宣告 `PAGE_SIZES`、`readLimit`、`readPage`（任務列表）與 `readLimit`、`readOffset`、`(page-1)*limit`（使用者管理），因此是「兩處既有實作收斂成一處」，不是憑空新增（R1）。

```mermaid
classDiagram
  class usePageParams {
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
  usePageParams ..> PageParams
  usePageParams ..> LimitOffset
  UseTaskListParams --> usePageParams : 頁次與每頁筆數
  UseUserListParams --> usePageParams : 頁次與每頁筆數
  UseTaskListParams ..> useListTasks : limit, offset
  UseUserListParams ..> useListUsers : limit, offset
```

資料流邊界（每一條都是本設計的約束）：

- 網址只有 `page`（1 起算）與 `limit`；頁面元件、查詢 hook、分頁列都只看到 `page`，不碰 `offset`（F4）。
- `offset = (page - 1) * limit` 只在共用處理點的 `toApiRange` 算一次；兩頁的 `toListTasksParams`、`toListUsersParams` 呼叫它，不自寫乘法（A3 反例）。使用者管理現有的 `page = floor(offset / limit) + 1` 反向換算一併移除。
- 共用處理點只管頁次與每頁筆數的讀取、正規化、寫回與換算；篩選條件（`keyword`、`q`、`role`、`status`、`output_type`、`run_stage`）仍由各頁 hook 管，共用處理點不認識它們，也不改動網址上它不認識的參數，整理網址時兩頁都保留它們（沿用現行 `writeTaskListParams` 的寫法；clarification Q4、Q5）。
- 超出總頁數後怎麼修正（回第一頁或停最後一頁）由各頁決定，共用處理點只提供 `clampPage` 之類的純函式，不自己改網址。任務列表保留 Q25 的「語言切換後停最後一頁」，其餘情況回第一頁。
- 寫網址一律取代目前這一筆瀏覽紀錄（replace）；clarification Q6。

## 關鍵情境

標題沿用規格 03-01 的驗收標準名稱；使用者管理的對應 Scenario 由規格 06-01 回寫（clarification Q1）後對名稱。畫到 API 呼叫送出為止，不畫畫面。

### Scenario: 網址頁次無效或超出時載入第一頁並整理網址（03-01-S20；使用者管理比照，clarification Q1、Q3）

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
  alt page 不是純數字、不是安全整數或不大於 0（小數、負數、0、非數字）
    Shared-->>PageHook: page = 1
  else page 帶前導零（007）
    Shared-->>PageHook: page = 7，網址整理為 page=7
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
    PageHook->>Browser: 兩頁都以第一頁整理網址並重取（任務列表僅語言切換後改停最後一頁，03-01 Q25）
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

### Scenario: 使用者管理舊連結 `?offset=N`（clarification Q2）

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

整理網址時明確移除 `offset`：這是使用者管理 hook 自己的處理（該頁已退役的參數），不放進共用處理點；共用處理點與任務列表對不認得的參數一律保留（Q4）。工作頁籤裡已存著 `offset` 的網址同樣處理（Q2）。

## 常駐文件異動

本次無常駐文件異動（`backend-modules.mdx`、字典、ER 都不動；前端共用層沒有對應的常駐文件）。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（`backend/app/core/` 未變更）。前端共用處理點的呼叫約定：純函式加一個薄 hook，同步執行，不丟例外（無效輸入一律正規化成預設值，不屬使用者可修正的拒絕，也不是伺服器故障）；無非同步、無重試或清理；不持有狀態，生命週期隨呼叫它的頁面 hook；下一個已知呼叫者是標記清單、標記工作區、資料集分析列表（尚未實作），它們只傳入自己的 `URLSearchParams`，取得 `page`、`limit` 與 `limit`／`offset`。

## 權限檢查點

無變更。沒有新端點，權限與欄位遮蔽維持後端現狀；網址的 `page`／`limit` 只影響取哪一段，不繞過授權。

測試集答案隔離：無風險。共用處理點只處理頁次與每頁筆數，不碰回應內容；任務列表與使用者管理的回應欄位與遮蔽不變。

## 已決議項目

待決問題已在 `clarification.md` 全部定案，本設計依下列決議（不再列待決）：

| Q   | 決議                                                                                    | 對設計的影響                                                                                                     |
| :-- | :-------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| Q1  | 兩頁網址頁次超出都回第 1 頁並 replace 整理；任務列表換語言後停最後一頁不變              | 使用者管理現行把超出頁次拉回最後一頁（`use-user-list.ts:87`）要改為回第 1 頁，並改 `user-list.test.tsx` 對應斷言 |
| Q2  | 使用者管理忽略 `?offset=N`，第 1 頁並從網址移除；頁籤保存的舊網址同樣處理               | 移除由使用者管理 hook 做，不進共用 hook                                                                          |
| Q3  | 前導零 `007` 視為第 7 頁並整理成 `page=7`；小數、負數、0、非數字、超過安全整數回第 1 頁 | `readPageParams` 的判定與單元測試邊界案例；整理網址時值變了也要 replace                                          |
| Q4  | 兩頁整理網址都保留不認得的參數                                                          | 共用 hook 不刪未知參數；只有使用者管理明確拿掉 `offset`                                                          |
| Q5  | 共用 hook 只管 `page`／`limit` 的讀、正規化、寫、換算                                   | 超出修正與換語言規則留在各頁 hook                                                                                |
| Q6  | 兩頁一律 replace                                                                        | 寫入函式不需模式參數                                                                                             |
| Q7  | 不建 F4 自動檢查                                                                        | 驗收註明「F4 檢查仍待建置」                                                                                      |
| Q8  | ui-design 保留完整網址狀態表                                                            | 與本設計無關                                                                                                     |

技術面另記兩點：(a) 交易邊界與 session 不適用（無後端變更）；(b) 效能無疑慮，請求次數與現況相同，超出頁次的修正沿用現行「取到空頁再重取一次」的做法。
