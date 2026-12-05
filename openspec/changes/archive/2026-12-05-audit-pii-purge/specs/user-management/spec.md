# Spec Delta

## MODIFIED Requirements

### Requirement: 異動紀錄不含敏感內容

`GET /api/v1/users/{userId}/account-changes` 的每一筆 MUST 恰好有 `id`、`occurredAt`、`action`、`actor`、`changes` 五個鍵，`changes[]` 的每一項 MUST 恰好有 `field`、`before`、`after`、`beforeRemoved`、`afterRemoved` 五個鍵，`changes[].field` 只會是 `name`、`email`、`role`、`status`；回應與畫面 MUST NOT 含密碼、設定密碼連結、權杖、請求識別碼、操作者當時的角色、寄信結果、清除原因或原始請求內容。

來源：06-01 §異動紀錄 條下註、§卡控機制 第 11 條、Q13；Scenario 06-01-S54；`api-contract.md` §listAccountChanges。

#### Scenario: 修改 Email 的紀錄

- **WHEN** 系統管理員把帳號 B 的 Email 由 `b@example.com` 改為 `b2@example.com`，檢視該筆紀錄的差異
- **THEN** 該筆 `action` 為 `updated`，`changes` 恰為 `[{"field": "email", "before": "b@example.com", "after": "b2@example.com", "beforeRemoved": false, "afterRemoved": false}]`；畫面顯示「電子郵件：b@example.com → b2@example.com」（AL-10、AL-13），沒有密碼、連結或其他登入用的資料

## ADDED Requirements

### Requirement: 被清除的值顯示已清除

異動紀錄裡已被清除的姓名或 Email，API SHALL 在對應的 `before` 或 `after` 回 `null`，並把同一項的 `beforeRemoved` 或 `afterRemoved` 設為 `true`；其他情況這兩個旗標 MUST 為 `false`，`null` 仍表示本來沒有值。面板 SHALL 依旗標在每一個被清除的值的位置顯示「已清除」（英文介面 `Removed`），用次要文字色，MUST NOT 依 `null` 判斷；時間、操作類型與操作者照舊。清除原因 MUST NOT 出現在回應與畫面。

來源：規格 06-01 §異動紀錄、§邊界情況「新增或編輯紀錄裡的姓名與 Email 已被清除」、Q13；Scenario 06-01-S62；規格 06-02 §稽核事件與保存期限 第 4 條、Q14；`api-contract.md` §listAccountChanges、§欄位遮蔽；`ui-design.md` §渲染規則。

#### Scenario: 被清除的值顯示已清除

- **WHEN** 帳號 B 的「編輯」紀錄寫下已滿 13 個月，紀錄裡姓名由 `Amy` 改為 `Amy Chen`、Email 由 `amy@example.com` 改為 `amy.chen@example.com`，兩者都已被清除，系統管理員開啟 B 的異動紀錄
- **THEN** API 回 `200`，該筆 `action` 為 `updated`，`changes` 恰為 `[{"field": "name", "before": null, "after": null, "beforeRemoved": true, "afterRemoved": true}, {"field": "email", "before": null, "after": null, "beforeRemoved": true, "afterRemoved": true}]`，`occurredAt`、`action`、`actor` 與清除前相同
- **AND** 面板那一筆顯示「姓名：已清除 → 已清除」「電子郵件：已清除 → 已清除」，「已清除」為次要文字色，時間、操作類型徽章「編輯」與「操作者：{名稱}」照舊顯示
- **AND** 回應與畫面都不含 `Amy`、`Amy Chen`、`amy@example.com`、`amy.chen@example.com` 與任何清除原因

#### Scenario: 新增紀錄被清除的值與本來沒有的值分開顯示

- **WHEN** 帳號 B 的「新增」紀錄寫下已滿 13 個月，姓名與 Email 已被清除，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 中 `name` 與 `email` 兩項的 `before` 為 `null`、`beforeRemoved` 為 `false`，`after` 為 `null`、`afterRemoved` 為 `true`；`role` 與 `status` 兩項的兩個旗標都是 `false`、`after` 為原值
- **AND** 面板顯示「姓名：已清除」「電子郵件：已清除」，沒有箭頭，不顯示成空白、「無」或「—」

#### Scenario: 英文介面顯示 Removed

- **WHEN** 介面語言為英文，系統管理員開啟一筆姓名改前改後都被清除的「編輯」紀錄
- **THEN** 那一行以英文模板顯示，兩個值的位置都是 `Removed`

#### Scenario: 保留期內的值照原值顯示

- **WHEN** 帳號 B 的「編輯」紀錄寫下未滿 13 個月，Email 由 `b@example.com` 改為 `b2@example.com`，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 為 `[{"field": "email", "before": "b@example.com", "after": "b2@example.com", "beforeRemoved": false, "afterRemoved": false}]`，畫面沒有任何「已清除」

#### Scenario: 平台成員與未登入者讀不到任何紀錄

- **WHEN** 帳號 B 有已被清除與未被清除的紀錄，平台成員與未登入的訪客分別讀取 `GET /api/v1/users/{B}/account-changes`
- **THEN** 平台成員得到 `403 PERMISSION_DENIED`、`data` 為 `null`；未登入的訪客得到 `401 AUTH_REQUIRED`；兩個回應都不含 `changes`、`beforeRemoved` 或 `afterRemoved`

#### Scenario: 帳號不存在或參數不合時錯誤碼不變

- **WHEN** 系統管理員以不存在的 `userId`、不是 UUID 的 `userId`、`limit=101` 分別讀取異動紀錄
- **THEN** 依序得到 `404 NOT_FOUND`、`422 VALIDATION_FAILED`、`422 VALIDATION_FAILED`，回應都不含 `changes`

### Requirement: 其他異動不受清除影響

「停用」「啟用」「角色變更」「重發設定密碼信」四種紀錄與操作者名稱 MUST NOT 因個資清除而改變；`role`、`status` 兩個欄位的 `beforeRemoved`、`afterRemoved` MUST 永遠是 `false`。

來源：規格 06-01 §異動紀錄、§邊界情況「停用、啟用、角色變更、重發設定密碼信的紀錄寫下已超過 13 個月」、Q13；Scenario 06-01-S63；規格 06-02 §稽核事件與保存期限 第 4 條。

#### Scenario: 其他異動不受清除影響

- **WHEN** 帳號 B 的「停用」紀錄寫下已超過 13 個月，每天的清除跑完後，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 恰為 `[{"field": "status", "before": "active", "after": "inactive", "beforeRemoved": false, "afterRemoved": false}]`
- **AND** 面板那一筆照舊顯示「停用」與狀態的前後值，沒有任何「已清除」

#### Scenario: 操作者名稱不受清除影響

- **WHEN** 系統管理員 A（目前姓名 `Ben Chen`）寫下的「編輯」紀錄已被清除姓名與 Email，系統管理員開啟該帳號的異動紀錄
- **THEN** 該筆 `actor.name` 為 `Ben Chen`，面板顯示「操作者：Ben Chen」
