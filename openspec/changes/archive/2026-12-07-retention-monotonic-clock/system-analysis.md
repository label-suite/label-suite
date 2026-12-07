# System Analysis

## 需求依據

| 來源                                             | 章節／編號                                                                       | 摘要（一句）                                                                                                                                      |
| :----------------------------------------------- | :------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| issue #944                                       | 問題描述、預期結果                                                               | 帳號保留期清除的 240 秒時間預算改用可注入的單調時鐘量經過秒數，截止日期照舊用牆上時間；測試以假的單調時鐘驗證預算用完不再開新批次                 |
| `openspec/specs/account-retention/spec.md`       | Requirement「清除可重跑且分批進行」及其 Scenario「一次沒做完時已確認的批次保留」 | 單次執行在時間上限內沒做完時，已確認的批次保留、其餘由下一次執行接著做（來源：規格 01-05 §登入狀態紀錄的保留與到期清理 第 6 條、§已確認決議 Q22） |
| `openspec/specs/audit-log/spec.md`               | Requirement「每天清除一次，最多晚一天」（規格 06-02 Scenario 06-02-S71）         | 稽核個資清除已於 #934 改用單調計時量預算，是本次要對齊的先例                                                                                      |
| `openspec/specs/backend-code-boundaries/spec.md` | 「現在的 UTC 時間」的唯一入口 Requirement（對應 backend-agent-rules B13）        | 單調計時（`time.monotonic`、`time.perf_counter`）量經過時間，不受牆上時間限制；需要控制時間的類別以建構時傳入的時鐘取得時間                       |
| `docs/diagrams/architecture/backend-modules.mdx` | §後端基礎建設 `clock.py`、`audit_retention.py` 列；決策紀錄 2026-12-05           | 已寫明「以經過時間算預算的類別另接 `MonotonicClock`，預設 `time.monotonic`」                                                                      |
| `docs/specs/`                                    | 01-05 登入狀態與到期清理規格（以 account-retention 的來源註記為準）              | 業務規則只要求「單次執行有時間上限、沒做完下次接著做」，沒有規定用哪種時鐘量；本次不改任何業務需求                                                |

PRD（`docs/specs/00-prd.mdx`）的角色、權限與範圍不受影響：清除工作由每日排程自動執行，不經使用者操作。

## 範圍

- 這次包含：
  - 帳號保留期清除（登入狀態、延續憑證、註冊申請、重設密碼申請、待驗證 Email 變更五支每日清除）的時間預算，改以注入的單調時鐘量經過秒數。
  - 截止日期（13 個曆月、一天寬限、一小時視窗、過期時刻等）仍以注入的牆上時鐘為「現在」，行為不變。
  - 測試以假的單調時鐘驗證「預算用完就不再開新批次」，並驗證牆上時間跳動不影響預算（對照稽核個資清除既有的同類測試）。
  - 若實作使 `docs/diagrams/architecture/backend-modules.mdx` 的帳號清除描述與現況不符，同步該常駐文件（由 sd 判斷）。
- 這次不包含：
  - 任何 `docs/specs/` 需求、PRD、`design/prototype/` 的改動。
  - 稽核個資清除（#934 已完成）。
  - 頭像回收與孤兒掃描的時間預算（見待決問題 1）。
  - 清除的批次大小、240 秒預算長度、排程時間與 soft／hard limit。
  - 畫面、API、資料表與資料遷移（無 UI 變更，無資料模型異動）。

## 業務流程

規格書沒有專屬於「時間預算量測方式」的流程；本次不改業務流程，只改量測預算的時鐘來源。

| 規格       | 業務流程                                                                                                                   | 本次涉及                     |
| :--------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------- |
| 規格 01-05 | 不適用：依規格 01-05 §業務流程（登入狀態紀錄的保留與到期清理；本次不改流程，預算耗盡後保留已確認批次、下次接續的行為不變） | 僅「時間上限」判斷的量測方式 |
| 規格 06-02 | 不適用：依規格 06-02 §業務流程（稽核個資清除，#934 已完成，作為對照）                                                      | 不涉及                       |

不跨規格串接，不另畫串接圖。

## 跨模組依賴

- 先存在的功能：`app/core/clock.py` 的 `MonotonicClock` 型別（#934 已加入，預設 `time.monotonic`）；`app/core/audit_retention.py` 的 `AuditPersonalDataPurge`（注入 `clock` 管截止日期、`timer` 管預算）是可對照的既有寫法。
- 被依賴的部分：account 模組的每日清除工作（`account/tasks.py` 以預設建構子建立服務），預設行為改為單調計時，呼叫端不需改。既有 capability `daily-scheduler` 的「每日工作的執行界線」（soft／hard limit）不變。
- 共用資料：無資料表變動；`RetentionPolicy.time_budget` 與 `RetentionOutcome.complete` 的語意不變。
- 既有測試：account 清除的整合測試目前以牆上時鐘的步進假時鐘讓預算用完，需改用假的單調時鐘（由 planner／實作階段處理）。
- 進行中的其他 change：`openspec/changes/` 只有 `pytest-xdist`，未見與本次重疊。

## 需求矛盾

無。account-retention 與 audit-log 兩份 capability 都只要求「時間上限內沒做完就保留已確認批次、下次接續」，沒有指定時鐘；`backend-code-boundaries` 明文放行單調計時。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 影響                                                                                                                                                                                                                                | 狀態 |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 同模組的頭像回收與孤兒掃描（`AvatarReclaimService`、`AvatarOrphanSweepService`、`reclaim_avatar_objects`）也用牆上時鐘量 240 秒預算與共用截止時間，有同樣缺陷；本次是否納入？（來源：`backend/app/modules/account/service/avatar_reclaim.py`、`backend/app/modules/account/tasks.py`；`openspec/specs/account-retention/spec.md` Requirement「頭像實體檔只由每日維護工作回收」與「每日頭像工作以剩餘預算續跑…」；issue #944 範圍只寫 `AccountRetentionService`） | 納入會牽動 `account-retention` 兩條頭像 Requirement 的 Scenario 文字（「注入的時鐘超過時間預算」）、頭像測試與 tasks.md 範圍；不納入則維持現狀並另開 issue（AGENTS.md「不另開新 issue」偏好是先折進既有 issue，但範圍屬維護者決定） | 待決 |
| 2   | `account-retention` 的 Scenario「一次沒做完時已確認的批次保留」寫「時間上限在處理完第 2 批之後用完」，未指明是哪種時鐘；是否要在 spec delta 中把預算改為「以單調計時量經過時間」寫成可測契約，還是只改實作與測試、不動 spec？（來源：`openspec/specs/account-retention/spec.md`；對照 `openspec/specs/audit-log/spec.md` 同名情境也未提時鐘種類）                                                                                                                | 決定本 change 是否有 spec delta，牽動 specs、tasks 與驗收的追溯；若要寫，需同時決定是否補 audit-log 的對稱敘述                                                                                                                      | 待決 |
| 3   | 預算計時起點：現行 `purge_*` 以 `started = clock()` 同時當截止日期的「現在」與預算起點。改版後是否維持「一次讀牆上時間決定截止日期、另讀一次單調時鐘作預算起點」（與 `AuditPersonalDataPurge` 一致）？建構子參數命名是否沿用稽核清除的 `timer`？（來源：`backend/app/core/audit_retention.py`；`backend/app/modules/account/service/retention.py`）                                                                                                              | 影響 `AccountRetentionService` 的建構子簽章與 system-design 的 Class Diagram；屬技術設計，由 sd 提案，clarification 確認                                                                                                            | 待決 |
| 4   | 預設行為改變是否需要對維運者說明？現行預設在牆上時間往回跳時會超時續跑，改版後不會；`app/core` 沒有新增共用元件，故預期不需新增「給使用者的介面說明」。（來源：`openspec/config.yaml` rules.system-design）                                                                                                                                                                                                                                                      | 若需要，system-design 要補「給使用者的介面說明」；預期為「本次無共用元件異動」                                                                                                                                                      | 待決 |

## 參考檔案

- `/Users/mandy610425/project/label-suite-oss/backend/app/modules/account/service/retention.py`
- `/Users/mandy610425/project/label-suite-oss/backend/app/core/audit_retention.py`
- `/Users/mandy610425/project/label-suite-oss/backend/app/core/clock.py`
- `/Users/mandy610425/project/label-suite-oss/backend/app/modules/account/tasks.py`
- `/Users/mandy610425/project/label-suite-oss/backend/app/modules/account/service/avatar_reclaim.py`
- `/Users/mandy610425/project/label-suite-oss/backend/tests/integration/account/test_account_retention.py`
- `/Users/mandy610425/project/label-suite-oss/backend/tests/integration/test_audit_retention.py`
- `/Users/mandy610425/project/label-suite-oss/openspec/specs/account-retention/spec.md`
- `/Users/mandy610425/project/label-suite-oss/openspec/specs/audit-log/spec.md`
- `/Users/mandy610425/project/label-suite-oss/openspec/specs/backend-code-boundaries/spec.md`
- `/Users/mandy610425/project/label-suite-oss/docs/diagrams/architecture/backend-modules.mdx`
- `/Users/mandy610425/project/label-suite-oss/docs/development/rules/backend-agent-rules.mdx`（B13）
