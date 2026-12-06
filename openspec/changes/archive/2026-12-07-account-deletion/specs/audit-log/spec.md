# Spec Delta

## ADDED Requirements

### Requirement: 帳號刪除時當下清除這個帳號的個資

帳號被刪除時，稽核紀錄裡以這個帳號為對象、還留著個資的每一筆 SHALL 在同一筆交易被清除個資，不論寫下多久、不論是哪一個模組登錄的動作；清除方式與保留期滿的清除相同，讀回時每一格標為已清除、不透露原因。紀錄本身與個資以外的內容 MUST 一字不變；其他對象的紀錄 MUST NOT 被改動。

來源：規格 06-02 §稽核事件與保存期限 第 4 條、§卡控機制、Q14；Scenario 06-02-S73；規格 06-01 §刪除帳號 條下註、§卡控機制「帳號異動的異動紀錄沒有留下」；ADR-008 D7；security-agent-rules S9。

#### Scenario: 帳號刪除時一併清除個資

- **WHEN** 帳號 B 在 13 個月內留有兩筆以 B 為對象的紀錄（一筆 `user.created` 含姓名 `Ann Lin` 與 Email `ann@example.com`、一筆 `user.updated` 把姓名由 `Ann Lin` 改為 `Ann L.`），帳號 C 留有一筆含姓名與 Email 的 `user.created`，B 已停用，系統管理員刪除 B
- **THEN** 讀回 B 的兩筆紀錄，姓名與 Email 的每一個前後值都為空且標為已清除，`pii_values` 為 SQL `NULL`；`Ann Lin`、`Ann L.`、`ann@example.com` 不存在於這兩列的任何欄位
- **AND** 這兩列的 `occurred_at`、`action`、`actor_user_id`、`actor_role`、`target_type`、`target_id`、`payload_summary` 都與刪除前相同
- **AND** C 的那一筆所有欄位都與刪除前相同；`audit_events` 的列數比刪除前多 1（刪除本身那一筆）
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 個資已被每日清除過的紀錄不受影響

- **WHEN** 帳號 B 有一筆寫下已滿 13 個月、個資已被每日清除的 `user.created`，B 已停用，系統管理員刪除 B
- **THEN** 刪除成功；那一筆所有欄位都與刪除前相同，讀回時姓名與 Email 仍標為已清除

#### Scenario: 個資清除失敗時刪除一併失敗

- **WHEN** 資料庫拒絕清除帳號 B 某一筆稽核紀錄的個資，B 已停用，系統管理員刪除 B
- **THEN** 回覆 `500 INTERNAL_ERROR`；B 維持停用、姓名與 Email 不變，B 的每一筆稽核紀錄都與刪除前相同，沒有 `user.deleted` 紀錄

### Requirement: 帳號刪除留下一筆不含個資的紀錄

每一次生效的帳號刪除 SHALL 與刪除在同一筆交易寫下恰好一筆 `user.deleted` 紀錄：對象是被刪除的帳號、操作者是執行刪除的系統管理員；這筆紀錄的摘要 MUST 沒有任何欄位、MUST NOT 帶個資。視為已完成的重複刪除與被擋下的刪除 MUST NOT 寫紀錄。

來源：規格 06-01 §異動紀錄 條下註（七種操作類型、「刪除」只有時間、操作類型與操作者）、Q20；規格 06-02 §稽核事件與保存期限；ADR-008 D6；Hard Rule 6。

#### Scenario: 刪除寫下一筆沒有摘要欄位的紀錄

- **WHEN** 系統管理員 A 刪除已停用的帳號 B
- **THEN** `audit_events` 多恰好一列，`action` 為 `user.deleted`、`target_type` 為 `user`、`target_id` 為 B 的 id、`actor_user_id` 為 A 的 id；摘要沒有任何欄位，`pii_values` 為 SQL `NULL`

#### Scenario: 重複與被擋下的刪除不寫紀錄

- **WHEN** 帳號 B 已刪除、帳號 C 啟用中，系統管理員再刪除 B 一次，並嘗試刪除 C
- **THEN** 兩個請求分別回覆 `204` 與 `409 ACCOUNT_USER_NOT_DEACTIVATED`；`audit_events` 的列數不變，B 仍只有一筆 `user.deleted`，C 沒有 `user.deleted`

## MODIFIED Requirements

### Requirement: 個資自寫下起保留 13 個月

一筆紀錄的個資 SHALL 從紀錄寫下的時刻起保留 13 個日曆月：寫入時刻不晚於清除執行當下往前推 13 個日曆月的那一刻（回推時該月沒有同一天就取該月最後一天）即為到期。到期的個資 SHALL 被清除；未到期的 MUST NOT 被每日清除改動。唯一的例外是帳號刪除：被刪除的帳號在稽核紀錄裡的個資 SHALL 在刪除當下清除，不等 13 個月（見「帳號刪除時當下清除這個帳號的個資」）。13 個月的算法 MUST 與登入狀態紀錄的 13 個月相同。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 1 子項、§邊界情況「個資還沒滿 13 個月」、Q14；規格 01-05 Q17；既有 capability `account-retention`；Scenario 06-02-S69、06-02-S70；帳號刪除的例外見規格 06-02 §稽核事件與保存期限 第 4 條、Scenario 06-02-S73。

#### Scenario: 未滿 13 個月保留個資

- **WHEN** 清除執行當下為 `2027-03-31T10:00:00Z`，一筆含姓名與 Email 的 `user.updated` 紀錄寫於 `2026-02-28T10:00:01Z`，每天的清除跑完
- **THEN** 讀回該紀錄，姓名與 Email 的前後值都與寫入時相同，沒有任何一格是已清除
- **AND** 在兩種資料庫上結果相同

#### Scenario: 滿 13 個月清除個資

- **WHEN** 清除執行當下為 `2027-03-31T10:00:00Z`，一筆含姓名與 Email 的 `user.updated` 紀錄寫於 `2026-02-28T10:00:00Z`，每天的清除跑完
- **THEN** 讀回該紀錄，姓名與 Email 的每一個前後值都為空且標為已清除，`pii_values` 為 SQL `NULL`
- **AND** `occurred_at`、`action`、`actor_user_id` 與 `payload_summary` 都與清除前相同
- **AND** 在兩種資料庫上結果相同

#### Scenario: 沒有個資的紀錄不受清除影響

- **WHEN** 一筆 `user.deactivated` 紀錄寫下已超過 13 個月，每天的清除跑完
- **THEN** 該列所有欄位都與執行前相同，讀回時沒有任何一格是已清除

### Requirement: 清除登記為每日工作且不經 API

保留期滿的個資清除 SHALL 登記為每日工作，由每日觸發或部署者的立即觸發指令執行；任何角色 MUST NOT 經由 API 觸發、延後、撤銷或查詢這項每日清除。帳號刪除時當下清除那個帳號的個資，是刪除帳號這項業務異動的一部分，隨刪除的請求在同一筆交易完成，不是這項每日清除，也不能單獨觸發。它的執行結果紀錄 SHALL 只含固定的類別標示 `auditRetention=personal_data`、清除筆數、批次數與是否做完，MUST NOT 含任何紀錄識別碼、帳號識別碼、姓名或 Email。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 1 子項；PRD §權限矩陣「06 使用者管理」「06 角色設定」；ADR-008 D11；backend-agent-rules B9；既有 capability `daily-scheduler`「功能登記每日工作不必改排程核心」「以指令立即觸發每日工作」；規格 06-02 §稽核事件與保存期限 第 4 條（帳號刪除時當下清除）。

#### Scenario: 清除登記為每日工作

- **WHEN** 列出已登記的每日工作
- **THEN** 清單包含 `purge_audit_personal_data`

#### Scenario: 沒有觸發或查看清除的端點

- **WHEN** 讀取匯出的 OpenAPI 文件
- **THEN** 沒有任何操作的路徑、參數或回應欄位能觸發、延後、撤銷或回報稽核個資的清除

#### Scenario: 清除的執行紀錄不含個資

- **WHEN** 有 2 筆到期、Email 為 `amy@example.com` 的紀錄，以每日工作執行清除並正常跑完
- **THEN** 這支清除寫出一行結果紀錄，恰為 `auditRetention=personal_data cleared=2 batches=1 complete=true`
- **AND** 紀錄不含 `amy@example.com`、任何紀錄的 `id` 或帳號識別碼
