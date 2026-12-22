# Spec Delta

## MODIFIED Requirements

### Requirement: 判定套用 PRD 上限，上限外的任務層格一律當關

授權判斷任務層的格時，包括任務範圍操作的第 3 段與一批任務的回報，系統 SHALL 取矩陣存的值與 PRD §權限矩陣 上限的交集：上限外的格 MUST 一律當關，不論存的值；本 capability 其他 Requirement 所說的「格為開」都指這個交集。上限依規格 06-02 §固定格不能改 第 6 條逐格認定，任務層有 26 格在上限外（含審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view`）；專案負責人 ×「以審核員身分審核」屬上限內。平台層同樣取交集：平台成員 × 五個系統管理類的鍵在上限外，本來就是固定關，結果不變。上限擋下的拒絕與格存成關時是同一個回應。

來源：PRD §權限矩陣 表下第 1 條；規格 06-02 §授權判斷的順序 第 3 條、§固定格不能改 第 6、7 條、§卡控機制、§已確認決議 Q40、Q41、06-02-S81；security-agent-rules S3；task-layer-authz clarification Q1、Q2；規格 06-02 Q43、06-02-S85；本 change clarification Q6、D1。

#### Scenario: 存檔被改壞時授權仍把上限外的格當關

- **WHEN** 任務 T 只有標記員身分的人，在矩陣為初始狀態時呼叫需要 `task.detail.view` 的任務 T 範圍操作；之後矩陣把標記員 × `task.detail.view` 存成開，他再呼叫同一個操作，以及一個需要 `task.detail.view`、宣告會讀任務 T 標準答案的任務 T 範圍操作
- **THEN** 三次都回 `403`、`code` 為 `"PERMISSION_DENIED"`，後兩次的狀態、`code` 與 `message` 都和第一次相同；讀標準答案的那一次不是答案隔離的 `404`
- **AND** 三個回應的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼
- **AND** 同一個人呼叫需要 `annotation.annotate` 的任務 T 範圍操作成功

#### Scenario: 聯集不因上限外的格而放行

- **WHEN** 矩陣把標記員 × `task.detail.edit` 存成開、審核員那一格維持關，任務 T 同時是審核員與標記員的人呼叫需要 `task.detail.edit` 的任務 T 範圍操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 專案負責人的以審核員身分審核打開就生效

- **WHEN** 矩陣為初始狀態，任務 T 只有專案負責人身分的人呼叫需要 `annotation.review` 的任務 T 範圍操作；之後專案負責人 × `annotation.review` 的格在資料庫改為開，他再呼叫一次
- **THEN** 第一次回 `403`、`code` 為 `"PERMISSION_DENIED"`；第二次成功

#### Scenario: 審核員讀不到資料集分析的三個鍵，不論矩陣存的值

- **WHEN** 任務 T 只有審核員身分的人，分別呼叫需要 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 的任務 T 範圍操作；接著矩陣把審核員的這三格存成開，他再各呼叫一次
- **THEN** 六次都回 `403`、`code` 為 `"PERMISSION_DENIED"`，後三次的狀態、`code` 與 `message` 都和前三次相同
- **AND** 六個回應的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼
- **AND** 只有專案負責人身分的人呼叫同三個操作成功

#### Scenario: 批次回報也把審核員的資料集三格當成否

- **WHEN** 回報某個在任務 T 只有審核員身分的帳號，在任務 T 是否通過 `dataset.stats.view`；矩陣把審核員的 `dataset.stats.view` 存成開
- **THEN** 任務 T 的結果是否，回報沒有被拒絕，也不帶出原因、角色、鍵或矩陣版本
