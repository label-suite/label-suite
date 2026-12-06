# audit-log Specification

## Purpose

平台共用的稽核紀錄：任何業務模組在真的改變業務對象時，以同一個交易留下恰好一筆只新增、不可修改的紀錄，內容只含登錄允許的欄位，不含標準答案與登入憑證。

## Requirements

### Requirement: 真的有變更時與業務異動在同一個交易寫入紀錄

呼叫端在一次業務異動中交給共用寫入方式的每一筆變更，系統 SHALL 在 `audit_events` 寫入一列，且 MUST 與業務異動在同一次確認時一起生效；呼叫端確認之前，這一列 MUST NOT 被其他連線讀到。一次交付寫入一列；同一個交易可以交付多次，各寫一列。

來源：ADR-003 D4、D13；ADR-008 D6；backend-agent-rules B4；clarification Q3；06-01-S53、06-02-S57 背後的共用規則。

#### Scenario: 真的有變更時與業務異動在同一個交易寫入恰好一筆紀錄

- **WHEN** 呼叫端在同一個交易內修改一筆業務資料，並交付一筆 `before` 為 `{"status": "draft"}`、`after` 為 `{"status": "published"}` 的已登錄變更動作，然後確認交易
- **THEN** 業務資料為新值，`audit_events` 恰好多一列，該列的 `payload_summary.changes` 為 `{"status": {"from": "draft", "to": "published"}}`
- **AND** 在兩種資料庫上結果相同

#### Scenario: 確認前其他連線讀不到紀錄

- **WHEN** 呼叫端交付一筆變更但尚未確認交易，另一個連線查詢 `audit_events`
- **THEN** 另一個連線讀不到這一列

#### Scenario: 同一個交易交付兩個動作各寫一筆

- **WHEN** 呼叫端在同一個交易內依序交付兩個不同的已登錄變更動作，各自有不同的值，然後確認交易
- **THEN** `audit_events` 恰好多兩列，各自的 `action` 為交付時的動作名

### Requirement: 紀錄寫明誰、何時、在哪一次請求做了什麼

每一列紀錄 SHALL 含操作者帳號、操作當下的系統角色、動作名、對象種類與識別、所屬任務（沒有時為空）、差異摘要、請求追蹤編號與發生時間。操作者的角色 MUST 只能是系統角色，或系統發起時的 `system`；任務角色 MUST NOT 寫進這一欄，呼叫端需要記任務內的作用角色時，放進該動作登錄過的摘要欄位。發生時間 MUST 取伺服器的 UTC 時間；請求內寫入時追蹤編號 MUST 等於該次回應的 `X-Correlation-ID`，請求外為空。

來源：ADR-008 D6；`docs/development/architecture.mdx` §稽核與可追溯；backend-agent-rules B13；clarification Q4。

#### Scenario: 請求內寫入的紀錄帶該次請求的追蹤編號

- **WHEN** 一個請求在處理中交付一筆變更並確認，回應帶 `X-Correlation-ID`
- **THEN** 該列 `request_id` 等於回應的 `X-Correlation-ID`

#### Scenario: 發生時間取伺服器時鐘的 UTC 時間

- **WHEN** 伺服器時鐘固定在 `2026-12-04T03:00:00Z` 時交付一筆變更並確認，再讀回該列
- **THEN** `occurred_at` 為帶時區的 `2026-12-04T03:00:00+00:00`，在兩種資料庫上相同

#### Scenario: 操作者角色記操作當下的系統角色

- **WHEN** 一位系統角色為 `super_admin` 的帳號操作後，呼叫端交付該帳號為操作者的變更，之後該帳號被降為 `user`
- **THEN** 已寫入那一列的 `actor_user_id` 為該帳號、`actor_role` 仍為 `super_admin`

#### Scenario: 任務內的作用角色只出現在登錄過的摘要欄位

- **WHEN** 一個動作登錄 `details` 欄位，系統角色為 `user`、在該任務擔任 `reviewer` 的帳號操作後，呼叫端以系統角色 `user` 交付變更，並在 `details` 放 `{"task_role": "reviewer"}`
- **THEN** 該列 `actor_role` 為 `user`，`reviewer` 只出現在 `payload_summary` 的 `details` 裡

### Requirement: 值沒有真的變時不寫紀錄

登錄為「變更」的動作，系統 SHALL 只把前後值不同的欄位放進差異摘要；沒有任何欄位不同時 MUST NOT 寫入任何一列，且 MUST NOT 視為錯誤，呼叫端的業務異動照常完成。

來源：Issue #757 §驗收條件；06-02-S48、S60、03-03-S196 背後的共用規則；clarification 技術預設 T5。

#### Scenario: 值沒有真的變時不寫紀錄

- **WHEN** 呼叫端交付一筆變更動作，`before` 與 `after` 都是 `{"status": "draft"}`，然後確認交易
- **THEN** `audit_events` 的列數不變，交付本身沒有錯誤

#### Scenario: 只有變了的欄位進差異摘要

- **WHEN** 呼叫端交付 `before` 為 `{"name": "A", "status": "draft"}`、`after` 為 `{"name": "A", "status": "published"}` 的變更並確認
- **THEN** 該列 `payload_summary.changes` 只有 `status` 一個鍵

### Requirement: 稽核紀錄寫不進去時業務異動一併失敗

紀錄在確認時寫不進資料庫（約束、外鍵、資料庫故障）時，系統 MUST 讓整個交易失敗：業務異動與紀錄都不留下。系統 MUST NOT 以另一個獨立交易補寫紀錄，也 MUST NOT 吞下錯誤後讓業務異動生效。

來源：ADR-008 D6；backend-agent-rules B4；06-01-S53、06-02-S57 背後的共用規則。

#### Scenario: 稽核紀錄寫不進去時業務異動一併失敗

- **WHEN** 呼叫端在同一個交易內修改一筆業務資料，並交付一筆操作者帳號不存在的變更，然後確認交易
- **THEN** 確認失敗，業務資料仍是原值，`audit_events` 列數不變
- **AND** 在兩種資料庫上結果相同

### Requirement: 未登錄的動作或摘要欄位被拒絕

系統 SHALL 只接受動作登錄裡有的動作；對象種類、任務範圍、操作者形式、「變更」或「事件」的前後值形式，以及每個摘要欄位，都 MUST 與該動作的登錄一致。不一致時交付 MUST 失敗、不寫入任何一列，呼叫端的業務異動也不成立；錯誤訊息只含原因代碼、動作名與欄位名，MUST NOT 含任何欄位值。

來源：ADR-008 D6；Hard Rule 5、6、9；03-03-S260、06-01-S52、S54 背後的共用規則。

#### Scenario: 未登錄的動作或摘要欄位被拒絕

- **WHEN** 呼叫端交付一個不在登錄的動作，或一個已登錄動作但 `after` 含登錄沒有列出的欄位 `note`
- **THEN** 交付失敗，原因代碼分別為未登錄動作與未知欄位，`audit_events` 列數不變
- **AND** 在 API 請求內發生時，回應為 `500` 與通用的 `INTERNAL_ERROR`，回應與錯誤訊息都不含交付的值

#### Scenario: 任務範圍或操作者形式不符被拒絕

- **WHEN** 呼叫端對登錄為必須屬於任務的動作交付沒有任務的變更，或以任務角色 `annotator` 作為操作者的角色交付
- **THEN** 交付失敗，原因代碼分別為任務範圍與操作者不符，`audit_events` 列數不變

#### Scenario: 事件動作帶前後值被拒絕

- **WHEN** 呼叫端對登錄為「事件」的動作交付非空的 `before`
- **THEN** 交付失敗，原因代碼為動作形式不符

### Requirement: 摘要的值有型別、長度、列舉與大小上限

摘要的值 SHALL 只能是字串、整數、有限浮點數、布林、空值，以及由它們組成的陣列與以字串為鍵的物件；字串 MUST NOT 超過該欄登錄的長度上限（未指定時 256 字元），有列舉值的欄位 MUST 只收列舉內的值，整份摘要序列化後 MUST NOT 超過 16384 位元組。違反時交付失敗、不寫入，錯誤訊息不含值。

來源：ADR-008 D6；03-03 §資料隔離 第 12 條（未受控的理由文字不進紀錄）；Hard Rule 6、9。

#### Scenario: 超過長度或列舉外的值被拒絕

- **WHEN** 呼叫端對長度上限 64 的欄位交付 65 字元的字串，或對列舉為 `manual`、`auto` 的欄位交付 `other`
- **THEN** 交付失敗，原因代碼為值不合法，錯誤訊息不含 65 字元字串或 `other`

#### Scenario: 摘要超過大小上限被拒絕

- **WHEN** 呼叫端交付的摘要序列化後為 16385 位元組
- **THEN** 交付失敗，原因代碼為摘要過大，`audit_events` 列數不變

### Requirement: 登錄拒絕名稱帶答案或憑證字樣的欄位

動作登錄 SHALL 在載入時驗證，以下任一情況 MUST 讓載入失敗：動作名或對象種類為空字串或超過 64 字元、動作名重複、同一動作的欄位名重複、欄位名含 `password`、`token`、`secret`、`credential`、`link`、`url`、`cookie`、`hash`、`answer`、`gold`、`ground_truth` 任一片段（不分大小寫）、長度上限不在 1～1024。因此任何紀錄都不會有這些名稱的欄位。

來源：Hard Rule 6、8；security-agent-rules S9；06-01 §卡控機制 第 11 條；03-03 §資料隔離 第 12 條；`docs/diagrams/architecture/data-table-dictionary.mdx` §三 `audit_events`（`action`、`target_type` 為 `varchar(64)`）。

#### Scenario: 欄位名含答案或憑證片段時登錄即被拒絕

- **WHEN** 載入一份登錄，其中某個動作列出 `gold_label` 欄位；另載入一份列出 `reset_link` 欄位的登錄
- **THEN** 兩份登錄都載入失敗，錯誤指出動作名與欄位名

#### Scenario: 紀錄裡不會出現標準答案欄位

- **WHEN** 呼叫端想在任何動作的摘要放 `answer` 或 `ground_truth` 欄位
- **THEN** 這個欄位無法被登錄，交付含這個欄位的摘要一律以未知欄位被拒絕，`audit_events` 的列數不變，裡面不存在這兩個欄位
- **AND** 在兩種資料庫上結果相同

#### Scenario: 動作名或對象種類長度不合時登錄載入失敗

- **WHEN** 分別載入動作名為空字串、動作名為 65 字元、對象種類為空字串、對象種類為 65 字元的四份登錄
- **THEN** 四份都載入失敗，錯誤指出是動作名還是對象種類

#### Scenario: 64 字元的動作名與對象種類在兩種資料庫寫入結果相同

- **WHEN** 登錄一個動作名與對象種類都恰好 64 字元的動作，交付一筆變更並確認，再讀回該列
- **THEN** 讀回的 `action` 與 `target_type` 與登錄的字串完全相同
- **AND** 在兩種資料庫上結果相同

#### Scenario: 動作名重複時登錄載入失敗

- **WHEN** 載入一份有兩筆同名動作的登錄
- **THEN** 載入失敗，錯誤指出重複的動作名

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

### Requirement: 新增一種動作只加一筆登錄

新增一種要留紀錄的動作 SHALL 只需在動作登錄加一筆，不得修改共用寫入方式或資料表；同一份寫入方式 MUST 對任何已登錄的動作有相同的驗證與寫入行為。

來源：Hard Rule 5；ADR-008 D6；clarification 技術預設 T13、T14。

#### Scenario: 以新登錄的動作寫入不需改寫入方式

- **WHEN** 只在登錄加一筆新動作 `sample.renamed`（對象種類 `sample`、欄位 `name`），呼叫端交付這個動作的變更並確認
- **THEN** `audit_events` 多一列，`action` 為 `sample.renamed`、`target_type` 為 `sample`，共用寫入方式與資料表都沒有修改

### Requirement: 系統自動發起的變更以系統身分記錄

沒有人操作、由系統自動發起的變更，系統 SHALL 以操作者帳號為空、角色為 `system` 寫入；背景工作以同步資料庫連線交付時，寫入行為 MUST 與請求內相同，請求追蹤編號為空。資料庫 MUST 拒絕「操作者為空但角色不是 `system`」與「操作者不為空但角色是 `system`」的列。

來源：ADR-008 D6；PRD §共用狀態機（試標中 → 等待 IAA 確認）；`docs/diagrams/architecture/data-table-dictionary.mdx` §三 `audit_events`。

#### Scenario: 系統自動發起的變更以系統身分記錄

- **WHEN** 背景工作以同步資料庫連線，在同一個交易修改業務資料並以系統身分交付一筆變更，然後確認
- **THEN** 該列 `actor_user_id` 為空、`actor_role` 為 `system`、`request_id` 為空，業務資料與這一列一起生效
- **AND** 在兩種資料庫上結果相同

#### Scenario: 操作者與角色不一致的列被資料庫拒絕

- **WHEN** 繞過共用寫入方式，直接寫入一列 `actor_user_id` 為空、`actor_role` 為 `super_admin`，以及一列 `actor_user_id` 為既有帳號、`actor_role` 為 `system`
- **THEN** 兩次寫入在兩種資料庫上都被拒絕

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

### Requirement: 稽核紀錄本身一直保留

清除個資 MUST NOT 刪除任何稽核紀錄；寫下已超過 13 個月的紀錄 SHALL 仍查得到，時間、動作、操作者與個資以外的內容都與寫入時相同。

來源：規格 06-02 §稽核事件與保存期限 第 4 條、§邊界情況「紀錄寫下已超過 13 個月」、Q14；Scenario 06-02-S68。

#### Scenario: 稽核紀錄本身一直保留

- **WHEN** 一筆 `user.updated` 紀錄寫下已超過 13 個月，每天的清除跑完後查詢稽核紀錄
- **THEN** 那一筆仍查得到，`occurred_at`、`action`、`actor_user_id`、`actor_role`、`target_type`、`target_id` 都與寫入時相同
- **AND** `audit_events` 的列數與清除執行前相同
- **AND** 在兩種資料庫上結果相同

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
