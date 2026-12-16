# Proposal

## Why

兩個頁碼式表格頁對「網址的頁次」記法不一致：任務列表記 `page`（1 起算），使用者管理記 `offset`；兩頁還各自宣告每頁筆數選項、各自做 `page` 與 `offset` 的換算。維護者 2026-12-16 裁定（Epic #1087）：頁碼式表格網址一律記 `page` 與 `limit`、不記 `offset`，換算只在前端共用 hook 一處（`frontend-agent-rules` F4、`api-agent-rules` A3、`ux-conventions` UXC-11）。規則文件（#1088）與原型（#1089）已改，程式是最後一塊；標記清單、標記工作區、資料集分析列表（#738、#773、#775）即將實作，先有共用處理點它們才不會各寫一份。

## What Changes

- 前端共用層新增「頁次與每頁筆數」共用 hook `frontend/src/lib/use-page-params.ts`（匯出 `usePageParams`）：讀網址的 `page`、`limit`，無效值正規化（`limit` 限 20／50／100，預設 20；`page` 須為純數字、安全整數、大於 0，否則第 1 頁；`007` 當第 7 頁並整理成 `page=7`），寫回網址時預設值省略並保留不認識的參數，並把頁次換成列表要取的範圍（`offset = (page - 1) * limit`，全站只此一處）。共用 hook 只管讀、正規化、寫、換算，超出頁次怎麼修正留在各頁（clarification Q3、Q4、Q5）。
- 任務列表改用共用 hook；行為不變（換條件回第 1 頁、不留瀏覽紀錄、無效值整理網址、換語言後超出停最後一頁）。
- 使用者管理改用共用 hook；**BREAKING（僅限網址）**：網址由 `offset` 改記 `page`；舊連結 `?offset=N` 的 `offset` 被忽略、以第 1 頁載入並由使用者管理自己的 hook 從網址拿掉，不換算（clarification Q2）。站內不產生舊連結，影響限於使用者書籤與已存在的工作區頁籤。
- 使用者管理的頁次超過最後一頁，由現行「拉回最後一頁」改為「回第 1 頁並以取代方式整理網址」；進入頁面時新增整理網址的行為，整理時保留不認得的參數（clarification Q1、Q4、Q6；規格 06-01 §帳號列表 第 7～11 條、Q22、S93–S99 已由維護者回寫）。
- 單元測試（共用 hook 的換算、無效值、邊界）與 e2e 對應更新；使用者管理既有測試的 `offset` 斷言改為 `page`。
- 不變：API 的 `limit`／`offset` 契約、後端、分頁列元件的外觀與文案、`docs/specs/`（06-01 回寫已完成）、PRD、原型、設計 token。不建立 F4 的自動檢查，驗收註明「F4 檢查仍待建置」（clarification Q7）。原型兩頁的同步由主 session 另開 `[UI]` 單，不擋本單。

## Capabilities

### New Capabilities

- `page-url-params`: 頁碼式表格頁把頁次與每頁筆數記在網址的共同行為：`page`／`limit` 名稱與起算、預設值省略、無效值與前導零正規化、整理網址以取代方式寫入、頁次換成 API 範圍只在一處、保留不認識的參數、共用處理點不決定超出頁次的修正。是跨頁的耐久行為，之後三個列表頁沿用。

### Modified Capabilities

- `user-management`: Requirement「列表分頁並保留查詢條件」把網址的頁次由 `offset` 改為 `page`，兩個既有 Scenario 改寫；新增 Requirement「查詢條件寫進網址」與「無效或舊的網址整理成第 1 頁」，Scenario 名稱對應規格 06-01 的 S93–S99。

`task-list` 不需要 delta：其 Requirement「查詢條件寫進網址且不留瀏覽紀錄」、「依更新時間由新到舊分頁」已經以 `page`、`limit` 描述，且現行程式對 `page=007` 已當第 7 頁、對不認得的參數已保留；clarification Q3、Q4 在任務列表上等於現況，Q1 的第 1 頁與 Q25 的最後一頁也已在該條文中。

## Impact

- 前端程式：`frontend/src/lib/`（新增 `use-page-params.ts` 與其測試；屬共用層，派工不與其他產品程式單同波）、`frontend/src/features/task-management/task-list/use-task-list-params.ts`、`frontend/src/features/admin/user-management/use-user-list-params.ts`、`use-user-list.ts` 與它們的測試；e2e：`e2e/task-management/`、`e2e/admin/user-management.spec.ts`。
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（規劃階段已先改，實作時依實際檔名與介面校正）。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 不動。
- API／後端／資料庫：無變更；`backend/openapi.json` 與前端 generated client 不需重新產生。無權限、欄位遮蔽與測試集答案隔離變動。
- 使用者可見：畫面無新控制項與新文案；使用者管理的網址由 `offset` 改 `page`，舊連結退化為第 1 頁。
- 工作區頁籤（規格 07-02）：已存著 `offset` 的使用者管理頁籤網址同樣被忽略並整理（clarification Q2）。

## 引用的需求來源

- Issue #1090、Epic #1087；Ready gate 對照紀錄（2026-12-16）。
- 規則與慣例：`frontend-agent-rules.mdx` F4；`api-agent-rules.mdx` A3；`design/system/ux-conventions.md` UXC-11；`docs/prototype/navigation.mdx` §網址參數（v1.4.1）。
- 規格：03-01 任務列表 §排序與分頁、§查詢條件保留在網址、§語言切換、§邊界情況（S18、S20、S27、S66；Q13、Q25、Q30）；06-01 使用者管理 §帳號列表 第 7～11 條、§邊界情況、§已確認決議 Q22（S93–S99；S11、S14、S15）；07-02 工作區頁籤 §切換頁籤與狀態還原。
- 已封存 change：`2026-12-11-task-list`（D8、D14）、`2026-12-04-user-management`。
- 待決問題：全部由 `clarification.md` 的 Q1–Q8 與 P1–P4 定案，沒有未決項。
