# Proposal

## Why

兩個頁碼式表格頁對「網址的頁次」記法不一致：任務列表記 `page`（1 起算），使用者管理記 `offset`；兩頁還各自宣告每頁筆數選項、各自做 `page` 與 `offset` 的換算。維護者 2026-12-16 裁定（Epic #1087）：頁碼式表格網址一律記 `page` 與 `limit`、不記 `offset`，換算只在前端共用 hook 一處（`frontend-agent-rules` F4、`api-agent-rules` A3、`ux-conventions` UXC-11）。規則文件（#1088）與原型（#1089）已改，程式是最後一塊；標記清單、標記工作區、資料集分析列表（#738、#773、#775）即將實作，先有共用處理點它們才不會各寫一份。

## What Changes

- 前端共用層（`frontend/src/lib/`）新增一個「頁次與每頁筆數」的共用 hook：讀網址的 `page`、`limit`，無效值正規化（`limit` 限 20／50／100，預設 20；`page` 須為正整數，否則第 1 頁），寫回網址時預設值省略並保留它不認識的參數，並把頁次換成列表要取的範圍（`offset = (page - 1) * limit`，全站只此一處）。檔名採 `use-page-params.ts`（見下方「命名」）。
- 任務列表改用共用 hook；行為不變（換條件回第 1 頁、不留瀏覽紀錄、無效值整理網址、換語言後超出停最後一頁）。
- 使用者管理改用共用 hook；**BREAKING（僅限網址）**：網址由 `offset` 改記 `page`，舊深層連結 `?offset=N` 不再被解讀，以第 1 頁載入並整理網址〔待 clarification：待決 1、7〕。站內不產生舊連結，影響限於使用者書籤與已存在的工作區頁籤。
- 使用者管理進入頁面時新增「整理網址」行為，無效或超出總頁數的頁次視同無效、以第 1 頁載入〔待 clarification：待決 2、8；規格 06-01 沒有條文〕。
- 單元測試（共用 hook 的換算、無效值、邊界）與 e2e（使用者管理的網址斷言 `offset` 改 `page`）對應更新。
- 不變：API 的 `limit`／`offset` 契約、後端、分頁列元件的外觀與文案、`docs/specs/`、PRD、原型、設計 token。不建立 F4 的自動檢查（待建置，靠審查）〔待 clarification：待決 6〕。

### 命名

system-design 把共用 hook 寫成 `use-page-url-params.ts`，ui-design 與常駐文件 `docs/diagrams/architecture/frontend-routes.mdx`（§目錄、§決策紀錄已先改）寫成 `use-page-params.ts`（匯出名 `usePageParams`）。本 proposal 採 `use-page-params.ts`：常駐文件已先落地，且 system-design 自己註明「最終命名由 planner 定」。system-design 的檔名與介面名稱（`PageUrlParams`、`readPageParams`、`writePageParams`、`toApiRange`、`clampPage`）需回修對齊，見「待回修的上游不一致」。

## Capabilities

### New Capabilities

- `page-url-params`: 頁碼式表格頁把頁次與每頁筆數記在網址的共同行為：參數名稱與起算、預設值省略、無效值正規化、整理網址不留瀏覽紀錄、頁次換成 API 範圍只在一處、不認識的參數保留。放在獨立 capability 是因為它是跨頁的耐久行為，之後三個列表頁會沿用；放進 `frontend-code-boundaries` 會把業務行為混進分層規則。〔待 clarification：歸屬若改判，則併入既有 capability〕

### Modified Capabilities

- `user-management`: Requirement「列表分頁並保留查詢條件」。現行 Scenario「待套用期間清空關鍵字後改每頁筆數」與「待套用期間輸入新關鍵字後換頁」把網址寫成含 `offset`，需改為 `page`（換頁網址記 `page`、第 1 頁省略）；並補上網址頁次無效、超出與舊 `?offset=` 的 Scenario〔待 clarification：待決 1、2、4、7〕。
- `task-list`: 預判**行為無變更**。Requirement「查詢條件寫進網址且不留瀏覽紀錄」、「依更新時間由新到舊分頁」已經以 `page` 與 `limit=20&offset=40` 描述，不需 delta。只在 clarification 對待決 3、4、5（頁次邊界如 `page=007`、超出修正由各頁決定、一律 replace）下了需要寫進條文的決議時，才新增 delta，並與 `page-url-params` 的條文互相指涉不重抄〔待 clarification〕。

## Impact

- 前端程式：`frontend/src/lib/`（新增 `use-page-params.ts` 與其測試；屬共用層，派工不與其他產品程式單同波）、`frontend/src/features/task-management/task-list/use-task-list-params.ts`、`frontend/src/features/admin/user-management/use-user-list-params.ts` 及與換算相關的 `use-user-list.ts`，與它們的單元測試；e2e：`e2e/task-management/`、`e2e/admin/`。
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改，實作時依實際檔名與介面校正）。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 不動。
- API／後端／資料庫：無變更；`backend/openapi.json` 與前端 generated client 不需重新產生（api-contract 已確認）。無權限、欄位遮蔽與測試集答案隔離變動。
- 使用者可見：畫面無新控制項與新文案；使用者管理的網址由 `offset` 改 `page`，舊連結退化為第 1 頁。
- 工作區頁籤（規格 07-02）：已保存的使用者管理頁籤若含 `offset`，行為同舊連結〔待 clarification：待決 7〕。

## 引用的需求來源

- Issue #1090、Epic #1087；Ready gate 對照紀錄（2026-12-16）：規格與原型一致，無落差。
- 規則與慣例：`frontend-agent-rules.mdx` F4；`api-agent-rules.mdx` A3；`design/system/ux-conventions.md` UXC-11；`docs/prototype/navigation.mdx` §網址參數（v1.4.1）。
- 規格：03-01 任務列表 §排序與分頁、§查詢條件保留在網址、§語言切換、§邊界情況（S18、S20、S27、S66；Q13、Q25、Q30）；06-01 使用者管理 §帳號列表（S11、S14、S15，規格無網址條款）；07-02 工作區頁籤 §切換頁籤與狀態還原。
- 已封存 change：`2026-12-11-task-list`（D8、D14）、`2026-12-04-user-management`。
- 待決問題：system-analysis 待決 1–7；ui-design 新增待決 8（原型夾到最後一頁與規格 S20 不同）、9（不認得參數是否保留）、10（ui-design 規則要求收成單行與本次完整寫出的取捨）。全部待 clarification 定案。

## 待回修的上游不一致（P-defect，由原撰寫角色回修，不問維護者）

1. **sd：共用 hook 檔名與命名**。`system-design.md` 寫 `use-page-url-params.ts`、類別 `PageUrlParams`，ui-ux 與 `frontend-routes.mdx` 寫 `use-page-params.ts`、`usePageParams`。回修：sd 改為 `frontend/src/lib/use-page-params.ts`，並對齊 ui-design 的匯出簽章。
2. **sa 與 sd 對使用者管理「現況超出頁次」描述相反**。system-analysis 對照表寫「停在原網址、表格空白、分頁列顯示最後一頁」；system-design 待決 2 寫「`use-user-list.ts` 把超出頁次移到最後一頁」。ui-design 與原型（`user-management.html:1023`–`:1024`）又說夾到最後一頁。回修：sa／sd 讀程式後統一寫出現況（含 `use-user-list.ts` 實際行為），再談是否改。
3. **ui-design 與 system-design 對「不認得的參數」不一致**。system-design 寫共用處理點不改動不認識的參數、使用者管理 hook 另行移除 `offset`；ui-design 說使用者管理現況重組整條 query，「是否保留」列新待決 9。回修：兩份對齊同一份描述，結論留待決 9。
4. **sa 的待決編號只到 7，sd 的待決表也只列 1–7，ui-design 另有 8–10**。回修：sa 補入 8–10（或在 sd 註明引用 ui-design 的 8–10），讓 clarification 只看一份清單。
5. **Issue #1090 的例子與 sa／sd 建議不同**：issue 以「換算後改寫成 `page`」為例，sa／sd 建議「忽略 `offset`」。非缺陷，屬待決 1，clarification 一併問。
