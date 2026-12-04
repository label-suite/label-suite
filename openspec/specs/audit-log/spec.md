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

動作登錄的每個欄位 SHALL 明確標明是否為個資，沒有預設值；被標為個資的欄位照原值寫進摘要，系統 MUST 能依動作列出它的個資欄位，供之後過了保留期的去識別化使用。本能力不做去識別化。

來源：clarification Q1、Q2；ADR-008 D7；backend-agent-rules B8；security-agent-rules S9。

#### Scenario: 個資欄位照原值寫入並可依動作查出

- **WHEN** 一個動作登錄 `email` 欄位並標為個資、`status` 欄位標為非個資，呼叫端交付 `email` 由 `a@example.com` 改為 `b@example.com` 的變更並確認
- **THEN** 該列 `payload_summary.changes.email` 為 `{"from": "a@example.com", "to": "b@example.com"}`
- **AND** 依這個動作查詢個資欄位時，結果恰好是 `email`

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

`audit_events` 的列寫入後 SHALL 只能讀取。任何修改或刪除，不論經由應用程式或直接對資料庫下指令，SQLite 與 PostgreSQL MUST 都在資料庫層拒絕，並讓該交易失敗；PostgreSQL 上清空整張表 MUST 也被拒絕。更正錯誤只能寫一筆新紀錄。

來源：ADR-008 D6；security-agent-rules S9；backend-agent-rules B8；clarification 技術預設 T3。

#### Scenario: 寫入後的紀錄無法修改或刪除

- **WHEN** 寫入一列紀錄並確認後，在兩種資料庫上分別以應用程式改該列的 `action` 再確認、以直接的 `UPDATE audit_events SET action = 'x'` 與 `DELETE FROM audit_events` 指令執行
- **THEN** 每一次都被資料庫拒絕、該交易回復，重新讀回該列內容與寫入時完全相同

#### Scenario: PostgreSQL 上清空稽核表被拒絕

- **WHEN** 在 PostgreSQL 上對有資料的 `audit_events` 執行 `TRUNCATE audit_events`
- **THEN** 指令被拒絕，列數不變
