# Proposal

## Why

試標回合結束後要算 IAA（評分者間一致性），算完是離開「等待 IAA 確認」的前提（PRD §共用狀態機）；但平台還沒有任何計算的介面、狀態推進與失敗重試，#1146、#1147（03-03（四之一）、（四之二），2026-12-22 由 #768 拆出）、#782（05-02）與 #784（真正的算法）都沒有東西可接。本單依 `AGENTS.md` Size gate 的 _Shared infrastructure first_ 先把共用基礎建設落地：只定介面與替身，真正的算法留給 #784（維護者 2026-11-27 裁定 D2）；IAA 在試標完成時排進背景計算（裁定 D3）。

**用詞澄清**：issue 標題的「重新計算」在本單指**計算失敗後的重試**（規格 03-03 §IAA 還在算或算失敗時 第 8、9 條的「重試計算」），不是對已算完的回合重算（算完的回合不提供重算，clarification 待決 7 的結論）。

**替身與狀態轉換的關係**：issue 本文說替身讓「試標中 → 等待 IAA 確認」的自動轉換跑得完；規格 03-03 §試標完成條件 第 11 條與 PRD §共用狀態機說這個轉換與 IAA 算完與否無關。以規格為準（system-analysis 需求矛盾 1）：替身**不驅動**進入「等待 IAA 確認」的轉換，它讓回合能算完，使**離開**「等待 IAA 確認」的兩個轉換與結案條件能走下去。

## What Changes

- **計算介面**：給一個試標回合與一種輸出類型，得到確定結果（一個數值，或「無法計算」加原因）或丟出暫時性、永久性失敗；介面不帶指標名稱、門檻，不讀標準答案，程式裡不寫死任何輸出類型（Hard Rule 5）。
- **替身**：依同一介面對每種輸出類型回傳「無法計算」、原因 `stand_in`、不產生數值，算法識別 `stand-in/1`（Q2）；預設關閉，以新設定 `IAA_STAND_IN_ENABLED` 明確開啟，本機開發、E2E 與 Lite 層的編排檔都能開，正式層（有設 `DATABASE_URL`）開啟即拒絕啟動；沒開替身又沒有算法時回合落在算失敗 `calculator_unavailable`，不自動重試（Q1）。
- **排入、重試、派送**：給 #1147 呼叫的三個 service 方法。排入與回合狀態在呼叫端的交易內寫入，提交後才送進佇列；同一回合重複觸發只有一份；算失敗後可重新排入，不改任務狀態、不建新回合，同時重試只排入一次（clarification 待決 3、4、9 的結論）。
- **背景計算與狀態推進**：回合計算狀態「待算、算完、算失敗」；暫時性失敗自動重試（60／180／540 秒、最多三次），永久性失敗與用盡才算失敗；結果與「算完」同一交易生效；過期的嘗試不覆蓋新的；失敗必須落地。
- **計算結果落地**：新增資料表 `task_trial_iaa_result`（一回合一列，只存逐輸出類型的確定結果、原因與算法識別；clarification 待決 5 的結論）。這是**新資料表與一個 Alembic migration**，downgrade 只 DROP TABLE，結果內容不還原；沒有既有表欄位異動。
- **送不進佇列與遺失**：送不進佇列（含自動重試的訊息）立即記為算失敗；新增每日工作 `fail_overdue_iaa_jobs`，把建立滿一小時仍未結束的計算記為算失敗（Q3）。
- **共用層異動**（`backend/app/core/`，並行派工時要知道）：`WorkerSettings` 加 `iaa_stand_in_enabled`；`celery_app` 公開 `QUEUE_ERRORS`（由寄信模組私有常數移來）；`db` 公開 `dialect_insert`（由 `account` 模組移來，兩個既有呼叫點只改 import 路徑，行為不變）。
- **沒有 API 變更**：本 change 不新增或修改任何端點，`openapi.json` 與前端產生的 client 不變（`api-contract.md` 為「本次無 API 變更」）；沒有 UI 變更（`ui-design.md` 為「本次無 UI 變更」），標記員可到達的內容沒有增加。
- **沒有 BREAKING 變更**：不改既有表、端點、錯誤碼與權限；新設定預設 `false`。唯一的部署面影響：#784 完成前，正式層與沒有打開替身的 Lite 層，試標回合會落在算失敗 `calculator_unavailable`（Q1；system-design §設定）。

### 不在本單

| 項目                                                                                                                       | 由誰接手                                          |
| :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| 試標完成條件的判定、試標完成的任務狀態轉換並呼叫排入入口、「重試計算」按鈕與授權、概覽的計算中與失敗                       | #1147（03-03（四之二））                          |
| 發布試標回合、試標回合表的計算中與失敗、「推進任務生命週期」鍵的啟用（發布是第一個用到它的動作）                           | #1146（03-03（四之一））                          |
| 自動轉成「等待 IAA 確認」時發提醒                                                                                          | #740                                              |
| 讓試標完成條件成立的定稿與例外收尾動作                                                                                     | #780、#781（及 #777–#779 的標記、審核、仲裁動作） |
| 真正的算法、從標記員作答取得計算輸入、逐型 IAA 報告、IAA 狀態與就緒訊號；把替身結果重新排入（clarification 待決 7 的結論） | #784（05-02（三））                               |
| 指標名稱、預設門檻、哪些輸出類型沒有自動指標的登錄（只建一份）                                                             | #1115                                             |
| 品質監控的等待與失敗狀態、「重新計算」按鈕                                                                                 | #782（05-02）                                     |

本單的驗收只驗到呼叫排入入口之後（以測試準備的回合），完整串接列為移交 #1147 的驗收（clarification 待決 3 的結論；該文件寫的 #768 已拆成 #1146 與 #1147）。

## Capabilities

### New Capabilities

- `iaa-calculation`：試標回合的 IAA 計算介面、替身與其識別、回合計算狀態與計算工作的推進、排入與重試的冪等、自動重試與逾時、逾時未結束的每日收尾、計算結果的保存與讀取語意，以及測試集答案不外露（不讀標準答案、結果與紀錄不含作答內容）。

### Modified Capabilities

- `runtime-config`：新增 `IAA_STAND_IN_ENABLED` 的驗證（布林、預設 `false`；有設 `DATABASE_URL` 而為 `true` 時 API、worker、scheduler 與觸發指令都拒絕啟動，比照 `RESEND_API_BASE_URL`）；Lite 層編排檔把它傳進後端與 worker、預設 `false`，正式層編排檔不傳；worker 讀取設定的範圍多一項。
- `database-migration`：接在現有最新遷移（`cb38db9c3dd0`）之後新增建立 `task_trial_iaa_result` 的遷移，兩種資料庫上的欄位、約束名稱與索引相同，downgrade 可逆（結果內容不還原）。
- `container-runtime`：`.env.example` 列出 `IAA_STAND_IN_ENABLED`、值為 `false`，註解說明只在非正式層使用、怎麼打開。以範例檔複製出的 `.env` 起 Lite 層時，替身是關的。
- `e2e-testing`：e2e 自起的後端設定 `IAA_STAND_IN_ENABLED=true`；`E2E_TARGET=compose` 時不傳。
- `ci-quality-gates`：容器編排驗證比對 `IAA_STAND_IN_ENABLED` 只由 Lite 層傳給後端與 worker、預設 `false`，正式層不傳；不符時 CI 失敗。

評估後**不**列為 delta：`daily-scheduler`（它的需求明言功能加自己的每日工作只需登記，不改排程本身；新工作的行為歸 `iaa-calculation`）、`worker-database`、`mail-delivery`（`QUEUE_ERRORS` 搬到共用層只是搬移，行為不變）、`backend-code-boundaries`（沒有跨模組呼叫，不加 `ignore_imports`）。specs 階段已確認 `daily-scheduler` 沒有 Scenario 把每日工作的名稱清單寫死。

## Impact

- **後端**：`backend/app/modules/task/`（計算介面、替身、選擇器、三個 service、repository、model、`tasks.py`）、`backend/app/worker.py`、`backend/app/main.py`、`backend/app/core/config.py`、`backend/app/core/celery_app.py`、`backend/app/core/db.py`，以及 `app/mail/service.py` 與 `account` 的兩個 import 點。新增 Alembic revision 一個。
- **資料**：新表 `task_trial_iaa_result`；`docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json` 校正（含 IAA 的兩套東西一節的分界，system-analysis 需求矛盾 2、3）。
- **常駐文件**：`docs/diagrams/architecture/backend-modules.mdx`（試標 IAA 計算、設定、每日排程、已知限制、決策紀錄）、`docs/development/architecture.mdx` §非同步任務（IAA 與通用流程的差異，需求矛盾 5）；`docs/development/rules/backend-agent-rules.mdx` 的 B4、B9 補一句 IAA 的寫法（SD-1、SD-2）；`docs/development/workflow/local-development.mdx` §想走真佇列時 與 §環境變數 補上這個設定。不改 `error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`。
- **前端與契約**：無。
- **部署與設定**：新環境變數 `IAA_STAND_IN_ENABLED`（`docker-compose.yml`、`.env.example`、`e2e/playwright.config.ts`；`docker-compose.prod.yml` 不改），CI 的 `compose` job 加結構斷言；多一個每日工作；#784 完成前正式部署的試標回合落在算失敗。
- **不改**：`docs/specs/`、PRD、`design/`。

### 引用的需求來源

PRD §跨模組流程「任務從建立到匯出」交接 2、3、§共用狀態機、§權限矩陣；規格 03-03 §任務的五個狀態與轉換、§試標完成條件、§IAA 還在算或算失敗時、§結案條件；規格 05-02 §品質監控要先有試標才有東西看、§IAA 閘門的語意、§品質指標就緒訊號、§已確認決議 Q12、Q17、Q24；規格 05-01 §卡控機制「IAA 徽章」；規格 06-02 §五個已登錄、待啟用的鍵；規格 04-02 §業務流程「審核與仲裁」；維護者裁定 #753 D2、D3（2026-11-27）與 #1115 留言（2026-12-22）；`docs/development/architecture.mdx` §非同步任務；backend-agent-rules B4、B9；ADR-003 D4、D8、D10、D14；ADR-006 D1、D2、D4；ADR-007 覆蓋率。細節見 `system-analysis.md` §需求依據。

### 裁定

維護者 2026-12-22 裁定 Q1（替身可以在哪些環境開）、Q2（替身回什麼結果）、Q3（送不進佇列或排入後遺失），都採建議答案；system-analysis 的其餘待決題與 system-design 的 SD-1 至 SD-5 的結論寫在 `clarification.md` §不需維護者決定的結論。本提案已照這些結論寫，沒有剩下的待決問題。
