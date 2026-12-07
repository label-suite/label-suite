# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

`sa` 留下 4 條待決問題，全是技術層面（時鐘範圍、要不要 spec delta、建構式形狀、要不要介面說明），沒有業務需求題；主 session 依維護者的常設授權（2026-11-25 起技術建議直接採用並留痕）定為 T1–T4，記在 system-design.md 開頭的「決定的輸入」表，這裡不另立 Q。

## 檢查結論

| 面向             | 結論                                                                                                                          | 問題數 |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過：規格 01-05 §登入狀態紀錄的保留與到期清理 只要求「時間用完就停、已提交批次保留、下次接續」，沒有指定時鐘；本次不改需求   | 0      |
| API Contract     | 通過：每日排程工作，不經 API，api-contract 寫明無變更                                                                         | 0      |
| 邏輯一致性       | 通過：五份上游產物的範圍（五支帳號清除＋頭像回收＋孤兒掃描）一致；截止日期用 `clock`、預算用 `timer` 的分工前後一致           | 0      |
| 可行性           | 通過：`MonotonicClock` 已在 `backend/app/core/clock.py`，`AuditPersonalDataPurge`（#934）已是同一寫法                         | 0      |
| 邊界情況         | 通過：牆上時間往回跳、往前跳都由 T2 新增的 Scenario 覆蓋；預算邊界沿用既有 Scenario                                           | 0      |
| 跨功能影響       | 通過：`reclaim`／`sweep` 的 `deadline` 型別改為 `float`，呼叫者只有 `account/tasks.py` 與測試；無資料表、無 migration         | 0      |
| 可測試性         | 通過：整合測試改注入假的單調時鐘，雙資料庫各跑一次；後續產物需逐條對應                                                        | 0      |
| 規格範圍         | 通過：T1 把頭像回收與孤兒掃描納入，因為它們是同一個錯誤、同一份主規格 `account-retention`；不碰 PRD、prototype、`docs/specs/` | 0      |
| 任務設定驅動     | 通過：不涉任務類型                                                                                                            | 0      |
| 測試集答案不外露 | 通過：不涉標記資料與答案                                                                                                      | 0      |

## 決議（Q）

無。

技術決定（主 session，依常設授權，2026-12-07）：

- **T1** 範圍包含頭像回收（`avatar_reclaim.py`）與孤兒掃描（`account/tasks.py` 的 `reclaim_avatar_objects` 算的共享 deadline），與五支帳號清除一起改。
- **T2** 在 `account-retention` 加一條 Scenario：執行期間牆上時間往回或往前跳，時間預算的長度不變；截止日期仍以牆上時間判斷。
- **T3** 三個 service 建構式新增 `timer: MonotonicClock = time.monotonic`，仿 `AuditPersonalDataPurge`；`deadline` 改為 `timer` 讀數（`float`）。
- **T4** 不需要「給使用者的介面說明」；`app/core` 沒有新增共用元件。

## 已修正（P）

無。

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：`account-retention` 的 MODIFIED delta 必須逐字對照 `openspec/specs/account-retention/spec.md` 現有的 Requirement 標題（例如「清除可重跑且分批進行」「頭像實體檔只由每日維護工作回收」「每日頭像工作以剩餘預算續跑本人頭像孤兒掃描」），不能沿用 system-analysis 的轉述。
- specs：凡 Scenario 寫「注入的時鐘超過時間預算」「注入的時鐘讓…預算已用完」的，改成以注入的單調計時量預算；只用來判斷 24 小時、截止日期的「注入的時鐘」維持不變。
- specs：T2 的新 Scenario 掛在「清除可重跑且分批進行」之下，WHEN 寫明 SQLite 與 PostgreSQL 各跑一次。
- tasks：列出 `tasks.py` 呼叫端、三個 service 與既有整合測試的假時鐘改寫；`backend-modules.mdx` 已在設計階段改好，tasks 只需核對。
- tasks：不得列本機 `notecraftapp build`，文件以 CI `docs-site` 為準。
