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
