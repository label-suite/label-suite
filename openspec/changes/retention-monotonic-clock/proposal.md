# Proposal

## Why

帳號保留期清除（登入狀態、延續憑證、註冊申請、重設密碼申請、待驗證 Email 變更）與頭像回收、孤兒掃描，目前以注入的牆上時鐘量 240 秒時間預算。牆上時間可能被校時、NTP 修正或人為調整而往回或往前跳：往回跳會讓單次執行超出預算續跑，往前跳會讓預算提早用完而少做工作，兩者都偏離「單次執行有時間上限、沒做完由下一次接著做」的規則本意。

稽核個資清除已在 #934 改用單調計時量預算（`AuditPersonalDataPurge` 的 `timer`），`app/core/clock.py` 的 `MonotonicClock` 也已就位，且 `backend-code-boundaries` 明文放行單調計時量經過時間。同模組的帳號清除與頭像工作是尚未對齊的同類缺陷，現在補齊可讓兩處寫法一致。

## What Changes

- 帳號保留期清除的五支每日清除：時間預算改以注入的單調時鐘（`timer`，預設 `time.monotonic`）量經過秒數；截止日期（13 個曆月、一天寬限、一小時視窗、過期時刻）仍以注入的牆上時鐘決定，行為不變。（決定 T3）
- 頭像回收與孤兒掃描一併改（決定 T1）：每日頭像工作的共享停止點改為單調秒數，回收與掃描共用同一個 `timer`；候選是否滿 24 小時、掃描確認時間與游標時間仍取牆上時鐘。
- **BREAKING（僅限內部程式介面）**：`AvatarReclaimService.reclaim` 與 `AvatarOrphanSweepService.sweep` 的 `deadline` 型別由 `datetime` 改為 `float`（`timer` 的讀數）；三個 service 與 `reclaim_avatar_objects` 的建構子／參數新增有預設值的 `timer`。呼叫者只有 `tasks.py` 與測試，無跨模組呼叫，不影響 API 與資料。
- `account-retention` 規格新增 Scenario：執行中牆上時間往回或往前跳，都不改變時間預算的長度，截止日期仍用牆上時間（決定 T2）；既有「注入的時鐘超過時間預算」類 Scenario 文字改為以注入的單調計時表述。
- 測試改以假的單調時鐘驗證「預算用完就不再開新批次」，並驗證牆上時間跳動不影響預算（對照稽核個資清除既有的同類測試）。
- 同步 `docs/diagrams/architecture/backend-modules.mdx` 的 account 描述（規劃階段已改好，實作若與之不符再校正）。

不變：240 秒預算長度、批次大小、排程時間、`daily-scheduler` 的 soft／hard limit、`RetentionPolicy.time_budget` 與 `RetentionOutcome.complete` 的語意、孤兒掃描的物件數與目錄項數上限。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `account-retention`：Requirement「清除可重跑且分批進行」「頭像實體檔只由每日維護工作回收」「每日頭像工作以剩餘預算續跑本人頭像孤兒掃描」下，時間預算相關 Scenario 的時鐘表述改為單調計時；新增 Scenario「牆上時間往前跳不縮短預算」「牆上時間往回跳不延長預算」「截止日期仍以牆上時鐘決定」（清除可重跑且分批進行），以及「牆上時間跳動不改變頭像回收的預算」「牆上時間跳動不改變孤兒掃描的預算」。

不修改 `audit-log`（#934 已完成，行為已符合）與 `backend-code-boundaries`（已放行單調計時）。

## Impact

- 程式（皆在 `backend/`）：
  - `app/modules/account/service/retention.py`、`avatar_reclaim.py`、`avatar_orphan_sweep.py`
  - `app/modules/account/tasks.py`（`reclaim_avatar_objects`）
  - `app/core/` 不動，沿用 `clock.py` 的 `Clock`、`MonotonicClock`
- 測試：`backend/tests/integration/account/test_account_retention.py` 及頭像回收、孤兒掃描的整合測試，由牆上時鐘的步進假時鐘改為假的單調時鐘。
- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`。
- 不涉及：API 與 `openapi.json`、錯誤碼、端點授權、畫面與路由、資料表與 migration、前端、角色權限與遮蔽、測試集答案。
- 風險：預設行為由牆上時鐘改為單調計時，牆上時間往回跳時不再超時續跑；`deadline` 若傳入非 `timer` 來源的讀數屬呼叫端錯誤，型別檢查會攔下 `datetime`。

## 引用的需求來源

- issue #944（問題描述、預期結果）
- `openspec/specs/account-retention/spec.md`：Requirement「清除可重跑且分批進行」「頭像實體檔只由每日維護工作回收」「每日頭像工作以剩餘預算續跑本人頭像孤兒掃描」（來源：規格 01-05 §登入狀態紀錄的保留與到期清理 第 6 條、§已確認決議 Q22）
- `openspec/specs/audit-log/spec.md`：Requirement「每天清除一次，最多晚一天」（規格 06-02 Scenario 06-02-S71，#934 先例，僅對照）
- `openspec/specs/backend-code-boundaries/spec.md`：「現在的 UTC 時間」唯一入口 Requirement（backend-agent-rules B13）
- `docs/diagrams/architecture/backend-modules.mdx`：§後端基礎建設 `clock.py`、`audit_retention.py`；決策紀錄 2026-12-05
- 規格 01-05（以 account-retention 的來源註記為準）：業務規則只要求單次執行有時間上限、沒做完下次接續，不指定時鐘；本次不改任何 `docs/specs/` 需求、PRD 或 `design/prototype/`
- 同 change 上游：`system-analysis.md`、`system-design.md`（決定 T1–T4）、`ui-design.md`（無 UI 變更）、`api-contract.md`（無 API 變更）

## 待決問題

system-analysis 的待決問題 1（頭像工作是否納入）、2（是否有 spec delta）、3（計時起點與建構子命名）、4（是否需介面說明）已由主 session 以 T1–T4 決定，proposal 依其撰寫；無新增待決問題，交 clarification 確認。
