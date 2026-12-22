# Spec Delta

## MODIFIED Requirements

### Requirement: 讀取任務設定只回存著的設定值與版本

`GET /api/v1/tasks/{taskId}/task-settings-detail` 成功時 SHALL 回 `200`，`data` 恰有 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`；專案負責人與審核員拿到相同的欄位集合。`guideline` 恰有 `versionNo`、`forceGuideline`、`annotator`、`reviewer`，兩組各有 `text` 與 `attachments`（每項恰有 `index`、`fileName`、`mediaType`、`byteSize`）；`sampling` 恰有 `samplingValue`、`latestRoundItemCount`（最新回合實際抽出的筆數；任務是草稿或沒有回合時是 `null`）、`minAnnotators`、`isolationEnabled`、`isolationLastChange`（從沒變動過是 `null`，否則恰有 `changedAt`、`changedBy`（`name`、`deletedCode`）、`before`、`after`）、`agreementThresholds`（任務的每個輸出類型恰一項，順序同 `outputTypes`，每項恰有 `outputType`、`targetThreshold`、`effectiveThreshold`、`wasReset`）；`review` 恰有 `reviewerCount` 與 `arbiterCount`（只算啟用中）；`resetSettings` 是被基本資料的影響確認重設、還沒再存過那一區的設定鍵，只表示每回合抽樣筆數；目標門檻各自以 `wasReset` 表示。回應帶 `Cache-Control: private, no-store`，MUST NOT 帶資料集筆數、資料列來源、成員名單、名冊人選的姓名、Email、設定版本號或任何識別碼。

來源：規格 03-03 §基本資料 第 1 條、§標記設定 第 1 條、§標記說明 第 1–3 條、§抽樣設定 第 1–5 條、§審核設定 第 1–3 條、§資料隔離 第 9–12 條、§資料欄位、§誰進得來 第 5 條、Q9；Scenario 03-03-S53、S85、S93、S104、S116、S121、S136；api-contract §getTaskSettingsDetail；clarification Q2、Q5（task-settings-edit）、task-members-settings clarification Q2、Q3、Q8；規格 03-03 §抽樣設定 第 2、4、10、11 條、§資料欄位「目標一致性門檻」；Scenario 03-03-S123；#1146 裁定。

#### Scenario: 專案負責人與審核員讀到相同的欄位集合

- **WHEN** 同一個草稿任務的專案負責人與審核員各讀一次任務設定
- **THEN** 兩者都是 `200`，`data` 的鍵恰為 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`，回應標頭帶 `Cache-Control: private, no-store`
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

### Requirement: 關掉資料隔離要帶確認且隔離真的變動才寫異動紀錄

資料隔離從開改成關而 `confirmIsolationOff` 不是 `true` 時，儲存抽樣設定 SHALL 回 `409 TASK_ISOLATION_OFF_UNCONFIRMED` 且不寫入；從關改成開不需要確認。隔離真的變動時 SHALL 在同一個動作寫一筆異動紀錄（操作者、時間、前後值、固定的原因碼），值沒變 MUST NOT 寫。讀取任務設定的 `sampling.isolationLastChange` 是最後一筆。

來源：規格 03-03 §資料隔離 第 7–12 條、§卡控機制「關掉資料隔離」「重新開啟資料隔離」「狀態或隔離的值沒有真的變」、§邊界情況「關掉資料隔離之後再打開」；Scenario 03-03-S134、S257、S258、S259；system-design SD-2；clarification Q4、Q8。

#### Scenario: 關掉資料隔離沒帶確認被擋

- **WHEN** 資料隔離是開，專案負責人以 `isolationEnabled: false` 儲存、沒帶 `confirmIsolationOff`
- **THEN** 回 `409 TASK_ISOLATION_OFF_UNCONFIRMED`，資料隔離仍是開，沒有新的異動紀錄

#### Scenario: 關掉資料隔離要先警示

- **WHEN** 專案負責人以 `isolationEnabled: false`、`confirmIsolationOff: true` 儲存
- **THEN** 回 `200`，`data.sampling.isolationEnabled` 是 `false`，`data.sampling.isolationLastChange` 的 `before` 是 `true`、`after` 是 `false`、`changedBy.name` 是他的姓名

#### Scenario: 關掉之後再打開各寫一筆

- **WHEN** 承上，專案負責人以 `isolationEnabled: true` 儲存（不帶確認）
- **THEN** 回 `200`；隔離的異動紀錄共兩筆，最後一筆 `before` 是 `false`、`after` 是 `true`，兩筆的原因碼都是 `sampling_settings`

#### Scenario: 隔離沒變不寫紀錄

- **WHEN** 資料隔離是開，專案負責人只改 `samplingValue` 並儲存
- **THEN** 回 `200`，沒有新的隔離異動紀錄

### Requirement: 抽樣設定的檢視

抽樣設定的檢視 SHALL 依序顯示：每回合抽樣筆數（「每回合 {n} 筆」；草稿是存著的值，離開草稿後是最新回合實際抽出的筆數，沒有回合時仍是存著的值）、每個輸出類型一列的指標清單、最少標記者數、資料隔離狀態（「已隔離」「未隔離」）、隔離異動（「最後異動：{操作者} · {時間}」與「{前值} → {後值}」；沒有紀錄時「尚無異動」）。顯示的抽樣筆數小於 5 時旁邊多一句小樣本忠告「樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。」，MUST NOT 擋任何操作。MUST NOT 有試標回合、目前判定、「已用試標 / 可進正式」這三列。

來源：規格 03-03 §抽樣設定 第 1–7 條、§資料隔離 第 9–12 條、§邊界情況「每回合抽樣筆數只有 3」；規格 03-02 §啟動設定 第 1–8 條；§邊界情況「任務已經跑過兩個回合又回頭看抽樣設定」；Scenario 03-03-S121、S122、S123、S124、S133、03-02-S188；ui-design §文案「抽樣設定」、E1、W11；clarification Q2、Q8。

#### Scenario: 抽樣設定的檢視欄位

- **WHEN** 使用者在「抽樣設定」的檢視狀態
- **THEN** 依序是每回合抽樣筆數、逐輸出類型的指標清單、最少標記者數、資料隔離狀態、隔離異動

#### Scenario: 抽樣設定不重複顯示回合

- **WHEN** 使用者在「抽樣設定」的檢視狀態查看有沒有回合相關的列
- **THEN** 沒有「試標回合」、「目前判定」、「已用試標 / 可進正式」這三列

#### Scenario: 小樣本忠告不擋操作

- **WHEN** 任務的每回合抽樣筆數是 3
- **THEN** 抽樣筆數旁有「樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。」，「編輯」仍可用

#### Scenario: 抽樣筆數 5 筆以上沒有忠告

- **WHEN** 任務的每回合抽樣筆數是 5
- **THEN** 抽樣筆數旁沒有小樣本忠告

#### Scenario: 資料隔離預設開啟

- **WHEN** 任務剛由建立流程帶進來、建立時沒有關掉隔離
- **THEN** 資料隔離狀態是「已隔離」，隔離異動是「尚無異動」，最少標記者數是 2

#### Scenario: 抽樣設定在任務詳情看到同一份

- **WHEN** 建立者在新增任務第三步把每回合抽樣筆數設成 7、關掉資料隔離，建立成功後到任務詳情的抽樣設定查看
- **THEN** 每回合抽樣筆數是「每回合 7 筆」，資料隔離狀態是「未隔離」

#### Scenario: 隔離異動顯示最後一筆

- **WHEN** 專案負責人「陳小明」把資料隔離關掉並儲存，再讀抽樣設定的檢視
- **THEN** 隔離異動寫「最後異動：陳小明 · {儲存的時間}」與「已隔離 → 未隔離」

#### Scenario: 已建立的回合顯示實際筆數

- **WHEN** 任務的 R1 實際抽出 20 筆，任務在試標中，使用者查看「每回合抽樣筆數」
- **THEN** 顯示「每回合 20 筆」；存著的值不同時也是 20

#### Scenario: 回到草稿後顯示存著的值

- **WHEN** 任務的前一輪抽出 20 筆後關閉、狀態是草稿，專案負責人把抽樣筆數存成 30
- **THEN** 顯示「每回合 30 筆」；進編輯時輸入框也是 30
