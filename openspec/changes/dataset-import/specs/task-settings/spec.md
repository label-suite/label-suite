# Spec Delta

## ADDED Requirements

### Requirement: 儲存基本資料時對話串只查欄位本身

儲存基本資料時，對話串對應的欄位 SHALL 是已存而且有用途的欄位；它的文字、發言者、發言編號與回覆對象是子欄位，MUST NOT 被當成第一層欄位檢查。

來源：規格 03-03 §基本資料；規格 03-02 §對話串欄位；api-contract §updateTaskBasicInfo（task-settings-edit）。

#### Scenario: 對話串任務改名稱存得起來

- **WHEN** 任務存著對話串對應：欄位 `turns`、文字 `text`、發言者 `speaker`，用途只有 `turns` 是輸入；專案負責人只改任務名稱並儲存基本資料
- **THEN** 回 `200`，名稱改變，對話串對應不變

#### Scenario: 對話串的欄位改成不使用

- **WHEN** 同一個任務，專案負責人把 `turns` 改成不使用、另一欄改成輸入，仍送出原本的對話串對應
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有 `threadFields.column` 的 `not_a_column`，沒有子欄位的錯誤，什麼都沒寫入

## MODIFIED Requirements

### Requirement: 讀取任務設定只回存著的設定值與版本

`GET /api/v1/tasks/{taskId}/task-settings-detail` 成功時 SHALL 回 `200`，`data` 恰有 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`、`totalItemCount`；專案負責人與審核員拿到相同的欄位集合。`totalItemCount` 是綁定的資料集版本的總筆數，沒有資料集時是 `null`。`guideline` 恰有 `versionNo`、`forceGuideline`、`annotator`、`reviewer`，兩組各有 `text` 與 `attachments`（每項恰有 `index`、`fileName`、`mediaType`、`byteSize`）；`sampling` 恰有 `samplingValue`、`latestRoundItemCount`（最新回合實際抽出的筆數；任務是草稿或沒有回合時是 `null`）、`minAnnotators`、`isolationEnabled`、`isolationLastChange`（從沒變動過是 `null`，否則恰有 `changedAt`、`changedBy`（`name`、`deletedCode`）、`before`、`after`）、`agreementThresholds`（任務的每個輸出類型恰一項，順序同 `outputTypes`，每項恰有 `outputType`、`targetThreshold`、`effectiveThreshold`、`wasReset`）；`review` 恰有 `reviewerCount` 與 `arbiterCount`（只算啟用中）；`resetSettings` 是被基本資料的影響確認重設、還沒再存過那一區的設定鍵，只表示每回合抽樣筆數；目標門檻各自以 `wasReset` 表示。回應帶 `Cache-Control: private, no-store`，MUST NOT 帶建立時宣告的筆數、測試集或受保護欄位的筆數、資料列來源、成員名單、名冊人選的姓名、Email、設定版本號或任何識別碼。

來源：規格 03-03 §基本資料 第 1、2 條、§標記設定 第 1 條、§標記說明 第 1–3 條、§抽樣設定 第 1–5 條、§審核設定 第 1–3 條、§資料隔離 第 9–12 條、§資料欄位、§誰進得來 第 5 條、Q9；Scenario 03-03-S53、S85、S93、S104、S116、S121、S136；api-contract §getTaskSettingsDetail；clarification Q2、Q5（task-settings-edit）、task-members-settings clarification Q2、Q3、Q8；規格 03-03 §抽樣設定 第 2、4、10、11 條、§資料欄位「目標一致性門檻」；Scenario 03-03-S123；#1146 裁定。

#### Scenario: 專案負責人與審核員讀到相同的欄位集合

- **WHEN** 同一個草稿任務的專案負責人與審核員各讀一次任務設定
- **THEN** 兩者都是 `200`，`data` 的鍵恰為 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`、`totalItemCount`，回應標頭帶 `Cache-Control: private, no-store`
- **AND** 兩份 `data` 在任何一層都沒有 `datasetRecordCount`、`rowSource`、`members`、`email` 或以 `Id` 結尾的鍵

#### Scenario: 沒上傳過設定檔時檔名是空值

- **WHEN** 專案負責人讀取一個從沒儲存過設定檔檔名的任務的設定
- **THEN** `data.configFileName` 是 `null`

#### Scenario: 建立者帳號已刪除時只回短碼

- **WHEN** 任務建立者的帳號已刪除，專案負責人讀取任務設定
- **THEN** `data.createdBy` 是 `{ "name": null, "deletedCode": "<6 字元短碼>" }`，沒有 Email 或帳號識別碼

#### Scenario: 欄位用途只有欄位名稱與用途

- **WHEN** 專案負責人讀取任務設定
- **THEN** `data.fieldRoles` 每個值只會是 `evidence`、`input`、`output` 之一，用途是「不使用」的欄位不在裡面，回應裡沒有任何資料列的值

#### Scenario: 審核設定只回人數

- **WHEN** 審核員名冊勾了「林美華」與「陳小明」、其中一位是仲裁者，審核員讀取任務設定
- **THEN** `data.review` 恰為 `{ "reviewerCount": 2, "arbiterCount": 1 }`，回應本文找不到「林美華」「陳小明」

#### Scenario: 隔離沒有變動過

- **WHEN** 任務建立之後從沒改過資料隔離，專案負責人讀取任務設定
- **THEN** `data.sampling.isolationLastChange` 是 `null`

#### Scenario: 每個輸出類型帶目標門檻與生效門檻

- **WHEN** 任務的輸出類型依序是實體辨識、關係識別、序列標註，只有實體辨識填過 `0.755`，審核員讀取任務設定
- **THEN** `data.sampling.agreementThresholds` 是 `[{ "outputType": "entity_recognition", "targetThreshold": 0.755, "effectiveThreshold": 0.755, "wasReset": false }, { "outputType": "relation_identification", "targetThreshold": null, "effectiveThreshold": 0.75, "wasReset": false }, { "outputType": "sequence_tagging", "targetThreshold": null, "effectiveThreshold": null, "wasReset": false }]`

#### Scenario: 讀取設定帶最新回合的實際筆數

- **WHEN** 任務存著的抽樣筆數是 30、最新回合實際抽出 20 筆，專案負責人與審核員在等待 IAA 確認時各讀一次；同一輪關閉、任務回到草稿後再各讀一次
- **THEN** 等待 IAA 確認時兩人都是 `samplingValue` 30、`latestRoundItemCount` 20；草稿時 `latestRoundItemCount` 是 `null`

#### Scenario: 設定帶真實的總筆數

- **WHEN** 任務綁定 1,198 筆的資料集，建立時瀏覽器宣告 1,200 筆，專案負責人與審核員各讀一次設定；另讀一個由舊表單建立的任務
- **THEN** 前兩次的 `totalItemCount` 都是 1198，後一次是 `null`；五個儲存端點的回應也帶同樣的值

#### Scenario: 設定裡沒有受保護欄位的名稱

- **WHEN** 任務的資料集三種受保護各一欄，欄位名稱都帶記號，審核員讀取設定
- **THEN** `fieldRoles`、`listTitle`、`threadFields` 與回應的其他地方都找不到記號
