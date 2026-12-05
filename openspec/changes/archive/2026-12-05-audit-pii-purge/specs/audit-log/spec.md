# Spec Delta

## MODIFIED Requirements

### Requirement: 登錄的每個欄位標明是否為個資

動作登錄的每個欄位 SHALL 明確標明是否為個資，沒有預設值；系統 MUST 能依動作列出它的個資欄位。寫入時，標為個資且有值的每一格 SHALL 與其他內容分開保存，紀錄上標明哪幾格是個資；讀取一筆紀錄時，每一格 SHALL 回報「值」與「是否已清除」兩項，已清除的格值為空且標為已清除，本來就沒有值的格值為空且不標為已清除。

來源：規格 06-02 §稽核事件與保存期限 第 4 條、Q14；規格 06-01 §異動紀錄、Q13；ADR-008 D6、D7；backend-agent-rules B8；security-agent-rules S9。

#### Scenario: 個資欄位照原值寫入並可依動作查出

- **WHEN** 一個動作登錄 `email` 欄位並標為個資、`status` 欄位標為非個資，呼叫端交付 `email` 由 `a@example.com` 改為 `b@example.com`、`status` 由 `active` 改為 `inactive` 的變更並確認，再讀回該紀錄
- **THEN** 讀回的 `email` 改前為 `a@example.com`、改後為 `b@example.com`，兩格都不是已清除；`status` 改前為 `active`、改後為 `inactive`
- **AND** 該列 `payload_summary` 裡不含 `a@example.com` 與 `b@example.com`，兩個值只在 `pii_values` 裡；`status` 的兩個值留在 `payload_summary`
- **AND** 依這個動作查詢個資欄位時，結果恰好是 `email`

#### Scenario: 本來沒有值的那一格不標為個資

- **WHEN** 一個動作登錄 `name` 欄位並標為個資，呼叫端交付改前沒有 `name`、改後為 `Amy` 的變更並確認，再讀回該紀錄
- **THEN** 讀回的 `name` 改前為空且不是已清除，改後為 `Amy` 且不是已清除
- **AND** 該列只標明 `name` 的改後一格是個資

#### Scenario: 沒有個資值的紀錄不保存個資

- **WHEN** 呼叫端交付一筆只改非個資欄位 `status` 的變更並確認
- **THEN** 該列 `pii_values` 為空值，紀錄上沒有任何格標為個資

#### Scenario: 沒有標明是否為個資的欄位無法登錄

- **WHEN** 登錄一個欄位卻沒有標明是否為個資
- **THEN** 登錄失敗

### Requirement: 寫入後的紀錄無法修改或刪除

`audit_events` 的列寫入後 SHALL 只能讀取，唯一的例外是清除個資：把 `pii_values` 由有值改成空值（SQL `NULL`），且其他每一欄逐字不變。其他任何修改，以及任何刪除，不論經由應用程式或直接對資料庫下指令，SQLite 與 PostgreSQL MUST 都在資料庫層拒絕並讓該交易失敗；PostgreSQL 上清空整張表 MUST 也被拒絕。已清除的個資 MUST NOT 再被寫回。更正錯誤只能寫一筆新紀錄。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 3 子項、§卡控機制「清除個資時改了個資以外的內容，或刪了整筆稽核紀錄」、Q14；ADR-008 D6；security-agent-rules S9；backend-agent-rules B8。

#### Scenario: 寫入後的紀錄無法修改或刪除

- **WHEN** 寫入一列紀錄並確認後，在兩種資料庫上分別以應用程式改該列的 `action` 再確認、以直接的 `UPDATE audit_events SET action = 'x'` 與 `DELETE FROM audit_events` 指令執行
- **THEN** 每一次都被資料庫拒絕、該交易回復，重新讀回該列內容與寫入時完全相同

#### Scenario: PostgreSQL 上清空稽核表被拒絕

- **WHEN** 在 PostgreSQL 上對有資料的 `audit_events` 執行 `TRUNCATE audit_events`
- **THEN** 指令被拒絕，列數不變

#### Scenario: 清除個資時順手改其他欄被拒絕

- **WHEN** 一列 `pii_values` 有值的紀錄，在兩種資料庫上分別以一句更新同時把 `pii_values` 設為 SQL `NULL` 並改 `actor_user_id`、`occurred_at` 或 `payload_summary` 其中一欄
- **THEN** 每一次都被資料庫拒絕、該交易回復，重新讀回該列內容（含 `pii_values`）與更新前完全相同

#### Scenario: 已清除的個資不能寫回

- **WHEN** 一列 `pii_values` 已是 SQL `NULL` 的紀錄，在兩種資料庫上以直接指令把 `pii_values` 設回任一非空內容
- **THEN** 指令被資料庫拒絕，該列 `pii_values` 仍為 SQL `NULL`

#### Scenario: 個資改成 JSON null 而不是清除被拒絕

- **WHEN** 一列 `pii_values` 有值的紀錄，在兩種資料庫上以直接指令把 `pii_values` 設為 JSON 的 `null` 字面值，或改成另一份非空內容
- **THEN** 指令被資料庫拒絕，該列 `pii_values` 與更新前相同

## ADDED Requirements

### Requirement: 稽核紀錄本身一直保留

清除個資 MUST NOT 刪除任何稽核紀錄；寫下已超過 13 個月的紀錄 SHALL 仍查得到，時間、動作、操作者與個資以外的內容都與寫入時相同。

來源：規格 06-02 §稽核事件與保存期限 第 4 條、§邊界情況「紀錄寫下已超過 13 個月」、Q14；Scenario 06-02-S68。

#### Scenario: 稽核紀錄本身一直保留

- **WHEN** 一筆 `user.updated` 紀錄寫下已超過 13 個月，每天的清除跑完後查詢稽核紀錄
- **THEN** 那一筆仍查得到，`occurred_at`、`action`、`actor_user_id`、`actor_role`、`target_type`、`target_id` 都與寫入時相同
- **AND** `audit_events` 的列數與清除執行前相同
- **AND** 在兩種資料庫上結果相同

### Requirement: 個資自寫下起保留 13 個月

一筆紀錄的個資 SHALL 從紀錄寫下的時刻起保留 13 個日曆月：寫入時刻不晚於清除執行當下往前推 13 個日曆月的那一刻（回推時該月沒有同一天就取該月最後一天）即為到期。到期的個資 SHALL 被清除；未到期的 MUST NOT 被改動。13 個月的算法 MUST 與登入狀態紀錄的 13 個月相同。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 1 子項、§邊界情況「個資還沒滿 13 個月」、Q14；規格 01-05 Q17；既有 capability `account-retention`；Scenario 06-02-S69、06-02-S70。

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

### Requirement: 每天清除一次，最多晚一天

個資的清除 SHALL 每天執行一次；一筆紀錄的個資在到期之後第一次正常跑完的清除中 SHALL 被清除。清除 SHALL 由最早寫下的紀錄開始、分批確認；單次執行在時間上限內沒做完時，已確認的批次 SHALL 保留，剩下的由下一次執行最先處理。同一天重跑 SHALL 得到相同結果、不報錯。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 1 子項、§卡控機制「稽核紀錄裡的個資超過 13 個月又一天仍留著」、§邊界情況「個資剛滿 13 個月、當天的清除還沒跑」、Q14；Scenario 06-02-S71；ADR-008 D11；backend-agent-rules B9；既有 capability `daily-scheduler`。

#### Scenario: 個資最多晚一天清除

- **WHEN** 一筆含姓名與 Email 的紀錄在當天的清除跑完之後才滿 13 個月，隔天的清除跑完後讀回這筆紀錄
- **THEN** 姓名與 Email 的每一個前後值都為空且標為已清除

#### Scenario: 一次沒做完時隔天由最舊的接著清

- **WHEN** 有 5 筆到期且含個資的紀錄，寫入時刻各不相同，清除以每批 2 筆執行，時間上限在處理完第 2 批之後用完
- **THEN** 這次執行後最早寫下的 4 筆已清除、最晚寫下的 1 筆仍保留個資，執行紀錄標示沒有做完
- **AND** 下一次執行後 5 筆都已清除

#### Scenario: 重跑清除結果相同

- **WHEN** 清除執行完畢後，在同一天再執行一次
- **THEN** 第二次沒有改動任何紀錄，清除筆數為 0，執行結果為成功

#### Scenario: 某一批失敗時之前的批次保留

- **WHEN** 有 4 筆到期且含個資的紀錄，清除以每批 2 筆執行，處理第 2 批時發生資料庫錯誤
- **THEN** 第 1 批的 2 筆已清除，第 2 批的 2 筆所有欄位都與執行前相同
- **AND** 清除以同一個例外結束，例外沒有被改寫或包裝

### Requirement: 清除只換掉個資

清除 SHALL 只把紀錄的個資值移除；個資以外的內容 MUST 一字不變，稽核紀錄的筆數 MUST 不變。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 3 子項、§卡控機制「清除個資時改了個資以外的內容，或刪了整筆稽核紀錄」、Q14；Scenario 06-02-S72；ADR-008 D7。

#### Scenario: 清除只換掉個資

- **WHEN** 一筆 `user.updated` 紀錄把姓名由 `Amy` 改為 `Amy Chen`、Email 由 `amy@example.com` 改為 `amy.chen@example.com`，清除它的個資
- **THEN** 讀回時 `Amy`、`Amy Chen`、`amy@example.com`、`amy.chen@example.com` 四個值都不存在於該列任何欄位，四格都標為已清除
- **AND** 該列除 `pii_values` 以外的每一欄（含 `payload_summary` 的逐字內容）都與清除前相同
- **AND** `audit_events` 的列數與清除前相同
- **AND** 在兩種資料庫上結果相同

### Requirement: 清除登記為每日工作且不經 API

個資的清除 SHALL 登記為每日工作，由每日觸發或部署者的立即觸發指令執行；任何角色 MUST NOT 經由 API 觸發、延後、撤銷或查詢它。它的執行結果紀錄 SHALL 只含固定的類別標示 `auditRetention=personal_data`、清除筆數、批次數與是否做完，MUST NOT 含任何紀錄識別碼、帳號識別碼、姓名或 Email。

來源：規格 06-02 §稽核事件與保存期限 第 4 條第 1 子項；PRD §權限矩陣「06 使用者管理」「06 角色設定」；ADR-008 D11；backend-agent-rules B9；既有 capability `daily-scheduler`「功能登記每日工作不必改排程核心」「以指令立即觸發每日工作」。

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

### Requirement: 既有紀錄升級後同樣受保留期管理

資料庫升級到本版本時，已寫下的「新增帳號」「編輯帳號」紀錄 SHALL 改成個資與其他內容分開保存的形狀，之後與新寫入的紀錄一樣被清除；升級後再降級 SHALL 讓升級前已存在的內容還原為相同的 JSON。升級後才被清除的個資在降級後 MUST NOT 復原。

來源：規格 06-02 §稽核事件與保存期限 第 4 條、Q14；backend-agent-rules B5、B7；ADR-008 D6。

#### Scenario: 升級後既有紀錄的個資可被清除

- **WHEN** 在升級前的版本寫入一筆含姓名與 Email 的 `user.created` 與一筆 `user.updated`，資料庫升級後讀回這兩筆
- **THEN** 兩筆的姓名與 Email 前後值與升級前相同、都不是已清除，且這些值只在 `pii_values` 裡
- **AND** 兩筆寫下已滿 13 個月時，每天的清除跑完後它們的姓名與 Email 都標為已清除
- **AND** 在兩種資料庫上結果相同

#### Scenario: 升級後降級還原既有內容

- **WHEN** 在升級前的版本寫入一筆含姓名與 Email 的 `user.updated`，資料庫升級後再降級回前一版
- **THEN** 該列 `payload_summary` 與升級前的 JSON 相等，`pii_values` 欄不存在
- **AND** 降級後原本「只新增」的保護照舊拒絕任何 `UPDATE` 與 `DELETE`
