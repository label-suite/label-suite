# Design

## Context

動機見 proposal.md §Why。類別圖、三個關鍵情境的序列圖（含「牆上時間跳動不改變時間預算的長度」）、常駐文件異動都已寫在 system-design.md（§分層與類別、§關鍵情境、§常駐文件異動）；本次無 API（api-contract.md）、無 UI（ui-design.md）、無資料模型異動。

限制：

- `MonotonicClock` 與 `clock.py` 已由 #934 提供，`app/core/` 不動（system-design §分層與類別）
- 每日工作受 backend-agent-rules B9 界線約束（240 秒預算、270／300 秒 soft／hard limit），預算長度與批次大小不變
- clarification.md T1～T4 已定案；§交給後續產出的五條由 specs 與 tasks 遵守

## Goals / Non-Goals

**Goals:**

- 帳號保留期清除的五支、頭像回收、孤兒掃描的時間預算改以單調計時量，牆上時間跳動不提早也不延後停止
- 截止日期、24 小時判斷、確認時間、游標時間維持牆上時間，行為不變
- 寫法與 `AuditPersonalDataPurge` 一致（同名 `timer`、同預設）

**Non-Goals:**

- 修改預算長度、批次大小、排程時間、soft／hard limit、孤兒掃描的物件數與目錄項數上限
- 修改 `audit-log`、`backend-code-boundaries`，或 `docs/specs/`、PRD、`design/prototype/`
- API、資料表、migration、前端

## Decisions

### D1 每個 service 同時注入 `clock` 與 `timer`，各管一件事

照 system-design §設計要點「兩個時鐘各管一件事」與決定 T3：`clock` 只決定截止日期、候選到期判斷與確認時間，`timer: MonotonicClock = time.monotonic` 只量經過秒數。

- 替代方案：只換成單調時鐘——截止日期需要曆法時間，單調讀數沒有絕對意義，拒絕
- 替代方案：在 `core` 新建預算計時器型別——`MonotonicClock` 已足夠，多一個型別只增加概念，拒絕（system-design 已搜過 `core/clock.py`）
- spec 對應：`account-retention`「清除可重跑且分批進行」「牆上時間跳動不改變時間預算的長度」

### D2 共享 deadline 是 `timer` 的讀數（`float`），算一次

照 system-design §設計要點「共享 deadline 改成單調秒數」與決定 T1：`reclaim_avatar_objects` 以 `timer() + time_budget.total_seconds()` 算一次，同一個 `clock`、`timer` 交給回收與掃描。`reclaim(deadline: float | None)`、`sweep(deadline: float)` 的型別由 `datetime` 改 `float`。

- 替代方案：保留 `datetime` deadline 再換算——要在牆上與單調之間來回換算，換算本身受牆上跳動影響，拒絕
- 替代方案：驗證 deadline 來源——單調讀數沒有可驗證的絕對意義，型別檢查已攔下 `datetime`，不另驗證
- spec 對應：「每日頭像工作以剩餘預算續跑本人頭像孤兒掃描」

### D3 測試以假的單調時鐘驅動預算，假的牆上時鐘驅動截止日期

照 system-design §關鍵情境第三張圖與 clarification T2。單調時鐘一律重用 `backend/tests/support/retention.py` 的 `SteppingTimer`（#934），不另寫輔助。既有整合測試中以牆上時鐘的步進假時鐘讓預算用完者，改注入 `SteppingTimer`；只用來決定 24 小時、截止日期的牆上時鐘維持。新增 Scenario「牆上時間往前跳不縮短預算」「牆上時間往回跳不延長預算」「截止日期仍以牆上時鐘決定」「牆上時間跳動不改變頭像回收的預算」「牆上時間跳動不改變孤兒掃描的預算」。整合測試在 SQLite 與 PostgreSQL 各跑一次（B7）。

與 clarification T2 的差異：T2 只要求一個 Scenario 掛在「清除可重跑且分批進行」；specs 拆成三個帶具體數字的 Scenario（design-reviewer 意見），並為頭像回收與孤兒掃描各加一個同型 Scenario 掛在它們自己的 Requirement 下，因為這三處各自用 `timer`，單一 Scenario 無法證明每處都不受牆上時間影響。

## Risks / Trade-offs

- **預設行為改變**：牆上時間往回跳時不再超時續跑；這是預期的修正，由新 Scenario 覆蓋。
- **公開簽章破壞性**（`deadline` 型別）：呼叫者只有 `tasks.py` 與測試，mypy `--strict` 會攔下遺漏；無跨模組呼叫。
- **deadline 來源錯配**：傳入非 `timer` 來源的 `float` 型別檢查攔不到，屬呼叫端錯誤；唯一正式呼叫端是 `reclaim_avatar_objects`，測試覆蓋。
- **遷移與回滾**：無 migration、無資料異動；回滾即還原程式，不需資料修復。SQLite 與 PostgreSQL 沒有差異。
