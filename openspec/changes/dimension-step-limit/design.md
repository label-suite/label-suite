# Design

## Context

設定檢查已經是一條共用路徑：建立任務、儲存任務設定、啟動時檢查預設與範本，都走 `validate_output_settings` 的 `_dimension`；前端有另一份檢查器，兩端讀同一份案例清單（`backend/tests/unit/task/output_settings_cases.json`）。畫面上，設定欄位的錯誤今天只在面板最下方一行，且 `FieldProblem` 只拿到第一個問題。後端類別與流程見 [system-design.md](system-design.md)，端點與規則代碼見 [api-contract.md](api-contract.md)，畫面見 [ui-design.md](ui-design.md)。動機見 [proposal.md](proposal.md)，不在此重述。

## Goals / Non-Goals

**Goals:**

- 「間距不大於最大值減最小值」一條規則，前後端同名同序、答同一份案例清單（system-design §規則定義）。
- 設定欄位的錯誤兩處顯示，新增任務與任務詳情共用同一個面板（ui-design §欄位與訊息）。
- 小數不被浮點誤差誤判。

**Non-Goals:**

- 不改 `docs/specs/`、PRD、`design/prototype/`、`design/system/tokens/`；不遷移既有資料；不替「最大字數」「最多可選數量」新增專用句子；不替發布加重驗關卡（clarification Q5、Q9）。
- 不新增端點、欄位、錯誤碼、資料表（api-contract、system-design §資料模型異動）。

## Decisions

1. **用整數比較，不用浮點。** 依最長小數位數把三個數換成整數再比（system-design §規則定義 1、2）。替代方案：容差比較（例如差小於 1e-9）。不選，因為容差要挑一個數字，前後端各自實作時邊界容易不一致；整數比較沒有容差，答案由輸入決定。最小值與最大值的比較一起改，避免同一個維度的兩條規則用兩種算法。
2. **超過 20 位小數退回浮點，兩端一致。** 理由與界線見 system-design 規則 6；顯示的差四捨五入到 15 位有效數字（clarification Q8），案例清單放一個極長小數固定兩端答案相同。替代方案：拒絕超過 20 位的輸入。不選，因為這會新增一條規格沒有的卡控。
3. **規則掛在欄位種類 `dimension`、`dimension_list` 共用的檢查上，不看任務類型。** 符合 Hard Rule 5（system-design §分層與類別）。
4. **新代碼 `step_exceeds_range` 沒有參數，訊息由前端依自己的語系檔產生並自己算差。** 後端訊息固定英文、不帶數值（api-contract §規則代碼）。替代方案：後端回差值參數。不選，因為前端本來就持有三個數，多一個參數就多一個要保持一致的來源。
5. **前端問題清單由「第一個」改成「全部」。** `stepTwoProblems` 本來就回全部，宿主把全部傳進面板，彙總仍只取第一個（ui-design §元件樹）。每個控制項只顯示依代碼順序的第一個問題，所以同欄位多問題不會堆疊。
6. **欄位下方訊息沿用共用的 `FieldError`，不新增元件。** 加 `overflow-wrap:anywhere` 與 `min-w-0`，一次解決兩處的長名稱（ui-design §響應式與 a11y，clarification Q7：換行不截斷）。`aria-describedby` 改指欄位自己的訊息，不再指向最下方彙總（clarification Q1）。
7. **已存草稿一打開就檢查；已發布任務凍結不檢查。** 新增任務還原草稿後本來就立刻檢查，任務詳情照同一套（clarification Q4）。發布不呼叫設定檢查，本單不加（clarification Q5）。
8. **預覽滑桿的停點由前端自己算，拖曳與鍵盤共用。** 停點是最小值、每次加一個間距、最後一格是最大值（ui-design §預覽滑桿的停點）；原生滑桿的間距只會停在最小值加整數倍，到不了最大值，所以拖曳改成連續移動、放開落到最近的停點。替代方案：保留原生間距、只在數字框允許最大值。不選，因為規格 S228 要求滑桿最後一格停在最大值。
9. **端對端與元件測試分工。** 建立端點存不下間距過大的草稿，所以「已存草稿一打開就顯示」與「已發布凍結」由元件測試以替代回應證明；端對端只測編輯中改成過大再改好（clarification R1）。
10. **常駐文件不改（`frontend-routes.mdx` 除外）。** 規則代碼不是錯誤碼，`openapi.json` 與 `error-codes.mdx` 都不逐一列出規則代碼；實作後重新匯出確認無差異。`frontend-routes.mdx` 已在規劃時校正，實作後依實際再核對一次（api-contract §常駐文件異動）。

## Risks / Trade-offs

- **行為上的破壞性變更**：過去能存的間距過大設定，現在建立與儲存都回 400。已發布任務不重新檢查，所以不受影響；間距過大的草稿只會出現在開發環境（clarification Q5）。回滾：還原前後端兩份程式與案例清單即可，沒有資料遷移。
- **前後端比較不一致**：兩份實作各用 `Decimal`／`BigInt`。緩解：共用案例清單含 0.1 步進、超過 20 位與順序的案例，兩端都要過；後端與前端測試先紅後綠。
- **與 #1199、#1147 的合併衝突**：兩者改 `task_create_rules.py`、兩份 `openapi.json`、`error-codes.mdx`。本單不改這些檔，只在實作後重新匯出確認無差異，所以沒有文字衝突；唯一會同時被改的是 `frontend-routes.mdx` 的 `task-new` 一列與決策紀錄表，後合併的一張要手動解決，順序與前置檢查寫在 tasks 第 5 組（clarification R6）。
- **欄位下方訊息改變版面**：卡片會多一行高度。緩解：版面預期寫在 ui-design（桌面 1470、手機 390），以比對腳本與 E2E 量測。
- **資料遷移與 schema**：無。沒有 Alembic migration，SQLite 與 PostgreSQL 都不受影響。
