# task-settings Specification

## Purpose

任務詳情的「設定」分頁：五個區塊的導覽與網址座標、每個區塊「編輯」入口依角色與任務狀態的呈現、一次只編一個區塊與未儲存保護、儲存前的影響確認，以及「基本資料」「標記設定」兩個區塊的檢視、編輯與儲存，含它們五個端點的授權、回應欄位與錯誤。

## Requirements

### Requirement: 讀取任務設定只回存著的設定值與版本

`GET /api/v1/tasks/{taskId}/task-settings-detail` 成功時 SHALL 回 `200`，`data` 恰有 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`fieldOrder`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`、`totalItemCount`；專案負責人與審核員拿到相同的欄位集合。`totalItemCount` 是綁定的資料集版本的總筆數，沒有資料集時是 `null`。`fieldOrder` 是有用途的欄位名稱，和 `fieldRoles` 的鍵恰好相同，順序 SHALL 照綁定版本第一個有紀錄的檔案的欄位表；沒有存過順序的舊設定不保證順序。五個儲存端點的回應相同。`guideline` 恰有 `versionNo`、`forceGuideline`、`annotator`、`reviewer`，兩組各有 `text` 與 `attachments`（每項恰有 `index`、`fileName`、`mediaType`、`byteSize`）；`sampling` 恰有 `samplingValue`、`latestRoundItemCount`（最新回合實際抽出的筆數；任務是草稿或沒有回合時是 `null`）、`minAnnotators`、`isolationEnabled`、`isolationLastChange`（從沒變動過是 `null`，否則恰有 `changedAt`、`changedBy`（`name`、`deletedCode`）、`before`、`after`）、`agreementThresholds`（任務的每個輸出類型恰一項，順序同 `outputTypes`，每項恰有 `outputType`、`targetThreshold`、`effectiveThreshold`、`wasReset`）；`review` 恰有 `reviewerCount` 與 `arbiterCount`（只算啟用中）；`resetSettings` 是被基本資料的影響確認重設、還沒再存過那一區的設定鍵，只表示每回合抽樣筆數；目標門檻各自以 `wasReset` 表示。回應帶 `Cache-Control: private, no-store`，MUST NOT 帶建立時宣告的筆數、測試集或受保護欄位的筆數、資料列來源、成員名單、名冊人選的姓名、Email、設定版本號或任何識別碼。

來源：規格 03-03 §基本資料 第 1、2 條、§標記設定 第 1 條、§標記說明 第 1–3 條、§抽樣設定 第 1–5 條、§審核設定 第 1–3 條、§資料隔離 第 9–12 條、§資料欄位、§誰進得來 第 5 條、Q9；Scenario 03-03-S53、S85、S93、S104、S116、S121、S136；api-contract §getTaskSettingsDetail；clarification Q2、Q5（task-settings-edit）、task-members-settings clarification Q2、Q3、Q8；規格 03-03 §抽樣設定 第 2、4、10、11 條、§資料欄位「目標一致性門檻」；Scenario 03-03-S123；#1146 裁定；api-contract §getTaskSettingsDetail、clarification Q8（#1200）。

#### Scenario: 專案負責人與審核員讀到相同的欄位集合

- **WHEN** 同一個草稿任務的專案負責人與審核員各讀一次任務設定
- **THEN** 兩者都是 `200`，`data` 的鍵恰為 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`fieldOrder`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`、`totalItemCount`，回應標頭帶 `Cache-Control: private, no-store`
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

#### Scenario: 欄位的順序照來源檔

- **WHEN** 項目對任務的來源檔欄位依序是 `"2"`、`"1"`、`note`，前兩欄是輸入、`note` 沒有用途，專案負責人與審核員各讀一次；另一個任務的輸入依序是 `hypothesis`、`text`
- **THEN** 前兩次的 `fieldOrder` 都是 `["2", "1"]`，沒有 `note`；另一個任務是 `["hypothesis", "text"]`；兩種資料庫的結果相同

#### Scenario: 儲存後順序仍照資料集

- **WHEN** 承上第一個任務，專案負責人依序：以相反的鍵順序送出用途並儲存基本資料；儲存標記設定；追加一個欄位順序相反的檔案；把全部檔案換成欄位依序是 `"1"`、`"2"`、`note` 的檔案
- **THEN** 前三次之後 `fieldOrder` 都是 `["2", "1"]`，最後是 `["1", "2"]`

#### Scenario: 沒有存過順序的舊設定

- **WHEN** 有資料集的任務，設定是本單之前存的、沒有記下順序，專案負責人讀取設定，再儲存一次基本資料
- **THEN** 儲存前 `fieldOrder` 的名稱和 `fieldRoles` 的鍵相同、不保證順序；儲存後照來源檔的順序

### Requirement: 讀取設定選項看檢視任務詳情那一格

`GET /api/v1/tasks/{taskId}/task-settings-options` 成功時 SHALL 回與讀取新增任務選項相同的內容，授權看「檢視任務詳情」那一格，MUST NOT 看「新增任務」那一格；回應帶 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`，名稱與範本文字依請求語言。

來源：規格 03-03 §調整任務設定 第 21 條、§誰進得來 第 5 條；api-contract §getTaskSettingsOptions；clarification Q7。

#### Scenario: 新增任務那一格被關掉的專案負責人仍讀得到選項

- **WHEN** 專案負責人的「新增任務」那一格被關掉，他讀取自己草稿任務的設定選項
- **THEN** 回 `200`，`data` 與同一個語言下讀取新增任務選項的 `data` 相同，回應標頭帶 `Vary: Accept-Language`

#### Scenario: 審核員讀得到設定選項

- **WHEN** 只有審核員角色的人讀取那個任務的設定選項
- **THEN** 回 `200`

### Requirement: 設定端點依授權四段擋下並以統一的錯誤回應

設定分頁的十個端點（讀取設定、讀取選項、試算、儲存基本資料、儲存標記設定、儲存標記說明、下載指引附件、儲存抽樣設定、讀取審核名冊人選、儲存審核名冊）SHALL 依序檢查登入（`401 AUTH_REQUIRED`）、任務成員身分（沒有生效角色、任務不存在或已封存、編號不是 UUID 一律同一個 `404 NOT_FOUND`）、格（讀取設定、讀取選項與下載附件看「檢視任務詳情」；試算、儲存基本資料、儲存標記設定、儲存標記說明與儲存抽樣設定看「編輯任務設定」；讀取審核名冊人選與儲存審核名冊看「管理任務成員與任務角色」；不通過 `403 PERMISSION_DENIED`）。試算、儲存基本資料、儲存標記設定、儲存抽樣設定與儲存審核名冊 SHALL 再要求任務是草稿，否則 `409 TASK_NOT_DRAFT`；儲存標記說明 SHALL 再要求任務是草稿或等待 IAA 確認，否則 `409 TASK_GUIDELINE_LOCKED`。授權不通過時 MUST NOT 讀取或驗證 body 與其他路徑參數。

來源：規格 03-03 §誰能編輯、什麼時候能編輯 表、§卡控機制「審核員要編輯設定分頁的任何區塊」「專案負責人在任務已離開草稿之後要編輯」；Scenario 03-03-S85、S86、S156；security-agent-rules S3；api-contract §共用契約「錯誤的判定順序」、§updateTaskGuideline、§updateTaskReviewRoster；clarification Q6、Q8（task-settings-edit）、本 change clarification Q3、Q4。

#### Scenario: 沒有登入時讀取任務設定

- **WHEN** 沒有登入的人讀取任務設定
- **THEN** 回 `401 AUTH_REQUIRED`

#### Scenario: 沒有生效角色的人與不存在的任務得到同一個找不到

- **WHEN** 分別以沒有任務角色的系統管理員、已停用的成員讀取任務 T 的設定，另以專案負責人讀取不存在的任務、已封存的任務與 `not-a-uuid`
- **THEN** 都回 `404 NOT_FOUND`，五份回應本文除 `traceId` 與 `timestamp` 外相同

#### Scenario: 審核員呼叫寫入端點被擋

- **WHEN** 只有審核員角色的人以合法的內容分別呼叫試算、儲存基本資料、儲存標記設定、儲存標記說明、儲存抽樣設定、讀取審核名冊人選與儲存審核名冊
- **THEN** 七次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，任務的 `revision` 與設定都沒有改變

#### Scenario: 編輯任務設定那一格被關掉的專案負責人寫入被擋

- **WHEN** 專案負責人的「編輯任務設定」那一格被關掉，他呼叫儲存基本資料與儲存抽樣設定
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，什麼都沒寫入

#### Scenario: 管理成員那一格決定審核名冊

- **WHEN** 專案負責人的「管理任務成員與任務角色」那一格被關掉、「編輯任務設定」開著，他讀取審核名冊人選並呼叫儲存審核名冊；另一次只關掉「編輯任務設定」，他呼叫儲存審核名冊
- **THEN** 第一次兩個呼叫都回 `403 PERMISSION_DENIED`；第二次儲存審核名冊回 `200`

#### Scenario: 離開草稿之後寫入回任務已不是草稿

- **WHEN** 任務的狀態是正式標記中，專案負責人呼叫儲存標記設定
- **THEN** 回 `409 TASK_NOT_DRAFT`，`Accept-Language: zh-TW` 時 `message` 是「任務已不是草稿，無法進行這項操作。」，什麼都沒寫入
- **AND** 同一個人讀取任務設定仍是 `200`

#### Scenario: 等待 IAA 確認時兩個區塊都寫不進去

- **WHEN** 任務的狀態是等待 IAA 確認，專案負責人分別呼叫儲存基本資料與儲存標記設定
- **THEN** 兩次都回 `409 TASK_NOT_DRAFT`

#### Scenario: 等待 IAA 確認時只有標記說明寫得進去

- **WHEN** 任務的狀態是等待 IAA 確認，專案負責人分別呼叫儲存基本資料、儲存標記設定、儲存抽樣設定、儲存審核名冊，以及只改標記員說明文字的儲存標記說明
- **THEN** 前四次都回 `409 TASK_NOT_DRAFT`；儲存標記說明回 `200`

#### Scenario: 標記開始之後標記說明鎖住

- **WHEN** 任務的狀態分別是試標中、正式標記中、已完成，專案負責人呼叫儲存標記說明
- **THEN** 三次都回 `409 TASK_GUIDELINE_LOCKED`，指引版本沒變

#### Scenario: 沒有編輯權的人送壞掉的內容仍只得到無權限

- **WHEN** 審核員對儲存標記設定送出不是 JSON 的 body，再送出超過 2 MiB 的 body，再對儲存標記說明送出沒有 `payload` 段的 multipart
- **THEN** 三次都回 `403 PERMISSION_DENIED`，不是 `422` 或 `413`

### Requirement: 標記員從設定端點取不到任何設定或答案

只有標記員角色的人呼叫設定分頁的十個端點時 SHALL 一律在檢查格那一步得到 `403 PERMISSION_DENIED`，回應 `data` 為 `null`，MUST NOT 含任務名稱、設定內容、目標門檻、生效門檻、指引文字、附件內容或檔名、欄位名稱、成員姓名、角色或權限鍵；矩陣把標記員那一格存成開也一樣。審核員那一組說明與附件只回給持有專案負責人或審核員角色的人。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣「03 任務詳情」標記員 `—`；規格 03-03 §網址與畫面狀態同步 警示框、§標記說明 第 1 條；api-contract 各端點 §測試集答案隔離；clarification 第 10 面向、§交給後續產出「Hard Rule 6 的負向 Scenario」。

#### Scenario: 標記員在五個端點都被擋在格那一步

- **WHEN** 草稿任務的標籤名稱、欄位名稱與審核員說明文字都含 `GOLD-CANARY-6610`，只有標記員角色的人帶合法的 CSRF 與內容依序呼叫讀取設定、讀取選項、試算、儲存基本資料、儲存標記設定
- **THEN** 五次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，五份回應本文都找不到 `GOLD-CANARY-6610`、任務名稱、`annotator`、`task.detail.view` 或 `task.detail.edit`
- **AND** 任務的 `revision` 與設定都沒有改變

#### Scenario: 標記員在十個端點都被擋在格那一步

- **WHEN** 草稿任務的標籤名稱、欄位名稱、審核員說明文字與審核員附件檔名都含 `GOLD-CANARY-6610`，只有標記員角色的人帶合法的 CSRF 與內容依序呼叫十個設定端點（下載附件指向審核員那一組的第 0 個）
- **THEN** 十次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，十份回應本文都找不到 `GOLD-CANARY-6610`、任務名稱、`annotator`、`task.detail.view`、`task.detail.edit` 或 `task.members.manage`，沒有任何一份是檔案內容
- **AND** 任務的 `revision`、指引版本與設定都沒有改變

#### Scenario: 矩陣把標記員那一格存成開仍被擋

- **WHEN** 角色設定的存檔把標記員的「檢視任務詳情」與「編輯任務設定」存成開，只有標記員角色的人讀取任務設定、下載標記員那一組的附件與呼叫儲存基本資料
- **THEN** 三次都回 `403 PERMISSION_DENIED`

#### Scenario: 設定讀取不含指引與答案

- **WHEN** 審核員說明文字與審核員附件檔名含 `GOLD-CANARY-6610`，只有標記員角色的人讀取任務設定
- **THEN** 回 `403 PERMISSION_DENIED`，回應本文找不到 `GOLD-CANARY-6610`，沒有 `guideline` 或任何設定欄位

#### Scenario: 審核員說明只給專案負責人與審核員

- **WHEN** 審核員說明文字含 `GOLD-CANARY-6610`，兼任標記員與審核員的人讀取任務設定，只有標記員角色的人也讀一次
- **THEN** 兼任的人得到 `200`，`data.guideline.reviewer.text` 含 `GOLD-CANARY-6610`；只有標記員角色的人得到 `403`，本文找不到 `GOLD-CANARY-6610`

#### Scenario: 標記員讀不到目標門檻與生效門檻

- **WHEN** 任務的實體辨識目標門檻是 `0.4321`，只有標記員角色的人讀取任務設定與設定選項，並以合法的內容呼叫試算與儲存抽樣設定
- **THEN** 四次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，本文找不到 `0.4321`、`agreementThresholds`、`targetThreshold` 或 `effectiveThreshold`
- **AND** 任務的目標門檻沒有改變

### Requirement: 改了三組選擇的儲存要先試算並確認重設

`POST /api/v1/tasks/{taskId}/task-basic-info-impacts` SHALL 只試算不寫入，回 `resets`：三組選擇任一改變時列出每回合抽樣筆數的目前值與儲存後的值（資料集的總筆數乘新大分類中最高的試標比例，四捨五入，夾在 1 與總筆數減 1 之間），和目前相同時不列，後面接著會變的目標門檻；只改名稱、欄位用途或對話串時為空。儲存時有重設項而沒有確認，MUST 回 `409 TASK_SETTINGS_RESET_UNCONFIRMED` 且不寫入。

來源：規格 03-03 §調整任務設定 第 20 條與註、Q20、Q65；Scenario 03-03-S92；api-contract §createTaskBasicInfoImpact、§updateTaskBasicInfo；clarification Q4。

#### Scenario: 改任務類型後試算列出要重設的抽樣筆數

- **WHEN** 資料集的總筆數是 100、抽樣筆數是 30，專案負責人以新的大分類（最高試標比例 0.18）試算
- **THEN** 回 `200`，`data.resets` 是 `[{ "setting": "samplingValue", "current": 30, "after": 18 }]`，任務的 `revision` 沒有改變

#### Scenario: 只改名稱時沒有重設項

- **WHEN** 專案負責人只改名稱後試算
- **THEN** `data.resets` 是空陣列

#### Scenario: 換算結果夾在可存的範圍內

- **WHEN** 資料集的總筆數是 3、抽樣筆數是 2，專案負責人以最高試標比例 0.18 的大分類試算（3 × 0.18 = 0.54，四捨五入為 1，落在可存的 1 到 2 之間）
- **THEN** `data.resets` 是 `[{ "setting": "samplingValue", "current": 2, "after": 1 }]`

- **WHEN** 資料集的總筆數是 2、抽樣筆數是 1，專案負責人以最高試標比例 0.18 的大分類試算（2 × 0.18 = 0.36，四捨五入為 0，夾回可存的下限 1，與現值相同）
- **THEN** `data.resets` 是空陣列

#### Scenario: 沒有確認重設就儲存被拒

- **WHEN** 試算有重設項，專案負責人以 `acknowledgeResets: false` 儲存基本資料
- **THEN** 回 `409 TASK_SETTINGS_RESET_UNCONFIRMED`，名稱、三組選擇與抽樣筆數都沒有改變

#### Scenario: 確認重設後抽樣筆數改成試算的值

- **WHEN** 承上一個試算，專案負責人以 `acknowledgeResets: true` 儲存
- **THEN** 回 `200`，之後以同樣的選擇再試算時 `data.resets` 是空陣列

### Requirement: 儲存標記設定以存著的選擇檢查整份設定並保留設定檔檔名

`PUT /api/v1/tasks/{taskId}/task-label-config` SHALL 以存著的輸入類型與輸出類型檢查整份設定，通過才寫入；它不改三組選擇、不重設任何值。`configFileName` 為字串時只取最後一段路徑後寫入，為 `null` 時沿用存著的檔名；檔名去空白後為空、含控制字元或超過 255 字 MUST 回 `400 TASK_SETTINGS_INVALID`。

來源：規格 03-03 §標記設定 第 1、2、25、27、28 條、Q70；Scenario 03-03-S103、S104、S147；api-contract §updateTaskLabelConfig；clarification Q17（C5）。

#### Scenario: 上傳的設定檔檔名在儲存後寫入

- **WHEN** 專案負責人儲存標記設定，`configFileName` 是 `configs/labels.yaml`
- **THEN** 回 `200`，`data.configFileName` 是 `labels.yaml`

#### Scenario: 之後手動改設定仍保留檔名

- **WHEN** 承上，專案負責人改了一個標籤顏色後儲存標記設定，`configFileName` 為 `null`
- **THEN** `data.configFileName` 仍是 `labels.yaml`，`data.config` 是新的設定

#### Scenario: 標記設定少了輸出類型被平台拒絕

- **WHEN** 任務選了兩個輸出類型，專案負責人直接呼叫儲存標記設定，`config.outputs` 只有其中一個
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `config.outputs`，什麼都沒寫入

#### Scenario: 檔名不合規則時不回送檔名

- **WHEN** 專案負責人儲存標記設定，`configFileName` 含控制字元
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `configFileName`、`code` 為 `invalid_characters`，回應本文找不到送出的檔名

#### Scenario: 標記設定的儲存不重設任何值

- **WHEN** 專案負責人儲存標記設定後以原本的三組選擇試算
- **THEN** `data.resets` 是空陣列，三組選擇沒有改變

### Requirement: 一次儲存全有或全無且過時的版本被拒

兩個寫入端點 SHALL 以 body 的 `revision` 比對任務目前的版本，不同時回 `409 TASK_SETTINGS_CONFLICT`；body 超過 2 MiB 回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，不合 schema 回 `422`。任何一個錯誤 MUST 什麼都沒寫入、`revision` 不變；錯誤的 `errors` 只有位置、路徑與代碼，MUST NOT 回送使用者送來的值、欄位名稱、檔名或任務名稱。

來源：規格 03-03 §調整任務設定 第 19 條與註、§卡控機制「任何一次儲存只成功了一半」；Scenario 03-03-S91；api-contract §共用契約；clarification Q9、Q17（C3）。

#### Scenario: 一次儲存是全有或全無

- **WHEN** 專案負責人儲存基本資料，名稱改成合法的新名稱，但輸出類型不屬於所選的大分類
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，再讀一次任務設定時名稱、三組選擇與 `revision` 都是儲存前的值

#### Scenario: 別的頁籤先存了之後再存被拒

- **WHEN** 專案負責人在兩個頁籤讀到同一個 `revision`，第一個頁籤先儲存成功，第二個頁籤以舊的 `revision` 儲存標記設定
- **THEN** 第二次回 `409 TASK_SETTINGS_CONFLICT`，任務設定是第一次儲存的內容

#### Scenario: 格式不對的版本也算過時

- **WHEN** 專案負責人儲存基本資料，`revision` 是 `abc`
- **THEN** 回 `409 TASK_SETTINGS_CONFLICT`，不是 `422`

#### Scenario: 內容太大時不寫入

- **WHEN** 專案負責人儲存標記設定，body 是 2 MiB 加 1 位元組
- **THEN** 回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，錯誤外層是 JSON，任務設定沒有改變

#### Scenario: 未宣告的欄位被拒

- **WHEN** 專案負責人儲存基本資料時多帶一個 `taskType` 欄位
- **THEN** 回 `422`，什麼都沒寫入

### Requirement: 設定分頁以五個區塊的導覽一次顯示一個區塊

設定分頁 SHALL 以導覽依序列出基本資料、標記設定、標記說明、抽樣設定、審核設定，右邊一次只顯示選到的區塊，預設停在基本資料。導覽可用方向鍵移動並切換、`Home` 與 `End` 到頭尾；切換時以 `role="status"` 播報「已切換到〈區塊名稱〉」，焦點留在導覽。寬度小於 768 時導覽在內容上方、可左右捲，頁面沒有橫向溢出。

來源：規格 03-03 §設定分頁的區塊導覽與編輯 第 1–5、9、10 條、Q22；§邊界情況「螢幕寬度 375」；Scenario 03-03-S78、S79、S80、S81、S84。

#### Scenario: 設定分頁列出五個區塊

- **WHEN** 專案負責人切到設定分頁
- **THEN** 導覽依序是基本資料、標記設定、標記說明、抽樣設定、審核設定，右邊只顯示「基本資料」一張卡片

#### Scenario: 一次只顯示一個區塊

- **WHEN** 專案負責人依序點選導覽的五個區塊，最後在「抽樣設定」重新整理
- **THEN** 每次右邊只有被選到的那一張卡片，網址的 `section` 依序是無、`labeling`、`guideline`、`sampling`、`review`、`sampling`，重新整理後停在「抽樣設定」

#### Scenario: 切換區塊會播報

- **WHEN** 專案負責人在設定分頁點選「標記設定」
- **THEN** `role="status"` 的內容是「已切換到標記設定」，焦點在導覽的「標記設定」上

#### Scenario: 導覽可以用鍵盤

- **WHEN** 焦點在導覽的「基本資料」，依序按下方向鍵、`End`、`Home`
- **THEN** 選中的區塊依序是標記設定、審核設定、基本資料，焦點一直在導覽上

#### Scenario: 窄螢幕的導覽改到上方

- **WHEN** 在寬度 375 開啟設定分頁
- **THEN** 導覽在卡片上方、單列橫排，`aria-orientation` 是 `horizontal`，頁面的 `scrollWidth` 等於視窗寬度

### Requirement: 設定分頁的區塊座標寫在網址並安靜整理

設定分頁 SHALL 把目前區塊寫進網址參數 `section`（`labeling`、`guideline`、`sampling`、`review`；基本資料是預設，不寫），切區塊以取代歷史紀錄的方式寫入；不認得的值 SHALL 以取代的方式拿掉並停在基本資料。網址 MUST NOT 承載編輯中的內容、檔名或設定文字。

來源：規格 03-03 §設定分頁的區塊導覽與編輯 第 6、7 條、§網址與畫面狀態同步 第 5、6 條與警示框；§邊界情況「網址帶了一個不認得的區塊名稱」；Scenario 03-03-S82。

#### Scenario: 不認得的區塊名稱退回基本資料

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=settings&section=nope`
- **THEN** 設定分頁停在「基本資料」，網址是 `/task-management/task-detail?task_id=T&tab=settings`，按一次上一頁不會回到帶 `section=nope` 的網址

#### Scenario: 切區塊不留瀏覽歷史

- **WHEN** 專案負責人從概覽切到設定，再依序點「標記設定」「審核設定」，按一次上一頁
- **THEN** 回到概覽

#### Scenario: 編輯內容不進網址

- **WHEN** 專案負責人在「基本資料」編輯狀態把名稱改成 `新名稱-CANARY`，再在「標記設定」的文字區打字
- **THEN** 網址的參數只有 `task_id`、`tab` 與 `section`，找不到 `CANARY`

### Requirement: 一次只編一個區塊且有未儲存變更時先在頁內問

按「編輯」只讓那個區塊進編輯，標題列換成「取消」「儲存」。有未儲存變更而切區塊、切分頁、按「取消」、點麵包屑或關這個工作頁籤時，SHALL 先以頁內對話框「放棄未儲存的變更？」詢問；繼續編輯或 `Esc` 留在原處、網址不變、焦點回到「取消」；放棄變更才照原動作走。重新整理由瀏覽器問；點側欄或切到別的工作頁籤不問，切回時內容還在。

同一個瀏覽器的另一個分頁改用別的帳號登入時，SHALL 不先問就丟掉還沒儲存的編輯與選好的檔案，MUST NOT 以新帳號送出儲存；有東西被丟掉時通知一次，見規格 07-02 §切換頁籤與狀態還原 第 6 條。

來源：規格 03-03 §設定分頁的區塊導覽與編輯 第 11–18、26 條、Q63、Q64、§卡控機制「有未儲存的變更而要切區塊……」三列、§邊界情況「在編輯狀態停留很久之後才按取消」；Scenario 03-03-S87、S88、S89、S90、S448；design D17。

#### Scenario: 有未儲存變更時切區塊會先問

- **WHEN** 專案負責人在「基本資料」編輯狀態改了名稱，點導覽的「抽樣設定」
- **THEN** 出現 `role="alertdialog"` 的「放棄未儲存的變更？」，開啟時焦點在「取消」
- **AND** 選「取消」後仍停在「基本資料」編輯狀態、網址不變；再點一次「抽樣設定」並選「放棄變更」，才切到「抽樣設定」，焦點落在導覽的「抽樣設定」

#### Scenario: 繼續編輯會保住改過的內容

- **WHEN** 承上，確認對話框已出現，按 `Esc`
- **THEN** 對話框關閉，「基本資料」仍在編輯狀態、名稱欄是改過的值，焦點在卡片的「取消」

#### Scenario: 放棄變更回到檢視狀態

- **WHEN** 專案負責人在「標記設定」改過內容後按「取消」，確認對話框出現後選「放棄變更」
- **THEN** 回到檢視狀態、內容是存著的那一份，焦點在「標記設定」的「編輯」

#### Scenario: 按「取消」也要先問

- **WHEN** 專案負責人在「基本資料」編輯狀態改過內容後按「取消」
- **THEN** 出現同一個頁內確認對話框，沒有出現瀏覽器的原生確認

#### Scenario: 沒改過就按取消不問

- **WHEN** 專案負責人按「編輯」後什麼都沒改就按「取消」
- **THEN** 直接回到檢視狀態，沒有對話框

#### Scenario: 停留很久之後按取消一樣先問

- **WHEN** 專案負責人在「基本資料」改過內容、停留 10 分鐘之後按「取消」，選「放棄變更」
- **THEN** 先出現確認對話框，放棄後焦點在「基本資料」的「編輯」

#### Scenario: 有未儲存變更時切分頁先問且焦點落在目的分頁

- **WHEN** 專案負責人在「基本資料」改過內容，點分頁列的「工時紀錄」並選「放棄變更」
- **THEN** 切到工時紀錄、網址沒有 `section`，焦點在分頁列的「工時紀錄」

#### Scenario: 點麵包屑離開也用頁內對話框

- **WHEN** 專案負責人在「基本資料」改過內容，點麵包屑「任務管理」
- **THEN** 出現同一個頁內確認對話框；選「取消」留在原處，選「放棄變更」才前往任務列表

#### Scenario: 重新整理由瀏覽器先問

- **WHEN** 專案負責人在「基本資料」改過內容後重新整理
- **THEN** 瀏覽器出現離開確認；沒有未儲存變更時重新整理不出現

#### Scenario: 點側欄不問且切回時內容還在

- **WHEN** 專案負責人在「基本資料」把名稱改成 `改到一半`，點側欄「儀表板」，再切回這個任務詳情頁籤
- **THEN** 點側欄時沒有任何確認；切回後仍在「基本資料」編輯狀態，名稱欄是 `改到一半`

#### Scenario: 一次只有一個區塊在編輯

- **WHEN** 專案負責人在「基本資料」編輯狀態沒改任何東西，切到「標記設定」
- **THEN** 「基本資料」已回到檢視狀態，「標記設定」是檢視狀態、「編輯」可用

#### Scenario: 換了帳號就丟掉還沒儲存的設定

- **WHEN** A 與 B 都是同一個草稿任務的專案負責人，A 在「基本資料」把任務名稱改成「新名稱」並換上一個檔案，另一個分頁改以 B 登入，A 原本的分頁按「儲存」
- **THEN** 沒有送出儲存；回到檢視狀態，任務名稱與資料集是平台存著的，通知一次「已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。」；再進編輯時沒有那個檔案

#### Scenario: 換了帳號而沒有改過時不通知

- **WHEN** 承上，但 A 停在檢視狀態、沒有改過，切到「抽樣設定」區塊
- **THEN** 照常切換，沒有通知

### Requirement: 儲存的結果在區塊內呈現並以錯誤代碼選文字

按「儲存」時 SHALL 顯示「儲存中…」並不可再按。成功時回到檢視、顯示新內容、通知「基本資料已更新」或「標記設定已更新」，焦點到這個區塊的「編輯」。失敗時依錯誤代碼呈現：一般失敗、內容過時與內容太大留在編輯、內容保留並在卡片下方寫一行 `role="alert"`；任務已不是草稿回到檢視並顯示要手動關的錯誤通知。畫面文字只取自語言檔。

來源：規格 03-03 §調整任務設定 第 11、19 條；clarification Q9、Q15、Q17、P1；ui-design §儲存的狀態。

#### Scenario: 儲存成功回到檢視並通知

- **WHEN** 專案負責人在「基本資料」把名稱改成合法的新名稱後按「儲存」
- **THEN** 回到檢視狀態、任務名稱那一列是新名稱，出現「基本資料已更新」的通知，焦點在「基本資料」的「編輯」，標頭的任務名稱也換成新名稱

#### Scenario: 儲存失敗時內容還在

- **WHEN** 儲存回 `500`
- **THEN** 留在編輯狀態、改過的內容都在，卡片最下方寫「儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。」，「儲存」可再按

#### Scenario: 內容過時時停用儲存直到放棄

- **WHEN** 儲存回 `409 TASK_SETTINGS_CONFLICT`
- **THEN** 留在編輯狀態、內容保留，卡片最下方寫「這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。」，「儲存」不可用

#### Scenario: 途中任務離開草稿

- **WHEN** 儲存回 `409 TASK_NOT_DRAFT`
- **THEN** 回到檢視狀態、改過的內容不保留，出現要手動關閉的錯誤通知「任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。」，「編輯」變成不可用並寫「任務已離開草稿狀態」

#### Scenario: 內容太大時留在編輯

- **WHEN** 儲存回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`
- **THEN** 留在編輯狀態、內容保留，卡片最下方寫「設定內容太大，無法儲存。請縮減內容後再按一次「儲存」。」，「儲存」可再按

#### Scenario: 平台擋下的驗證錯誤顯示在欄位下

- **WHEN** 儲存基本資料回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `name`、`code` 為 `blank`
- **THEN** 留在編輯狀態，名稱欄下方寫「請輸入任務名稱」，名稱欄 `aria-invalid="true"`

#### Scenario: 儲存時失去權限

- **WHEN** 儲存回 `403 PERMISSION_DENIED`
- **THEN** 內容區換成任務詳情的無權限面板，沒有「重試」；切回設定分頁也不會帶回剛才編輯的內容

### Requirement: 改了任務類型的儲存先在影響確認對話框確認

在基本資料改了大分類、輸入類型或輸出類型任一組後按「儲存」，前端檢查通過時 SHALL 先開影響確認：有重設項時標題「儲存會重設抽樣設定」、表頭「設定」「目前」「儲存後」只列會重設的列（目標門檻的列名是「{類型} 目標門檻」，兩欄寫完整的值、不進位，不足兩位小數補到兩位）、按鈕「取消」「儲存並重設」；沒有重設項時標題「儲存會改變標記預覽」、不畫表格、按鈕「取消」「儲存」。只改名稱、欄位用途、對話串或標記設定 MUST NOT 開它。

來源：規格 03-03 §調整任務設定 第 20 條、Q20、Q65；Scenario 03-03-S92；issue #764 核准畫面 4；clarification Q4、Q15、P1。

#### Scenario: 改任務類型後儲存要先確認影響

- **WHEN** 專案負責人在「基本資料」改掉大分類後按「儲存」，試算列出抽樣筆數 30 → 18
- **THEN** 出現 `role="alertdialog"` 的「儲存會重設抽樣設定」，說明是「你改了任務類型或資料集。儲存後，以下設定會改回依新資料集換算的預設值，標記預覽也會跟著改變：」，表格只有一列「每回合抽樣筆數｜每回合 30 筆｜每回合 18 筆」，焦點在「取消」
- **AND** 選「儲存並重設」後才送出儲存，儲存成功回到檢視狀態

#### Scenario: 影響確認選取消回到編輯

- **WHEN** 承上，選「取消」
- **THEN** 沒有送出儲存，仍在「基本資料」編輯狀態、改過的內容都在，焦點在「儲存」

#### Scenario: 沒有值會被重設時照樣問

- **WHEN** 專案負責人改了輸出類型後按「儲存」，試算的 `resets` 是空陣列
- **THEN** 出現標題「儲存會改變標記預覽」、說明「你改了任務類型或資料集。這次沒有抽樣設定需要重設，但標記預覽會跟著改變。」的對話框，沒有表格，按鈕是「取消」「儲存」

#### Scenario: 只改名稱不問

- **WHEN** 專案負責人只改名稱後按「儲存」
- **THEN** 沒有影響確認，直接送出儲存

#### Scenario: 試算之後設定又變了就再問一次

- **WHEN** 專案負責人確認影響後，儲存回 `409 TASK_SETTINGS_RESET_UNCONFIRMED`
- **THEN** 留在編輯狀態、內容保留，重新試算後再出現一次影響確認，列出新的「目前」「儲存後」

#### Scenario: 影響確認列出會重設的目標門檻

- **WHEN** 試算依序列出抽樣筆數 15 → 18、實體辨識的目標門檻 0.798 → 0.8、關係識別的目標門檻 0.9 → 0.75
- **THEN** 表格依序三列：「每回合抽樣筆數｜每回合 15 筆｜每回合 18 筆」「實體辨識 目標門檻｜0.798｜0.80」「關係識別 目標門檻｜0.90｜0.75」，焦點在「取消」

### Requirement: 基本資料的檢視依序六列且必填有紅星

基本資料的檢視 SHALL 依序顯示任務名稱、任務類型、資料集、建立者、建立時間、最近更新時間；任務類型寫「大分類：…；輸入類型：…；輸出類型：…」，名稱取自設定選項；資料集一列只寫合計筆數、沒有檔名，沒有資料集時是 `—`；任務名稱、任務類型、資料集三列標籤旁有紅色 `*` 與讀螢幕文字「必填」。建立者帳號已刪除時寫「已刪除的使用者 #短碼」。

來源：規格 03-03 §基本資料 第 1–3 條、Q21、§資料欄位「資料集」；Scenario 03-03-S93、S94；clarification Q2、Q15；03-03-S93（#1200）。

#### Scenario: 基本資料的檢視只顯示筆數

- **WHEN** 任務的資料集是三個檔案、共 1,698 筆，專案負責人與審核員各查看「基本資料」的檢視狀態
- **THEN** 六列依序是任務名稱、任務類型、資料集、建立者、建立時間、最近更新時間；資料集那一列是合計筆數 1,698，畫面與收到的資料都沒有檔名
- **AND** 沒有資料集的任務，那一列是 `—`

#### Scenario: 必填星號在檢視狀態也要有

- **WHEN** 使用者在「基本資料」的檢視狀態查看任務名稱、任務類型、資料集三個標籤
- **THEN** 三個標籤旁都有紅色 `*`，建立者、建立時間、最近更新時間沒有

#### Scenario: 任務類型寫出三組選擇

- **WHEN** 任務選了一個大分類、一個輸入類型與兩個輸出類型，專案負責人查看「任務類型」那一列
- **THEN** 值依序寫出大分類、輸入類型與兩個輸出類型的名稱，名稱和設定選項回的名稱相同

### Requirement: 標記設定的檢視固定兩列加每個輸出類型一列

標記設定的檢視 SHALL 先有「設定檔」與「標記類型」兩列，之後依現在的輸出類型順序每個一列，列名是輸出類型名稱、值是依設定欄位宣告產生的摘要；摘要不含允許跳過與抽樣欄位，有必填欄位的輸出類型列名旁有紅 `*`。階層標籤以縮排清單一節點一列、中間層也有一列，辨識名稱是以 `›` 串起的完整路徑，沒有任何控制項；平的標籤以逗號串起。空值寫 `—`。

來源：規格 03-03 §標記設定 第 1–13 條、Q19、Q21、Q66；§邊界情況「還沒上傳過標記設定檔」「輸出類型一個都還沒選」「三層的階層」「平的標籤」；Scenario 03-03-S102、S103、S104、S105、S106、S107、S149；`AGENTS.md` Hard Rule 5。

#### Scenario: 標記設定固定兩列加動態列

- **WHEN** 任務選了兩個輸出類型，專案負責人查看「標記設定」的檢視狀態
- **THEN** 第一、二列是「設定檔」「標記類型」，之後恰有兩列，列名依序是兩個輸出類型的名稱

#### Scenario: 標籤是「設定檔」

- **WHEN** 任務存著設定檔檔名 `labels.yaml`，使用者查看「標記設定」第一列
- **THEN** 標籤是「設定檔」，畫面上沒有「設定檔版本」，值是 `labels.yaml`

#### Scenario: 沒上傳設定檔時那一列是空的

- **WHEN** 任務還沒上傳過標記設定檔
- **THEN** 「設定檔」那一列的值是 `—`，讀螢幕讀到「沒有上傳設定檔」，沒有任何版本號

#### Scenario: 階層標籤用縮排清單

- **WHEN** 某個輸出類型的標籤是三層階層「情緒 › 負向 › 悲傷」
- **THEN** 「情緒」「負向」「悲傷」各一列、縮排深度依序加深，「悲傷」那一列的 `aria-label` 是 `情緒 › 負向 › 悲傷`，同一個設定的文字摘要沒有再列一次這些標籤

#### Scenario: 階層清單是純唯讀

- **WHEN** 使用者在上一個情境的階層清單上嘗試點擊與按鍵盤
- **THEN** 清單裡沒有任何按鈕、勾選框或可展開的控制項，點擊後畫面沒有改變

#### Scenario: 平的標籤清單不變

- **WHEN** 某個輸出類型的標籤是平的 `退款`、`物流`
- **THEN** 那一列的摘要以逗號串起兩個標籤

#### Scenario: 一個輸出類型都還沒選

- **WHEN** 任務的輸出類型一個都還沒選
- **THEN** 「標記設定」只有「設定檔」與「標記類型」兩列，「標記類型」的值是 `—`

#### Scenario: 摘要不含允許跳過

- **WHEN** 某個輸出類型的設定開著「允許無法判定」，專案負責人查看它的摘要
- **THEN** 摘要裡沒有「允許無法判定」或任何抽樣相關的欄位

### Requirement: 標記設定的編輯與新增任務標記設定檔同構且只有一個送出入口

標記設定的編輯 SHALL 與新增任務「標記設定檔」同構：設定與預覽並排（寬度不超過 1100 時上下排），下方工具卡有每個已選輸出類型一顆範本鈕與一直都在的上傳入口、寫法切換、文字區與「套用」。文字區邊打邊檢查；「套用」只回填左邊設定、不送出；唯一的送出是標題列的「儲存」；文字區改過沒套用時「儲存」被擋、寫法切換被鎖住並有說明。項目對任務帶回存著的名稱。

來源：規格 03-03 §標記設定 第 14、15、17–29 條、Q26、Q70、Q71；§卡控機制「設定檔文字區有改過但還沒按套用就按儲存」「設定檔文字區的內容有錯」「設定檔文字區的內容少了這個任務選的某個輸出類型」；Scenario 03-03-S108–S113、S147、S152、S153；clarification Q15。

#### Scenario: 設定檔內容邊打邊檢查

- **WHEN** 專案負責人在「標記設定」編輯狀態的文字區打進一段有錯的內容並停手
- **THEN** 文字區下方出現錯誤列，「套用」不可用，左邊的視覺設定維持最後一份有效的設定

#### Scenario: 改成合法就恢復

- **WHEN** 承上，把內容改成合法的
- **THEN** 錯誤列消失，「套用」可用

#### Scenario: 套用只回填不送出

- **WHEN** 專案負責人改了一段合法的設定檔內容後按「套用」
- **THEN** 左邊的視覺設定換成那段內容的結果，畫面顯示「已套用至 Visual，請按儲存送出」，這段期間沒有送出任何儲存請求，任務存著的設定沒有改變

#### Scenario: 沒套用就儲存會被擋

- **WHEN** 專案負責人改了設定檔內容但還沒按「套用」，按標題列的「儲存」
- **THEN** 沒有送出，仍在編輯狀態，顯示「設定內容改過還沒套用，請先按「套用」再按「儲存」。」

#### Scenario: 文字區沒有第二顆儲存

- **WHEN** 專案負責人在「標記設定」編輯狀態查看設定檔工具卡
- **THEN** 工具卡只有「套用」，沒有名為「儲存」的按鈕

#### Scenario: 每種已選輸出類型各有一顆範本按鈕

- **WHEN** 任務選了兩種輸出類型，專案負責人進入「標記設定」編輯狀態
- **THEN** 範本區恰有兩顆「套用預設範本：{輸出類型名稱}」，另有「上傳設定檔（YAML / JSON）」

#### Scenario: 設定檔少了某個輸出類型就不通過

- **WHEN** 任務選了兩個輸出類型，專案負責人在文字區貼上只含其中一個輸出類型的合法內容
- **THEN** 錯誤列顯示錯誤、「套用」不可用；按「儲存」沒有送出，任務存著的設定沒有改變

#### Scenario: 文字區有草稿時鎖住格式切換

- **WHEN** 專案負責人在文字區改了內容還沒套用，嘗試切換成另一種寫法
- **THEN** 兩顆寫法按鈕 `aria-disabled="true"`，下方寫「設定內容改過還沒套用，先按「套用」才能切換寫法。」，文字區的內容與寫法都沒有改變

#### Scenario: 項目對任務有名稱設定卡

- **WHEN** 任務的輸入類型是項目對、存著兩個名稱，專案負責人進入「標記設定」編輯狀態
- **THEN** 出現「項目對名稱」設定卡，兩個欄位是存著的兩個名稱

#### Scenario: 上傳設定檔後提示先套用再儲存

- **WHEN** 專案負責人上傳一份合法的設定檔
- **THEN** 文字區換成檔案內容，畫面顯示「設定檔已載入，請先按「套用」，再按「儲存」。」，左邊的視覺設定還沒有改變

#### Scenario: 寬度 768 時設定與預覽上下排

- **WHEN** 在寬度 768 進入「標記設定」編輯狀態
- **THEN** 設定在上、預覽在下，工具卡在最下，頁面沒有橫向溢出

### Requirement: 標記預覽用第一筆真實資料且不取輸出欄位

標記設定編輯的標記預覽 SHALL 用資料集第一筆、用途是輸入的內容；背景只在輸出類型需要時另外呈現，MUST NOT 出現任何用途是輸出或受保護的欄位名稱或值。沒有資料集、沒有檢視權限或讀不到時 SHALL 用範例文本並說明原因：序列標註、實體辨識與整合預覽是「台積電董事長魏哲家今天出席台北產業論壇」，通用輸入區塊與單獨的關係識別是「這是一段範例文本，請依目前設定完成標記。」，自由文字是「這是一段範例文字，用於預覽自由文字作答介面。」。項目對的這幾種（自由文字以外）SHALL 畫兩塊，小標是兩個項目名稱。

來源：規格 03-03 §標記設定 第 15、17 條、§卡控機制「標記預覽或清單標題摘要要取用用途是輸出的欄位」；Scenario 03-03-S115；`AGENTS.md` Hard Rule 6；clarification Q1、§移出本次的驗收標準 S115；規格 03-02 §項目對的位置怎麼記 第 7 條；clarification（pair-segment-positions）Q1、Q9；規格 03-03 §標記設定 第 16 條；規格 05-03 §誰讀得到什麼；03-03-S114、S115（#1200）。

#### Scenario: 預覽不取 Output 欄位

- **WHEN** `text` 是輸入、`channel` 是背景、`answer_gold` 是輸出，第一筆的三欄各有不同的字，專案負責人進入「標記設定」編輯狀態，任務分別選單一標籤與會顯示背景的自由文字
- **THEN** 預覽的原始文字是第一筆的 `text`；背景只在自由文字時出現；畫面與收到的預覽資料都找不到 `answer_gold` 的值

#### Scenario: 對話串的標記預覽一則一列

- **WHEN** 對話串任務已存著文字、發言者與發言編號的對應，第一筆有三則發言，專案負責人進入「標記設定」編輯狀態
- **THEN** 預覽有三列，每列有發言編號、發言者與文字，沒有 `[object Object]` 或原始 JSON

#### Scenario: 沒有資料集時用範例文本

- **WHEN** 分別是沒有資料集的草稿、專案負責人不能檢視資料集、讀取失敗
- **THEN** 都用範例文本，依序寫「這個任務還沒有資料集，先用範例文本預覽。」「你沒有查看資料集的權限。」「讀不到資料集的第一筆，先用範例文本預覽。」加「重試」；標記設定都照常能改、能存

#### Scenario: 序列標註的範例文本

- **WHEN** 沒有資料集的單一項目任務選了序列標註，專案負責人進入「標記設定」編輯狀態
- **THEN** 預覽的原文是「台積電董事長魏哲家今天出席台北產業論壇」，只有一塊，沒有小標

#### Scenario: 項目對任務的預覽畫兩塊

- **WHEN** 沒有資料集的項目對任務存著的兩個名稱是「問句」與「答句」，選了實體辨識與關係識別，專案負責人進入「標記設定」編輯狀態
- **THEN** 整合預覽有兩塊文字，都是「台積電董事長魏哲家今天出席台北產業論壇」，小標依序是「問句」與「答句」，沒有錯誤清單
- **AND** 在第二塊圈「台積電」並點一個實體類型後，清單多一列，寫出「答句」與 `(0, 3)`

#### Scenario: 標記員到不了標記設定

- **WHEN** 任務的標記員直接開任務詳情的網址，或直接讀那個任務的設定
- **THEN** 前者被帶回任務列表，後者是 403，回應裡沒有任務名稱、欄位名稱或設定內容

### Requirement: 設定分頁不提供成員異動

設定分頁 MUST NOT 有加入、移除成員或改任務角色的入口；成員異動只在成員管理分頁。

來源：規格 03-03 §調整任務設定 第 23 條、Q27、§卡控機制「設定分頁要異動成員」；Scenario 03-03-S146。

#### Scenario: 設定分頁不動成員

- **WHEN** 專案負責人在設定分頁逐一切過五個區塊，並進入基本資料與標記設定的編輯狀態
- **THEN** 找不到任何「成員」「加入」「邀請」「移除成員」或任務角色的控制項

### Requirement: 設定分頁的載入中與載入失敗

第一次切到設定分頁、讀取還沒回來時 SHALL 顯示導覽與卡片的骨架並播報一次「載入中」；設定或設定選項讀取失敗（不是失去權限）時，只有設定分頁的內容區寫「這個分頁載入失敗」「其他分頁仍然可以使用。重試會重新載入整個頁面。」與「重試」，標頭與分頁列留著。讀取遇到失去權限時交給任務詳情的無權限或找不到處理。

來源：規格 03-03 §載入中、空的與載入失敗 第 1、4、5 條、Q5；Scenario 03-03-S49；clarification（#763 移交 S49）。

#### Scenario: 載入失敗顯示重試

- **WHEN** 讀取任務設定回 `500`，專案負責人在設定分頁
- **THEN** 設定分頁的內容區有「這個分頁載入失敗」「其他分頁仍然可以使用。重試會重新載入整個頁面。」與「重試」，沒有導覽、空狀態或「尚無資料」，標頭與分頁列都在
- **AND** 下一次讀取會成功時按「重試」，設定分頁顯示「基本資料」，瀏覽器沒有重新整理

#### Scenario: 設定讀取失敗不影響其他分頁

- **WHEN** 承上，設定分頁顯示錯誤時切到概覽
- **THEN** 概覽正常顯示

#### Scenario: 設定分頁載入中顯示骨架

- **WHEN** 第一次切到設定分頁，讀取任務設定還沒回來
- **THEN** 內容區有骨架與一個內容為「載入中」的 `role="status"`，沒有「尚無資料」或任何設定值

#### Scenario: 讀取設定時失去權限

- **WHEN** 已經顯示過任務的頁籤切到設定分頁時，讀取任務設定回 `403 PERMISSION_DENIED`
- **THEN** 內容區換成任務詳情的無權限面板，沒有設定分頁的「重試」

### Requirement: 五個區塊的編輯入口依角色、對應的權限與任務狀態呈現

基本資料、標記設定、抽樣設定的「編輯」SHALL 依「可編輯任務設定」；審核設定的「編輯」SHALL 依「可管理任務成員」；標記說明的「編輯」依「可編輯任務設定」。角色含專案負責人、對應的旗標為真、任務是草稿時可用；任務不是草稿時看得到但不可用（`aria-disabled`），左邊寫「任務已離開草稿狀態」，唯一的例外是標記說明在等待 IAA 確認時仍可用；只有審核員時不出現，寫「只有專案負責人能編輯」；對應旗標為假的專案負責人不出現，寫「你沒有編輯任務設定的權限」。五個區塊都 MUST NOT 再顯示「這個區塊尚未開放」。

來源：規格 03-03 §誰能編輯、什麼時候能編輯 表、第 11 條、Q9、Q28、§卡控機制「審核員要編輯設定分頁的任何區塊」「專案負責人在任務已離開草稿之後要編輯」、§邊界情況「審核員直連設定分頁」；Scenario 03-03-S53、S85、S86、S156；ui-design §「編輯」入口；clarification Q6、Q10（task-settings-edit）、本 change clarification Q3、Q4、Q11。

#### Scenario: 審核員直連設定分頁正常進入

- **WHEN** 只有審核員角色的人用 `tab=settings&section=labeling` 的網址進入任務詳情
- **THEN** 停在設定分頁的「標記設定」，檢視內容都在，畫面上沒有任何「編輯」「儲存」「取消」按鈕或可輸入的欄位

#### Scenario: 審核員的設定分頁沒有編輯入口

- **WHEN** 只有審核員角色的人開啟設定分頁並逐一切過五個區塊
- **THEN** 每個區塊都沒有「編輯」，標題列寫「只有專案負責人能編輯」；五個區塊的檢視內容都看得到：標記說明有「提供給標記員」與「提供給審核員」兩區、抽樣設定有每回合抽樣筆數、每個輸出類型一列的指標、最少標記者數、資料隔離狀態與隔離異動、審核設定有兩列；用 `Tab` 走不到任何編輯控制

#### Scenario: 離開草稿之後編輯不可用但看得到

- **WHEN** 任務的狀態是正式標記中，專案負責人開啟設定分頁
- **THEN** 基本資料的「編輯」看得到、`aria-disabled="true"`、仍在 `Tab` 順序裡，左邊寫「任務已離開草稿狀態」並以 `aria-describedby` 綁到「編輯」；按下去不進編輯狀態；標記說明的「編輯」也是同樣的停用

#### Scenario: 等待 IAA 確認時只有標記說明能編輯

- **WHEN** 任務的狀態是等待 IAA 確認，專案負責人開啟設定分頁並逐一切過五個區塊
- **THEN** 只有「標記說明」的「編輯」可用；基本資料、標記設定、抽樣設定、審核設定四個區塊的「編輯」看得到但不可用，旁邊寫「任務已離開草稿狀態」

#### Scenario: 編輯任務設定那一格被關掉時不出現編輯

- **WHEN** 草稿任務的專案負責人的「編輯任務設定」那一格被關掉、「管理任務成員與任務角色」開著，他開啟設定分頁
- **THEN** 基本資料、標記設定、標記說明與抽樣設定都沒有「編輯」，標題列寫「你沒有編輯任務設定的權限」；審核設定的「編輯」可用

#### Scenario: 管理成員那一格被關掉時審核設定不出現編輯

- **WHEN** 草稿任務的專案負責人只有「管理任務成員與任務角色」那一格被關掉，他切到審核設定
- **THEN** 審核設定沒有「編輯」，標題列寫「你沒有編輯任務設定的權限」

#### Scenario: 五個區塊都開放

- **WHEN** 草稿任務的專案負責人逐一切過五個區塊
- **THEN** 五個區塊的「編輯」都可用，畫面上找不到「這個區塊尚未開放」

### Requirement: 標記說明的檢視分兩個角色

標記說明的檢視 SHALL 分成「提供給標記員」與「提供給審核員」兩區，各有三列：說明內容狀態（「說明與附件都有」「已填寫說明」「已上傳附件」「尚無說明」）、附件清單（檔名以逗號分隔、每個是開啟的連結；沒有時「無附件」）、說明內容摘要（前 80 個字，超過加「…」；沒有時「尚無說明內容」）；兩區之外一列共用的「開始標記前強制顯示」（「已啟用」或「未啟用」）。

來源：規格 03-03 §標記說明 第 1–4 條；規格 03-02 §標記說明 第 1–4 條；Scenario 03-03-S116、03-02-S200；ui-design §文案「標記說明」。

#### Scenario: 標記說明分兩個角色

- **WHEN** 使用者在「標記說明」的檢視狀態
- **THEN** 分成「提供給標記員」與「提供給審核員」兩區，各有說明內容狀態、附件清單與說明內容摘要三列，兩區之外有一列「開始標記前強制顯示」

#### Scenario: 標記說明存進任務

- **WHEN** 建立者在新增任務「標記說明」的標記員那一組填了「先讀完整句」並上傳 `guide.pdf`，審核員那一組空著，建立成功後到任務詳情的標記說明查看
- **THEN** 「提供給標記員」的說明內容狀態是「說明與附件都有」、附件清單是 `guide.pdf`、摘要是「先讀完整句」；「提供給審核員」是「尚無說明」「無附件」「尚無說明內容」
- **AND** 點 `guide.pdf` 下載到的檔案位元組與上傳的相同

#### Scenario: 摘要超過 80 個字

- **WHEN** 標記員說明是 100 個字
- **THEN** 摘要是前 80 個字加「…」

### Requirement: 儲存標記說明只在指引內容改變時新增版本

儲存標記說明 SHALL 以 multipart 收一段 `payload`（`revision`、兩組說明文字、兩組要保留的目前附件序號、`forceGuideline`）與兩組新附件，回 `200` 與儲存後的設定及新的 `revision`。兩組文字或附件真的改變時 SHALL 新增一個指引版本（版本號加一，舊版本保留）；只改強制顯示時版本號不變；完全沒變時不寫入、`revision` 不變；只改一組時另一組 MUST 原樣保留。強制顯示與存著的不同而任務不是草稿時 SHALL 回 `409 TASK_NOT_DRAFT`。

來源：規格 03-03 §標記說明 第 5–12 條、§誰能編輯 第 11 條、Q28；Scenario 03-03-S117、S118、S119、S157；api-contract §updateTaskGuideline。

#### Scenario: 兩個角色的說明各自維護

- **WHEN** 指引版本 2 的審核員那一組有說明「審核判準」與一個附件，專案負責人只改標記員說明並新增一個標記員附件，`keptReviewerAttachments` 是 `[0]`
- **THEN** 回 `200`，`data.guideline.versionNo` 是 3，`data.guideline.reviewer` 的文字仍是「審核判準」、附件仍是原本那一個

#### Scenario: 改了指引內容就跳版本

- **WHEN** 任務的指引版本是 2，專案負責人改掉標記員說明文字並成功儲存
- **THEN** `data.guideline.versionNo` 是 3；以版本 2 下載標記員那一組原本的附件仍回 `200` 與原本的位元組

#### Scenario: 只改強制顯示不跳版本

- **WHEN** 任務的指引版本是 2，專案負責人只把 `forceGuideline` 從 `false` 改成 `true` 並儲存
- **THEN** 回 `200`，`data.guideline.versionNo` 還是 2，`data.guideline.forceGuideline` 是 `true`

#### Scenario: 完全沒變不寫入

- **WHEN** 專案負責人把讀到的標記說明原樣送回儲存
- **THEN** 回 `200`，`data.revision` 與 `data.guideline.versionNo` 都和儲存前相同

#### Scenario: 等待階段改不了強制顯示

- **WHEN** 任務在等待 IAA 確認，專案負責人送出 `forceGuideline` 與存著的不同的儲存標記說明
- **THEN** 回 `409 TASK_NOT_DRAFT`，說明文字、強制顯示與指引版本都沒變

### Requirement: 儲存標記說明的檢查失敗時什麼都不寫且不帶檔名

儲存標記說明的檢查失敗 SHALL 回 `400 TASK_SETTINGS_INVALID`：文字超過 10,000 字 `too_long`、保留的序號不在目前版本 `unknown_attachment` 或重複 `duplicate`、保留加新增超過 10 個 `too_many_attachments`、格式或內容不符 `unsupported_format`、超過 20 MB `too_large`；路徑只到欄位與序號，MUST NOT 帶檔名。整體超過上限回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，未宣告的段落回 `422`。任何錯誤 MUST 什麼都沒寫入，新附件不留在儲存裡。

來源：規格 03-03 §標記說明 第 5–8 條、§設定分頁的區塊導覽與編輯 第 21 條；規格 03-02 §標記說明 第 5–8 條；api-contract §updateTaskGuideline。

#### Scenario: 說明太長

- **WHEN** 專案負責人送出 10,001 字的審核員說明
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewerGuidelineText`、`code` 為 `too_long`，指引版本沒變

#### Scenario: 被拒的附件不帶檔名

- **WHEN** 專案負責人上傳一個副檔名是 `.pdf` 但內容不是 PDF、檔名是 `secret-CANARY.pdf` 的標記員附件
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `annotatorAttachments.0`、`code` 為 `unsupported_format`，回應本文找不到 `secret-CANARY`，儲存裡沒有留下這個檔案

#### Scenario: 保留了不存在的附件

- **WHEN** 目前標記員那一組只有一個附件，專案負責人送出 `keptAnnotatorAttachments: [0, 3]`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `keptAnnotatorAttachments.1`、`code` 為 `unknown_attachment`

#### Scenario: 附件超過 10 個

- **WHEN** 標記員那一組保留 8 個再新增 3 個
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`code` 為 `too_many_attachments`

#### Scenario: 多帶一段未宣告的段落

- **WHEN** 專案負責人的 multipart 多帶一段 `extra`
- **THEN** 回 `422`，回應本文沒有段名

### Requirement: 指引附件只以版本、組別與序號下載

下載指引附件 SHALL 對專案負責人與審核員回 `200` 與附件本身（不是 JSON），標頭帶存著的 `Content-Type`、`Content-Disposition: attachment` 與原檔名、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。版本不是這個任務的、組別不是 `annotator` 或 `reviewer`、序號超出或格式不對，以及檔案不在儲存裡，SHALL 一律回 `404 NOT_FOUND`。它 MUST NOT 接受物件鍵或檔案路徑。儲存本身故障是 `500 INTERNAL_ERROR`。

來源：規格 03-03 §標記說明 第 2 條；`AGENTS.md` Hard Rule 6；api-contract §getTaskGuidelineAttachment；issue #1280 規劃時的決定。

#### Scenario: 審核員下載審核員那一組的附件

- **WHEN** 審核員下載目前版本 `reviewer` 那一組的第 0 個附件
- **THEN** 回 `200`，本文是上傳時的位元組，`Content-Disposition` 是 `attachment` 並帶原檔名，`X-Content-Type-Options` 是 `nosniff`

#### Scenario: 不存在的版本、組別或序號

- **WHEN** 專案負責人分別以 `versionNo=99`、`versionNo=abc`、`group=leader`、`index=7` 下載
- **THEN** 四次都回 `404 NOT_FOUND`，回應本文除 `traceId` 與 `timestamp` 外相同

#### Scenario: 拿別的任務的版本下載不到

- **WHEN** 專案負責人以任務 T 的路徑帶任務 U 才有的版本號下載
- **THEN** 回 `404 NOT_FOUND`

#### Scenario: 附件不在儲存裡

- **WHEN** 附件的紀錄還在而檔案已經不在儲存裡，專案負責人下載它；另一次儲存讀不到磁碟
- **THEN** 前者是 `404 NOT_FOUND`，和不存在的序號除 `traceId` 與 `timestamp` 外相同，紀錄檔有一行、沒有檔名；後者是 `500 INTERNAL_ERROR`

### Requirement: 標記說明的編輯

標記說明的編輯 SHALL 有兩組說明文字與附件（與新增任務「標記說明」同樣的欄位、上限與被拒說明；「再建立任務」改成「再儲存」），附件列可以是已存的附件或這次加的檔案，都可移除；以及「開始標記前強制顯示」開關。任務在等待 IAA 確認時，開關 SHALL 停用，下方寫「只能在草稿狀態修改：標記開始之後再改，會改變已經在作答的人看到說明的前提。」並以 `aria-describedby` 綁到開關；四個內容欄位照常可改。儲存成功後通知「標記說明已更新」、回到檢視、焦點到「編輯」。

來源：規格 03-03 §標記說明 第 5–12 條、§設定分頁的區塊導覽與編輯 第 21 條、§誰能編輯 第 11 條、Q28；Scenario 03-03-S117、S156、S157、S242；ui-design §元件樹 `GuidelineEditor`、§文案「標記說明」、E2；clarification Q11。

#### Scenario: 只改標記員那邊

- **WHEN** 專案負責人在標記說明編輯狀態只改標記員那邊的說明、加一個附件並儲存
- **THEN** 顯示「標記說明已更新」，檢視的「提供給審核員」與儲存前相同

#### Scenario: 等待 IAA 確認時標記說明可以編輯

- **WHEN** 任務在等待 IAA 確認，專案負責人按標記說明的「編輯」，改標記員說明文字並儲存
- **THEN** 進入編輯狀態，儲存成功，檢視顯示新的摘要

#### Scenario: 等待階段改不了強制顯示

- **WHEN** 任務在等待 IAA 確認，專案負責人在標記說明編輯狀態嘗試切換「開始標記前強制顯示」
- **THEN** 開關是停用的，點了值不變

#### Scenario: 強制顯示的開關在等待 IAA 確認時有說明

- **WHEN** 任務在等待 IAA 確認，專案負責人開啟標記說明的編輯狀態
- **THEN** 「開始標記前強制顯示」開關停用，下方寫「只能在草稿狀態修改：標記開始之後再改，會改變已經在作答的人看到說明的前提。」，開關的 `aria-describedby` 指向那一行

#### Scenario: 說明過長在欄下說明

- **WHEN** 專案負責人在標記員說明貼上 10,001 個字並按「儲存」
- **THEN** 欄下顯示「說明最多 10000 字，目前 10001 字，請刪減後再儲存。」，沒有送出儲存

#### Scenario: 被拒的附件不加入

- **WHEN** 專案負責人選了一個 `.exe` 檔
- **THEN** 那個檔不在附件列，上傳區下方一行說明與新增任務「標記說明」同一句

### Requirement: 抽樣設定的檢視

抽樣設定的檢視 SHALL 依序顯示：每回合抽樣筆數（「每回合 {n} 筆」；草稿是存著的值，離開草稿後是最新回合實際抽出的筆數，沒有回合時仍是存著的值）、每個輸出類型一列的指標清單、最少標記者數、資料隔離狀態（「已隔離」「未隔離」）、隔離異動（「最後異動：{操作者} · {時間}」與「{前值} → {後值}」；沒有紀錄時「尚無異動」）。顯示的抽樣筆數小於 5 時旁邊多一句小樣本忠告「樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。」，MUST NOT 擋任何操作。最少標記者數是 1 時，數字下方 SHALL 有一句「只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。」，用一般的說明文字。MUST NOT 有試標回合、目前判定、「已用試標 / 可進正式」這三列。

來源：規格 03-03 §抽樣設定 第 1–7、22、23 條、§資料隔離 第 9–12 條、§邊界情況「每回合抽樣筆數只有 3」；規格 03-02 §啟動設定 第 1–8 條；§邊界情況「任務已經跑過兩個回合又回頭看抽樣設定」；Scenario 03-03-S121、S122、S123、S124、S133、S450、03-02-S188；規格 03-03 Q124；ui-design §文案「抽樣設定」、E1、W11；clarification Q2、Q8。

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

- **WHEN** 建立者在新增任務「啟動設定」把每回合抽樣筆數設成 7、關掉資料隔離，建立成功後到任務詳情的抽樣設定查看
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

#### Scenario: 檢視時存著 1 才有說明

- **WHEN** 任務的最少標記者數分三種：(1) 新任務，沒有改過；(2) 存成 1，使用者是專案負責人；(3) 存成 1，使用者是只有審核員角色的人；分別以中文與英文查看「抽樣設定」的檢視狀態
- **THEN** (1) 是 2，沒有說明；(2) 與 (3) 是 1，數字下方是「只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。」，英文是 `With only 1 annotator, agreement between annotators (IAA) can't be computed.`；輸出類型只有自由文字時也一樣

### Requirement: 儲存抽樣設定的檢查全有或全無

儲存抽樣設定 SHALL 以 `revision`、`samplingValue`、`minAnnotators`、`isolationEnabled`、`confirmIsolationOff`（預設 `false`）與必填的 `agreementThresholds` 一次寫入，回 `200` 與儲存後的設定及新的 `revision`。`samplingValue` 至少 1 而且小於資料集總筆數，否則 `400` `out_of_range`；`minAnnotators` 至少 1，否則 `400` `below_minimum`；兩個都錯時兩項都列，目標門檻的問題接在後面；兩者只收整數，否則 `422`。任何錯誤 MUST 什麼都沒寫入。儲存 SHALL 清掉 `resetSettings` 裡的 `samplingValue` 與每個目標門檻的重設標示。

來源：規格 03-03 §抽樣設定 第 8–18、22 條、§卡控機制「每回合抽樣筆數小於 1 或大於等於資料集總筆數」「最少標記者數沒有填、小於 1 或不是整數」；Scenario 03-03-S91、S129、S130；api-contract §updateTaskSampling。

#### Scenario: 一次儲存是全有或全無

- **WHEN** 專案負責人儲存抽樣設定，`samplingValue` 從 10 改成 20（合法），`minAnnotators` 是 0
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `minAnnotators`、`code` 為 `below_minimum`；再讀一次任務設定，`samplingValue` 仍是 10、`revision` 沒變

- **WHEN** 專案負責人儲存抽樣設定，`samplingValue` 從 10 改成 20（合法），實體辨識的目標門檻是 `1.5`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `agreementThresholds.0.targetThreshold`、`code` 為 `threshold_out_of_range`；再讀一次任務設定，`samplingValue` 仍是 10、目標門檻與 `revision` 都沒變

#### Scenario: 抽樣筆數的範圍會擋

- **WHEN** 資料集總筆數是 100，專案負責人以 `samplingValue: 100` 儲存，另一次以 `samplingValue: 0` 儲存
- **THEN** 兩次都回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `samplingValue`、`code` 為 `out_of_range`，回應本文找不到送出的數字

#### Scenario: 最少標記者數的下限會擋

- **WHEN** 最少標記者數存著 2，專案負責人分別以 `minAnnotators` 是 0、-1、1 儲存
- **THEN** 前兩次回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `minAnnotators`、`code` 為 `below_minimum`，存著的值仍是 2；第三次回 `200`，存著的值是 1

#### Scenario: 抽樣筆數只收整數

- **WHEN** 專案負責人以 `samplingValue: "5"` 儲存，另一次以 `5.0` 儲存
- **THEN** 兩次都回 `422`

#### Scenario: 過時的版本被拒

- **WHEN** 專案負責人以舊的 `revision` 儲存抽樣設定
- **THEN** 回 `409 TASK_SETTINGS_CONFLICT`，什麼都沒寫入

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

### Requirement: 抽樣設定的編輯

抽樣設定的編輯 SHALL 並排「每回合抽樣筆數」與「最少標記者數」兩個可直接鍵入的數字欄，接著是逐輸出類型的指標與目標門檻，最後是資料隔離開關。抽樣筆數的規則放在標籤旁的說明氣泡，欄下 MUST NOT 有常駐提示；這個欄位只收固定筆數，MUST NOT 有百分比的切換。按「儲存」才檢查：抽樣筆數不是 1 以上的整數時欄下「每回合抽樣筆數要是 1 以上的整數。」、最少標記者數不是 1 以上的整數時欄下「最少標記者數需 >= 1。」（英文 `Minimum annotators must be >= 1.`），焦點移到第一個錯誤。抽樣筆數的上限由平台檢查，擋下時欄下「每回合抽樣筆數超出可抽樣的範圍，請調低後再儲存。」。最少標記者數的值是 1 時，不等儲存，欄下 SHALL 有「只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。」；改成別的值就收起，MUST NOT 用錯誤的樣式或擋儲存。儲存成功通知「抽樣設定已更新」。

來源：規格 03-03 §抽樣設定 第 8–18、22、23 條、§設定分頁的區塊導覽與編輯 第 21 條；Scenario 03-03-S129、S130、S131、S132、S158、S449；規格 03-03 Q124；ui-design §文案「抽樣設定」、E2；clarification Q11；說明氣泡與錯誤的字面：維護者 2026-12-22 裁定（issue #1119）。

#### Scenario: 數字欄位可以直接鍵入

- **WHEN** 專案負責人在「抽樣設定」編輯狀態查看數字欄位
- **THEN** 每回合抽樣筆數與最少標記者數都可以直接鍵入數字，不必靠上下箭頭

#### Scenario: 抽樣筆數的規則放在說明氣泡

- **WHEN** 專案負責人查看「每回合抽樣筆數」的標籤旁
- **THEN** 有一個說明氣泡的觸發點，內容是「每回合抽樣筆數要是 1 以上、小於資料集總筆數的整數。試標只抽資料集的一部分。」，英文介面是 `Enter a whole number that is at least 1 and less than the dataset total. A dry run samples only part of the dataset.`；輸入框下方沒有常駐的提示文字

#### Scenario: 抽樣筆數只有固定筆數一種模式

- **WHEN** 專案負責人在「抽樣設定」編輯狀態找切換成百分比的入口
- **THEN** 沒有

#### Scenario: 抽樣筆數的範圍在畫面上擋下

- **WHEN** 專案負責人把每回合抽樣筆數填成 0 並按「儲存」
- **THEN** 欄下顯示「每回合抽樣筆數要是 1 以上的整數。」，焦點移到那一欄，沒有送出儲存

#### Scenario: 抽樣筆數等於總筆數時由平台擋下

- **WHEN** 資料集總筆數是 100，專案負責人把每回合抽樣筆數填成 100 並按「儲存」
- **THEN** 送出後平台回 `400`，欄下顯示「每回合抽樣筆數超出可抽樣的範圍，請調低後再儲存。」，焦點移到那一欄，仍在編輯狀態，存著的筆數沒變

#### Scenario: 說明氣泡在手機寬度不超出畫面

- **WHEN** 視窗寬 390px，專案負責人分別以中文與英文介面打開抽樣筆數的說明氣泡
- **THEN** 氣泡的左緣不小於 0、右緣不大於 390，文字沒有被切掉，頁面不能左右捲

#### Scenario: 最少標記者數的下限在畫面上擋下

- **WHEN** 最少標記者數原本是 2，專案負責人分別以中文與英文介面填成 (1) 空白、(2) 0、(3) 1.5、(4) 1，並按「儲存」
- **THEN** (1) 到 (3) 沒有送出儲存，存著的值仍是 2，欄下是「最少標記者數需 >= 1。」與 `Minimum annotators must be >= 1.`，沒有只有 1 位標記員的說明；(4) 儲存成功，檢視狀態是 1

#### Scenario: 編輯時填 1 出現說明

- **WHEN** 草稿任務的專案負責人在編輯狀態，還沒按「儲存」；分兩種：(1) 由 2 改成 1；(2) 由 1 改成 2；各以中文與英文
- **THEN** (1) 欄下出現「只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。」，英文是 `With only 1 annotator, agreement between annotators (IAA) can't be computed.`，輸入框沒有錯誤的樣式，只聽文字的人聽得到這一句；(2) 那一句收起

### Requirement: 在抽樣設定關掉資料隔離先在畫面上確認

把資料隔離從開切到關時，開關 SHALL 先維持開啟並立刻開確認視窗（標題「關掉資料隔離？」、`role="alertdialog"`、焦點在「取消」、點遮罩不關）：「取消」或 `Esc` 開關恢復開啟、焦點回到開關；「關掉隔離」開關變關、下方顯示風險說明，儲存時帶上確認。從關切回開不問。

來源：規格 03-03 §資料隔離 第 7、8 條、§卡控機制「關掉資料隔離」「重新開啟資料隔離」；Scenario 03-03-S134；核准畫面 9；ui-design §關掉資料隔離、W5；clarification Q8、Q11。

#### Scenario: 關掉資料隔離要先警示

- **WHEN** 專案負責人在「抽樣設定」編輯狀態關掉資料隔離，在確認視窗按「取消」
- **THEN** 確認視窗標題是「關掉資料隔離？」、內文寫出影響無法復原與會寫進異動紀錄；取消後開關恢復成開啟，焦點回到開關

#### Scenario: 確認關掉之後儲存

- **WHEN** 承上再關一次並按「關掉隔離」，接著按「儲存」
- **THEN** 開關是關、下方有「關掉後，試標與正式標記的資料與結果可能混用，這個影響無法復原。」；儲存請求帶 `confirmIsolationOff: true`，顯示「抽樣設定已更新」

#### Scenario: 重新打開不需確認

- **WHEN** 資料隔離是關，專案負責人在編輯狀態把它打開
- **THEN** 沒有出現確認視窗，開關直接變開

### Requirement: 基本資料重設的抽樣筆數標到下一次儲存抽樣設定

基本資料的儲存因三組選擇改變而重設抽樣筆數時，系統 SHALL 記下「抽樣筆數已被重設」，讀取任務設定的 `resetSettings` 含 `samplingValue`；抽樣設定的檢視與編輯在抽樣筆數旁 SHALL 顯示「已重設為預設值」，重新整理或換別人看都在，直到下一次成功儲存抽樣設定才消失。

來源：規格 03-03 §抽樣設定 第 16 條、§調整任務設定 第 24 條；核准畫面 5；api-contract §getTaskSettingsDetail `resetSettings`、§updateTaskSampling；system-design SD-1；clarification Q8。

#### Scenario: 重設之後標示已重設

- **WHEN** 專案負責人改了大分類並確認重設後儲存基本資料，審核員接著讀取任務設定並切到抽樣設定
- **THEN** `data.resetSettings` 是 `["samplingValue"]`；審核員看到抽樣筆數旁有「已重設為預設值」

#### Scenario: 儲存抽樣設定後標示消失

- **WHEN** 承上，專案負責人不改任何值，按抽樣設定的「編輯」再按「儲存」
- **THEN** 回應的 `data.resetSettings` 是空陣列，「已重設為預設值」不在畫面上

### Requirement: 審核設定的檢視只有兩列

審核設定 SHALL 是設定分頁導覽的第五個區塊；檢視只有「審核員」（「已勾選 {n} 人」，0 時「未勾選審核員」）與「仲裁者」（「仲裁者 {n} 人」，0 時「未指定仲裁者」）兩列；檢視與編輯都 MUST NOT 出現每筆資料審核員數、審核指派方式、一致即定案、第三人仲裁四個欄位。

來源：規格 03-03 §審核設定 第 1–4 條、§邊界情況「一個審核員都還沒勾」「勾了審核員但沒指定仲裁者」；Scenario 03-03-S135、S136、S145、S150；ui-design §文案「審核設定」。

#### Scenario: 審核設定是最後一個區塊

- **WHEN** 使用者在設定分頁查看導覽順序
- **THEN** 「審核設定」排在「抽樣設定」之後，是第五個

#### Scenario: 審核設定的檢視只有兩列

- **WHEN** 使用者在「審核設定」的檢視狀態
- **THEN** 只有「審核員」與「仲裁者」兩列

#### Scenario: 一個審核員都沒勾的摘要值

- **WHEN** 任務一個審核員都還沒勾
- **THEN** 審核員那一列顯示「未勾選審核員」，仲裁者那一列顯示「未指定仲裁者」

#### Scenario: 原本的四個審核欄位不再出現

- **WHEN** 專案負責人在「審核設定」查看檢視與編輯狀態
- **THEN** 都沒有每筆資料審核員數、審核指派方式、一致即定案、第三人仲裁這四個欄位

### Requirement: 審核名冊的人選只有啟用中的審核員

`GET /api/v1/tasks/{taskId}/task-review-roster` SHALL 回這個任務每一位啟用中的審核員（名冊上的依名冊順序在前，其餘依加入時間、識別碼），每位恰有 `membershipId`、`name`、`deletedCode`、`selected`、`arbiter`（`selected` 為假時 `arbiter` 一定為假），以及與讀取任務設定相同的 `revision`；MUST NOT 回 Email。它看「管理任務成員與任務角色」那一格，任務在任何狀態都讀得到。

來源：規格 03-03 §審核設定 第 5–7 條；Scenario 03-03-S142；api-contract §getTaskReviewRoster；clarification Q3、Q11。

#### Scenario: 停用與標記員不在人選裡

- **WHEN** 任務有啟用中的審核員 R1、R2、停用中的審核員 R3、標記員 A，名冊勾了 R2
- **THEN** `eligibleReviewers` 依序是 R2（`selected: true`）、R1（`selected: false`），沒有 R3 或 A，回應本文沒有任何 Email

#### Scenario: 離開草稿後仍讀得到人選

- **WHEN** 任務在正式標記中，專案負責人讀取審核名冊人選
- **THEN** 回 `200`

### Requirement: 儲存審核名冊至少一位非仲裁者的審核員

儲存審核名冊 SHALL 以 `revision` 與依顯示順序的 `reviewers`（每項 `membershipId` 與 `arbiter`，至多 500 項）一次替換啟用中審核員的名冊，回 `200` 與儲存後的設定及新的 `revision`；停用中審核員的名冊列 MUST NOT 被動到。檢查失敗回 `400 TASK_SETTINGS_INVALID` 並一次列出全部問題（`required`、`no_plain_reviewer`、`not_assignable`、`duplicate`），MUST NOT 回送識別碼，原本的名冊不被覆蓋。讀取之後有成員異動時，以舊的 `revision` 儲存回 `409 TASK_SETTINGS_CONFLICT`。

來源：規格 03-03 §審核設定 第 8–16 條、§卡控機制「一個審核員都沒勾就存檔」「審核員扣掉仲裁者之後一個人都不剩」；Scenario 03-03-S137–S141；api-contract §updateTaskReviewRoster、U9；clarification Q3、Q6。

#### Scenario: 勾兩位審核員其中一位是仲裁者

- **WHEN** 任務是草稿，專案負責人以 `reviewers: [{R1, arbiter: false}, {R2, arbiter: true}]` 儲存
- **THEN** 回 `200`，`data.review` 是 `{ "reviewerCount": 2, "arbiterCount": 1 }`

#### Scenario: 一個審核員都沒勾會被擋

- **WHEN** 專案負責人以 `reviewers: []` 儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewers`、`code` 為 `required`，名冊沒變

#### Scenario: 審核員全被勾成仲裁者會被擋

- **WHEN** 名冊原本是 R1（非仲裁者）、R2（仲裁者），專案負責人以兩位都是仲裁者儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewers`、`code` 為 `no_plain_reviewer`；再讀審核名冊人選，R1 的 `arbiter` 仍是 `false`

#### Scenario: 留一位非仲裁者的審核員就存得起來

- **WHEN** 審核員是兩位，其中一位被勾為仲裁者，專案負責人儲存
- **THEN** 回 `200`；審核名冊人選裡沒被勾為仲裁者的那一位 `arbiter` 是 `false`、被勾的那一位是 `true`

#### Scenario: 仲裁者留空不擋存檔

- **WHEN** 專案負責人以一位審核員、`arbiter: false` 儲存
- **THEN** 回 `200`，`data.review.arbiterCount` 是 0

#### Scenario: 名冊人選不是啟用中的審核員

- **WHEN** 專案負責人帶最新的 `revision`，把一位標記員的成員資格識別碼放進 `reviewers` 第 1 項
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewers.1.membershipId`、`code` 為 `not_assignable`，回應本文找不到那個識別碼

#### Scenario: 讀取之後有人被停用

- **WHEN** 專案負責人讀到審核名冊人選之後，在另一個頁籤停用其中一位審核員，再以原本的 `revision` 儲存名冊
- **THEN** 回 `409 TASK_SETTINGS_CONFLICT`，名冊沒變

#### Scenario: 停用中的人那一列不被動到

- **WHEN** 名冊有 R1、R2（仲裁者），R2 被停用，專案負責人以 `[{R1, arbiter: false}]` 儲存，之後重新啟用 R2
- **THEN** 儲存回 `200`；R2 重新啟用後審核名冊人選裡 R2 的 `selected` 與 `arbiter` 都是 `true`

### Requirement: 審核設定的編輯

審核設定的編輯 SHALL 有「審核員」與「仲裁者」兩份勾選清單，人選只來自啟用中的審核員；仲裁者清單只列已勾為審核員的人，沒有人時寫「先勾選審核員，才能從中指定仲裁者。」。取消某人的審核員勾選時，他的仲裁者勾選 SHALL 一起取消並以 `role="status"` 說明。編輯區常駐說明仲裁者保留處理仲裁、不收新的審核工作。儲存成功通知「審核設定已更新」。

來源：規格 03-03 §審核設定 第 5–15 條、§卡控機制「想把沒被勾為審核員的人勾成仲裁者」、§邊界情況「把一個同時是仲裁者的人取消審核員勾選」；Scenario 03-03-S142、S143、S144；ui-design §文案「審核設定」。

#### Scenario: 仲裁者人選限審核員

- **WHEN** 專案負責人在「審核設定」編輯狀態，啟用中的審核員有 R1、R2、R3，只勾了 R1、R2
- **THEN** 仲裁者清單只有 R1、R2，沒有 R3

#### Scenario: 取消審核員會連帶取消仲裁者

- **WHEN** R1 同時被勾為審核員與仲裁者，專案負責人取消 R1 的審核員勾選
- **THEN** R1 的仲裁者勾選一起被取消，`role="status"` 顯示「R1已取消審核員，仲裁者也一併取消，儲存後生效。」

#### Scenario: 編輯區講明仲裁者不接新審核

- **WHEN** 專案負責人在「審核設定」編輯狀態閱讀仲裁者清單的說明文字；中文與英文各一次
- **THEN** 有「被指定者保留處理仲裁，不會收到新的審核工作；仲裁時不能裁自己標記過或審過的那一單位。可留空，留空時由專案負責人裁定爭議。」；英文是 `Designated arbiters are reserved for arbitration and receive no new review work; an arbiter cannot rule on a unit they annotated or reviewed. Leave empty to have the project leader rule on disputes.`

### Requirement: 審核設定的編輯在畫面上擋下並說明空狀態與失效的人選

審核設定 SHALL 在按「儲存」時才檢查：一個都沒勾寫「請至少勾選一位審核員。」、扣掉仲裁者沒有人寫「請至少保留一位未被指定為仲裁者的審核員」，留在編輯狀態、不送出。任務沒有啟用中的審核員時，編輯區寫空狀態說明與「前往成員管理」。儲存收到 `409 TASK_SETTINGS_CONFLICT` 時寫「勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。」並重讀人選。

來源：規格 03-03 §審核設定 第 6、9–12 條；Scenario 03-03-S138、S139；ui-design §三個區塊的儲存狀態、U9；clarification Q11。

#### Scenario: 一個審核員都沒勾在畫面上擋下

- **WHEN** 專案負責人取消全部審核員勾選並按「儲存」
- **THEN** 留在編輯狀態，清單下方顯示「請至少勾選一位審核員。」，沒有送出儲存

#### Scenario: 審核員全被勾成仲裁者在畫面上擋下

- **WHEN** 專案負責人勾了兩位審核員，把兩位都勾成仲裁者並按「儲存」
- **THEN** 留在編輯狀態，顯示「請至少保留一位未被指定為仲裁者的審核員」，檢視的摘要沒有改變

#### Scenario: 沒有啟用中的審核員

- **WHEN** 任務沒有任何啟用中的審核員，專案負責人按審核設定的「編輯」
- **THEN** 編輯區寫「這個任務還沒有啟用中的審核員。先到「成員管理」加入審核員，再回來勾選。」與「前往成員管理」；按「前往成員管理」切到成員管理分頁

#### Scenario: 存檔時勾的人已被停用

- **WHEN** 專案負責人在審核設定編輯中，另一個頁籤停用了他勾的一位審核員，他按「儲存」
- **THEN** 留在編輯狀態，顯示「勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。」，清單不再有那一位

### Requirement: 儲存目標門檻時逐項檢查

`agreementThresholds` SHALL 取代整份目標門檻，沒列到的輸出類型就是沒有填。每一項的輸出類型 MUST 在任務裡而且登錄過預設門檻，否則 `threshold_not_allowed`；重複列出是 `duplicate`；值 MUST 在 0 到 1（含），否則 `threshold_out_of_range`。任一項不合就整筆回 `400 TASK_SETTINGS_INVALID`、什麼都不寫，並以送出清單的序號指出每一項，MUST NOT 安靜略過，也 MUST NOT 回送輸出類型或數字。

來源：規格 03-03 §抽樣設定 第 10、11 條、§資料欄位「目標一致性門檻」、§卡控機制「目標一致性門檻填了 0 到 1 以外的值」「目標門檻填到還沒校準的輸出類型，或填到不在這個任務裡的輸出類型」；Scenario 03-03-S127。

#### Scenario: 門檻填到不允許的輸出類型會整筆拒絕

- **WHEN** 任務有實體辨識與序列標註、實體辨識存著 `0.9`，專案負責人直接向平台送出實體辨識 `0.85`、序列標註 `0.8`、不在任務裡的單一標籤 `0.8`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 恰有兩項：`agreementThresholds.1.outputType` 與 `agreementThresholds.2.outputType`，`code` 都是 `threshold_not_allowed`，本文找不到 `sequence_tagging` 或 `single_label`
- **AND** 再讀一次任務設定，實體辨識的目標門檻仍是 `0.9`、`revision` 沒變

#### Scenario: 一次列出全部問題

- **WHEN** 任務有實體辨識與關係識別，專案負責人送出 `samplingValue: 0`、實體辨識 `-0.5`、關係識別 `2`、再列一次關係識別 `0.8`
- **THEN** `errors` 依序是 `samplingValue` 的 `out_of_range`、`agreementThresholds.0.targetThreshold` 與 `agreementThresholds.1.targetThreshold` 的 `threshold_out_of_range`、`agreementThresholds.2.outputType` 的 `duplicate`

#### Scenario: 照填的值存不進位

- **WHEN** 專案負責人分別以 `0`、`1`、`0.755`、`0.0000001` 儲存實體辨識的目標門檻，每次都再讀一次任務設定
- **THEN** 每次都回 `200`，讀回的 `targetThreshold` 與送出的數字相等

#### Scenario: 沒列到的輸出類型變成沒有填

- **WHEN** 實體辨識存著 `0.9`，專案負責人以空的 `agreementThresholds` 儲存
- **THEN** 回 `200`，實體辨識的 `targetThreshold` 是 `null`、`effectiveThreshold` 是 `0.8`

#### Scenario: 沒帶或格式不對的目標門檻

- **WHEN** 分別沒帶 `agreementThresholds`、某一項的 `targetThreshold` 是 `null`、是 `"0.8"`、是 `true`、多帶一個未宣告的欄位、列了 101 項
- **THEN** 每次都回 `422 VALIDATION_FAILED`，任務設定沒有改變

### Requirement: 改任務類型時目標門檻全部清空

基本資料的儲存改變大分類、輸入類型或輸出類型任一組時，系統 SHALL 清空任務的全部目標門檻。試算的 `resets` SHALL 只列新選擇裡仍有、而且生效門檻會變的輸出類型，依新選擇的順序排在抽樣筆數之後；每項恰有 `setting`（`agreementThreshold`）、`outputType`、`current`、`after`。沒有任何一項要列時 MUST NOT 要求確認。只改名稱或儲存標記設定 MUST NOT 改變目標門檻。

來源：規格 03-03 §設定分頁的區塊導覽與編輯 第 20 條、Q20；維護者 2026-12-22 裁定（issue #1115）：改任務類型。

#### Scenario: 試算列出會變的目標門檻

- **WHEN** 任務宣告的總筆數是 100、抽樣筆數是 15，大分類是序列，實體辨識填過 `0.798`、關係識別填過 `0.9`，專案負責人以加選生成與自由文字的內容試算
- **THEN** `data.resets` 是 `[{ "setting": "samplingValue", "current": 15, "after": 18 }, { "setting": "agreementThreshold", "outputType": "entity_recognition", "current": 0.798, "after": 0.8 }, { "setting": "agreementThreshold", "outputType": "relation_identification", "current": 0.9, "after": 0.75 }]`，任務沒有改變

#### Scenario: 被取消的輸出類型清掉但不列出

- **WHEN** 同一個任務改成取消關係識別、只留實體辨識，確認重設後儲存，之後再把關係識別加回來並儲存
- **THEN** 第一次試算的目標門檻只列實體辨識；加回來之後關係識別的 `targetThreshold` 是 `null`

#### Scenario: 填的值等於預設門檻時清掉但不列出

- **WHEN** 任務的抽樣筆數等於新選擇的建議值，只有實體辨識填過 `0.8`，專案負責人加選序列標註並以 `acknowledgeResets: false` 儲存
- **THEN** 試算的 `resets` 是空陣列，儲存回 `200`，實體辨識的 `targetThreshold` 是 `null`、`wasReset` 是 `false`

#### Scenario: 只改輸入類型也清空

- **WHEN** 專案負責人只把輸入類型從單一項目改成項目對並確認重設後儲存
- **THEN** 每個輸出類型的 `targetThreshold` 都是 `null`

#### Scenario: 沒有確認時目標門檻不變

- **WHEN** 試算列出實體辨識的目標門檻，專案負責人以 `acknowledgeResets: false` 儲存
- **THEN** 回 `409 TASK_SETTINGS_RESET_UNCONFIRMED`，三組選擇與目標門檻都沒有改變

#### Scenario: 只改名稱時目標門檻不變

- **WHEN** 實體辨識填過 `0.9`，專案負責人只改名稱後儲存
- **THEN** 回 `200`，實體辨識的 `targetThreshold` 仍是 `0.9`

#### Scenario: 只儲存標記設定時，目標門檻與重設標示都不變

- **WHEN** 任務的實體辨識填過 `0.9`、關係識別標著已重設，專案負責人只改標籤名稱並儲存標記設定
- **THEN** 回 `200`，實體辨識的 `targetThreshold` 仍是 `0.9`，關係識別的 `wasReset` 仍是 `true`

#### Scenario: 清空之後舊畫面存不回去

- **WHEN** 一個頁籤改了任務類型並儲存，另一個頁籤以之前的 `revision` 儲存抽樣設定，帶著舊的目標門檻
- **THEN** 第二次回 `409 TASK_SETTINGS_CONFLICT`，目標門檻仍是清空的

### Requirement: 基本資料重設的目標門檻標到下一次儲存抽樣設定

影響確認列出過的每個目標門檻，在基本資料儲存後 SHALL 各自標為已重設（`wasReset` 是 `true`）；抽樣設定的檢視與編輯在那個輸出類型 SHALL 顯示「已重設為預設值」。重新整理或換別人看都在，下一次成功儲存抽樣設定才全部消失，取消編輯或儲存失敗時還在。沒有列出過的 MUST NOT 標。

來源：規格 03-03 §設定分頁的區塊導覽與編輯 第 20 條的註、Q20。

#### Scenario: 重設之後標在各自的輸出類型

- **WHEN** 影響確認列出實體辨識、沒有列出關係識別，專案負責人選「儲存並重設」，審核員接著開啟抽樣設定
- **THEN** 實體辨識那一列的門檻文字後有「已重設為預設值」，關係識別那一列沒有
- **AND** 專案負責人按「編輯」時，「已重設為預設值」在實體辨識的輸入框下方

#### Scenario: 儲存抽樣設定後門檻的標示消失

- **WHEN** 承上，專案負責人不改任何值，按「編輯」再按「儲存」
- **THEN** 每個 `wasReset` 都是 `false`，畫面上沒有「已重設為預設值」

### Requirement: 抽樣設定逐輸出類型列出指標與生效門檻

檢視的指標清單 SHALL 依任務的輸出類型順序一個輸出類型一列，左邊是類型名稱，右邊依登錄的狀態：有預設門檻寫「{指標}（目標門檻 {生效門檻}）」；還沒有門檻只寫指標名稱；沒有自動指標寫「不適用—由審核員評估」。門檻四捨五入到兩位小數。沒有預設門檻時 MUST NOT 有任何門檻數字。專案負責人與審核員看到相同內容。

來源：規格 03-03 §抽樣設定 第 1、2、9–11 條；規格 05-02 §自由文字：永久沒有自動指標 第 4 條、§序列標註：算得出來，但還沒有門檻 第 4 條；維護者 2026-12-22 裁定（issue #1115）（字面 G1–G3）。

#### Scenario: 三種狀態各有自己的文字

- **WHEN** 任務的輸出類型依序是實體辨識、序列標註、自由文字，都沒有填目標門檻，審核員開啟抽樣設定
- **THEN** 三列依序是「實體辨識｜Pairwise Entity-level F1（strict）（目標門檻 0.80）」「序列標註｜Krippendorff 單位化 u-α」「自由文字｜不適用—由審核員評估」

#### Scenario: 檢視顯示填過的值並四捨五入

- **WHEN** 實體辨識的目標門檻分別是 `0.745`、`0.285`、`0.755`
- **THEN** 檢視分別寫「目標門檻 0.75」「目標門檻 0.29」「目標門檻 0.76」

### Requirement: 只有登錄過預設門檻的輸出類型能填目標門檻

編輯抽樣設定時，每個輸出類型 SHALL 依任務的順序各有一組：標題「{類型}—IAA 指標（自動選定）」與唯讀的指標名稱。登錄過預設門檻的才有「目標門檻」輸入框，沒填時以預設門檻（兩位小數）當提示值；其餘 MUST NOT 有輸入框、停用的欄位或數字。指標 MUST NOT 能選。桌面寬度一行兩組，手機寬度一行一組。

來源：規格 03-03 §抽樣設定 第 8–13 條、§邊界情況「這個任務的輸出類型全都還沒校準」「某個輸出類型之後被登錄了預設門檻」、Q24；Scenario 03-03-S125、S126、S128、S151；維護者 2026-12-22 裁定（issue #1115）（字面 G1、G2、G4；一行兩組）。

#### Scenario: 指標不給選

- **WHEN** 專案負責人在「抽樣設定」編輯狀態查看指標那幾組
- **THEN** 指標名稱是文字，沒有下拉選單或其他可以挑計算方式的控制項，用 `Tab` 也走不到它

#### Scenario: 只有登錄過門檻的才有輸入框

- **WHEN** 任務有實體辨識（登錄過預設門檻）與序列標註（還沒校準），專案負責人進入「抽樣設定」編輯狀態
- **THEN** 實體辨識有名為「目標門檻 - 實體辨識」的輸入框，值是空的、提示值是 `0.80`；序列標註只有標題與「Krippendorff 單位化 u-α」，沒有輸入框也沒有數字

#### Scenario: 沒有自動指標的輸出類型

- **WHEN** 任務有自由文字，專案負責人進入「抽樣設定」編輯狀態
- **THEN** 自由文字只有標題與「不適用—由審核員評估」，沒有輸入框也沒有數字

#### Scenario: 校準之後輸入框自動出現

- **WHEN** 序列標註在登錄表補上預設門檻 `0.65`，專案負責人進入含它的任務的「抽樣設定」編輯狀態
- **THEN** 有名為「目標門檻 - 序列標註」的輸入框，提示值是 `0.65`；任務的資料與畫面程式都沒有為它改過

#### Scenario: 輸出類型全都還沒校準

- **WHEN** 任務只有序列標註，專案負責人查看「抽樣設定」後進入編輯狀態
- **THEN** 檢視與編輯都有指標名稱，沒有門檻輸入框，也沒有任何門檻數字

#### Scenario: 兩種寬度的排法

- **WHEN** 任務有實體辨識、關係識別與多維度，專案負責人分別以 1470px 與 390px 寬進入編輯狀態
- **THEN** 1470px 時前兩組在同一行、第三組在下一行左邊；390px 時三組由上而下各佔一行，頁面不能左右捲

### Requirement: 目標門檻按儲存才檢查並在各自欄位說明

按「儲存」時，每個目標門檻去掉前後空白後 SHALL 是空的，或是 0 到 1（含）的十進位數字，位數不限；否則欄下寫「{類型}：目標門檻要介於 0 到 1。」並不送出。打的字 SHALL 原樣留在欄位，MUST NOT 自動刪改。有幾個欄位錯就全部顯示，焦點移到畫面順序的第一個；改了某一欄就收掉那一欄的錯誤。沒有動到、而且仍有生效門檻的目標門檻 SHALL 原樣送回。

來源：規格 03-03 §抽樣設定 第 10、13 條、§卡控機制「目標一致性門檻填了 0 到 1 以外的值」；Scenario 03-03-S148；維護者 2026-12-22 裁定（issue #1115）（字面 G5；小數位數）。

#### Scenario: 門檻填到 0 到 1 以外會被擋

- **WHEN** 專案負責人把實體辨識的目標門檻填成 `1.5` 並按「儲存」
- **THEN** 欄下是「實體辨識：目標門檻要介於 0 到 1。」，焦點在那一欄，仍在編輯狀態，沒有送出儲存

#### Scenario: 不是 0 到 1 數字的字原樣留著並擋下

- **WHEN** 專案負責人分別填 `-0.5`、`-0`、`+0.5`、`abc`、`1e-1`、`0.8.1` 並按「儲存」
- **THEN** 每次欄位裡都還是打的那些字，欄下是同一句錯誤，沒有送出儲存

#### Scenario: 省略一邊數字或前後有空白的寫法可以存

- **WHEN** 專案負責人分別填 `.5`、`1.`、前後各一個空白的 `0.5` 並按「儲存」
- **THEN** 每次都儲存成功，讀回的 `targetThreshold` 分別是 `0.5`、`1`、`0.5`

#### Scenario: 幾個欄位一起錯時全部顯示

- **WHEN** 專案負責人把最少標記者數填成 0、關係識別的目標門檻填成 `2` 並按「儲存」
- **THEN** 兩欄下都有錯誤，焦點在最少標記者數；改了最少標記者數之後，只有關係識別的錯誤還在

#### Scenario: 平台擋下的門檻對回送出的那個輸出類型

- **WHEN** 任務依序有實體辨識與關係識別，實體辨識留空、關係識別有填，儲存回 `400`，`errors` 有一項 `agreementThresholds.0.targetThreshold` 的 `threshold_out_of_range`
- **THEN** 錯誤在關係識別的欄下，實體辨識沒有錯誤

#### Scenario: 平台指出不允許的輸出類型

- **WHEN** 儲存回 `400`，`errors` 有一項 `agreementThresholds.0.outputType` 的 `threshold_not_allowed`
- **THEN** 留在編輯狀態、內容保留，卡片最下方寫「儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。」

#### Scenario: 清空就改用預設門檻

- **WHEN** 實體辨識填過 `0.9`，專案負責人清空輸入框
- **THEN** 露出提示值 `0.80`，離開這個區塊前會先問；儲存成功後檢視寫「目標門檻 0.80」

#### Scenario: 只改抽樣筆數時，沒有動到的目標門檻原樣送回

- **WHEN** 任務存著實體辨識 `0.755` 與序列標註 `0.7`，讀到的設定裡兩者都有生效門檻，但頁面先前取得的選項還沒有序列標註的預設門檻，所以它沒有輸入框；專案負責人只改抽樣筆數並儲存
- **THEN** 送出的目標門檻是實體辨識 `0.755` 與序列標註 `0.7`，儲存後兩者都沒變
- **WHEN** 同樣的操作，但讀到的設定裡序列標註的生效門檻是 `null`
- **THEN** 送出的目標門檻只有實體辨識 `0.755`，儲存成功

#### Scenario: 編輯時看到完整的值

- **WHEN** 實體辨識的目標門檻是 `0.0000001`，專案負責人按「編輯」
- **THEN** 輸入框的值是 `0.0000001`，不是科學記號；不改就按「儲存」時成功，讀回的值相同；存著的值是 `1e-101` 時也一樣，不會顯示或存成 0

### Requirement: 儲存基本資料時對話串只查欄位本身

儲存基本資料時，對話串對應的欄位 SHALL 是已存而且有用途的欄位；它的文字、發言者、發言編號與回覆對象是子欄位，MUST NOT 被當成第一層欄位檢查。

來源：規格 03-03 §基本資料；規格 03-02 §對話串欄位；api-contract §updateTaskBasicInfo（task-settings-edit）。

#### Scenario: 對話串任務改名稱存得起來

- **WHEN** 任務存著對話串對應：欄位 `turns`、文字 `text`、發言者 `speaker`，用途只有 `turns` 是輸入；專案負責人只改任務名稱並儲存基本資料
- **THEN** 回 `200`，名稱改變，對話串對應不變

#### Scenario: 對話串的欄位改成不使用

- **WHEN** 同一個任務，專案負責人把 `turns` 改成不使用、另一欄改成輸入，仍送出原本的對話串對應
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有 `threadFields.column` 的 `not_a_column`，沒有子欄位的錯誤，什麼都沒寫入

### Requirement: 儲存基本資料一次寫入整個區塊並依新選擇調整標記設定

`PUT /api/v1/tasks/{taskId}/task-basic-info` SHALL 在檔案沒有變動時，一次寫入名稱、三組選擇、欄位用途、清單標題與對話串對應，回 `200` 與儲存後的設定及新的 `revision`。三組選擇改變時，仍選著的輸出類型保留原設定、取消的移除、新加的用預設設定，輸入類型或輸入欄位改變時項目對名稱重設；用途可以給綁定版本裡每個檔案都可公開的任何欄位。沒有資料集時 SHALL 拒絕。MUST NOT 推導或儲存單一的任務類型。

來源：規格 03-03 §調整任務設定 第 19、21、24 條、§基本資料 第 8、9、11 條、§標記設定 第 29 條、Q67、Q69；Scenario 03-03-S100、S155；api-contract §updateTaskBasicInfo；clarification Q1、Q3、Q11、Q13；規格 03-03 §基本資料 第 5、13 條；api-contract §updateTaskBasicInfo（#1200）。

#### Scenario: 取消提議後存成「沒有」

- **WHEN** 專案負責人對存著對話串對應的草稿任務儲存基本資料，`threadFields` 為 `null`、其餘不變
- **THEN** 回 `200`，`data.threadFields` 是 `null`，再讀一次任務設定也是 `null`

#### Scenario: 改輸出類型後結果與匯出讀目前的選擇

- **WHEN** 專案負責人把輸出類型從 `[A]` 改成 `[A, B]` 並確認重設後儲存
- **THEN** 回應與再讀一次的 `data.outputTypes` 都是 `[A, B]`，`config.outputs` 依序是 A 原本存著的設定與 B 的預設設定，回應裡沒有 `taskType` 或其他單一任務類型的欄位

#### Scenario: 取消的輸出類型設定被移除

- **WHEN** 專案負責人把輸出類型從 `[A, B]` 改成 `[B]` 並確認重設後儲存
- **THEN** `data.config.outputs` 只有 B 的設定，而且和儲存前存著的 B 設定相同

#### Scenario: 沒有用途的可公開欄位可以改回輸入

- **WHEN** 已匯入的 `note` 可公開、沒有用途、全部有值，專案負責人把輸入由 `text` 改成 `note` 後儲存
- **THEN** 回 `200`，`data.fieldRoles` 的 `note` 是 `input`、沒有 `text`；項目對任務改了輸入欄位時，`config.item_names` 是空字串

#### Scenario: 新的輸入欄位有缺值

- **WHEN** `note` 只在第 900 筆缺值，專案負責人把它改成輸入後儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有 `fieldRoles.<i>` 與 `dataset.files.1.records.900` 的 `missing_value`；畫面寫出欄位、檔名與第 900 筆，什麼都沒寫入

#### Scenario: 欄位不在可公開的範圍

- **WHEN** 專案負責人儲存基本資料，`fieldRoles` 的 `input` 是檔案裡沒有的欄位
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有 `fieldRoles.<i>` 的 `not_a_column`，什麼都沒寫入

#### Scenario: 清單標題和用途一起存

- **WHEN** 清單標題是 `title`，專案負責人分別送出：把清單標題改成 `text`；`title` 改成輸出而清單標題仍是 `title`；清單標題是沒有用途的 `note`
- **THEN** 第一次回 `200`，再讀一次是 `text`；第二、三次回 `400`，`errors` 的 `field` 都是 `listTitle`，`code` 依序是 `role_not_allowed`、`list_title_column`

#### Scenario: 沒有更新的舊畫面送出

- **WHEN** 請求沒有 `listTitle`
- **THEN** 回 `422 VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: 輸入欄位數不合輸入類型

- **WHEN** 專案負責人把輸入類型改成需要兩個輸入欄位的類型，但 `fieldRoles` 只有一個 `input`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `code` 為 `input_count_mismatch`

#### Scenario: 完全沒有改變的儲存不更新最近更新時間

- **WHEN** 專案負責人把讀到的基本資料原樣送回儲存
- **THEN** 回 `200`，`data.updatedAt` 與 `data.revision` 都和儲存前相同

### Requirement: 儲存對話串對應時核對子欄位

`PUT /api/v1/tasks/{taskId}/task-basic-info` 的對話串對應有改時，文字、發言者、發言編號與回覆對象 SHALL 和建立任務時一樣，至少在一則發言出現過；沒有的 MUST 拒絕整個儲存。

來源：規格 03-02 §對話串欄位；規格 03-03 §基本資料；api-contract §updateTaskBasicInfo；#1200 工作項目「儲存對話串時，子欄位的名稱也要核對」。

#### Scenario: 對話串的子欄位要真的有

- **WHEN** 已匯入的 `turns` 每一則發言只有 `text` 與 `turn_id`，專案負責人把發言者改成沒有一則有的 `speaker` 後儲存；再改成沒有發言者後儲存
- **THEN** 第一次回 `400 TASK_SETTINGS_INVALID`，`errors` 恰好一項 `threadFields.speaker` 的 `not_a_column`，什麼都沒寫入；第二次回 `200`

### Requirement: 基本資料的編輯可以改檔案、欄位用途與清單標題

基本資料的編輯 SHALL 依序顯示任務名稱、資料集（上傳區、每個檔案一列）、欄位預覽（資料列來源、清單標題、前 2 筆、用途、清單預覽、對話串）、新檔案的欄位分類、任務類型三組；一開始反映存著的值。資料看起來像對話或存著對應時出現對話串確認區，存成「沒有」時開關是關的。按「儲存」才檢查，錯誤在欄位下方、焦點移到第一個錯誤。

來源：規格 03-03 §基本資料 第 4、8–12 條、第 21 條、Q69；Scenario 03-03-S97、S98、S99、S100、S101；clarification Q1、Q5、Q16；ui-design W2–W4；規格 03-03 §基本資料 第 6、7、13 條；03-03-S96、S99、S340（#1200）。

#### Scenario: 進編輯時反映存著的任務類型

- **WHEN** 任務已選了大分類、輸入類型與兩個輸出類型，專案負責人進入「基本資料」編輯狀態
- **THEN** 三組選項都只選中存著的那一組，輸出類型兩個都選中

#### Scenario: 已上傳的檔案一檔一列

- **WHEN** 任務有兩個已匯入的檔案，專案負責人進入「基本資料」編輯狀態
- **THEN** 上傳區在上，下面每個檔案各一列，有檔名、檔案大小、「已匯入」與移除，沒有預覽；讀取中是固定三列的骨架，讀取失敗時寫「讀不到已匯入的檔案。」與「重試」，其他欄位照常能改

#### Scenario: 欄位預覽用真實資料

- **WHEN** 已匯入的檔案有可公開的 `id`、`text`、`note` 與受保護的 `label`，專案負責人進入編輯狀態
- **THEN** 欄位表有三欄、前 2 筆的內容、型別與用途，`note` 可以選用途；清單標題的「自動」預覽列出前 3 筆，和標記清單用同一套規則；畫面沒有 `label`，也沒有說少列了欄位

#### Scenario: 自動清單標題不用受保護的 id

- **WHEN** `id` 受保護，第 2 筆的輸入欄位沒有文字
- **THEN** 清單預覽的第 2 筆寫列號，沒有說明原因

#### Scenario: 對話串任務帶出確認區

- **WHEN** 任務已存著對話串欄位對應，專案負責人進入「基本資料」編輯狀態
- **THEN** 出現對話串確認區，開關是開的，文字、發言者、發言編號的選單選著存著的對應，可以改；沒有檢視資料集的權限時只以文字顯示

#### Scenario: 非對話串任務不顯示確認區

- **WHEN** 任務沒存過對話串欄位對應，已匯入的資料裡也偵測不到對話串，專案負責人進入「基本資料」編輯狀態
- **THEN** 不出現對話串確認區

#### Scenario: 存成沒有的對話串不會自動打開

- **WHEN** 任務的對話串欄位對應存成「沒有」，而輸入欄位的前幾筆是發言清單，專案負責人進入「基本資料」編輯狀態
- **THEN** 出現對話串確認區，開關是關的，沒有預填任何對應；自己打開後才偵測並預填

#### Scenario: 取消提議後再進編輯開關維持關閉

- **WHEN** 專案負責人在對話串確認區關掉開關並儲存成功，再進入「基本資料」編輯狀態
- **THEN** 對話串開關是關的，畫面上沒有被預填的對話串對應

#### Scenario: 取消編輯會還原對話串設定

- **WHEN** 專案負責人關掉對話串開關後按「取消」並選「放棄變更」，再進編輯
- **THEN** 回到檢視狀態；再進編輯時開關是開的、對應是存著的那一份

#### Scenario: 名稱空白按儲存被擋

- **WHEN** 專案負責人清空任務名稱後按「儲存」
- **THEN** 沒有送出，名稱欄下方寫「請輸入任務名稱」，焦點在名稱欄；開始輸入後那一行消失

#### Scenario: 清單標題那一欄改成輸出時退回自動

- **WHEN** 任務的清單標題使用欄位 `title`，專案負責人把 `title` 的用途改成輸出
- **THEN** 清單標題變成「自動（依資料形狀）」，寫「原本選定的欄位已不可用，清單標題已改回自動。」；按「取消」並放棄變更後，用途與清單標題都回到存著的

### Requirement: 設定分頁的無法判定固定開啟

任務詳情設定分頁的標記設定，序列標註、實體辨識與關係識別的「允許無法判定 (Bypass)」SHALL 與新增任務相同：編輯狀態看得到開關、是開啟的、不能操作，下方有同一句說明。「套用」的內容把它關掉時 SHALL 照樣套用其他設定、維持開啟、把文字區的內容改寫成開啟，並顯示同一句提示；之後「儲存」MUST NOT 因此被擋。

來源：規格 03-03 §標記設定 第 31 條、§卡控機制、S391、S392、Q101；規格 03-02 §無法判定（Bypass） 第 10、11 條。

#### Scenario: 03-03-S391 設定分頁的無法判定不能關

- **WHEN** 任務是草稿，輸出類型是實體辨識，專案負責人在「標記設定」的編輯狀態操作實體辨識的「允許無法判定 (Bypass)」開關；介面語言分中文與英文
- **THEN** 開關看得到、是開啟的、關不掉；下方那一句中文是 `這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。`，英文是 `Always allowed for this output type: a text may have nothing to mark, and annotators still need a way to submit.`

#### Scenario: 03-03-S392 套用的設定檔關掉也維持開啟

- **WHEN** 同上，設定檔文字區的內容把實體辨識的「允許無法判定」關掉，按「套用」；介面語言分中文與英文
- **THEN** 套用成功，實體辨識維持開啟，文字區的內容也變成開啟；提示中文是 `「實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。`，英文是 `"Unable to determine (Bypass)" is always allowed for Entity Recognition, so the setting that turns it off was not applied.`；「儲存」可以按

#### Scenario: 設定分頁的其他類型照樣可以關掉

- **WHEN** 草稿任務的輸出類型是單一標籤，專案負責人在編輯狀態關掉「允許無法判定 (Bypass)」並按「儲存」
- **THEN** 儲存成功，重新讀取時單一標籤仍是關閉；沒有那一句說明或提示

### Requirement: 存著的關閉讀成開啟且儲存時存成開啟

以前存下來的設定把固定開啟的輸出類型關掉時，讀取任務設定與每一個儲存端點的回應 SHALL 都是開啟，草稿與已離開草稿的任務相同；讀取 MUST NOT 改動資料庫裡的內容。儲存標記設定時送來 `false` SHALL 存成 `true`、不報錯。只差在這一個值時 MUST NOT 算成設定有改變，也 MUST NOT 多一個設定版本。其他輸出類型的關閉 SHALL 照原樣讀寫。

來源：規格 03-03 §標記設定 第 31 條、S393、Q101；規格 03-02 §無法判定（Bypass） 第 12 條、§邊界情況；本單 clarification Q10；api-contract §寫入與讀取的值。

#### Scenario: 03-03-S393 舊草稿存著的關閉當成開啟

- **WHEN** 草稿任務的輸出類型是序列標註，以前存下來的設定是不允許無法判定，專案負責人進入「標記設定」的編輯狀態；介面語言分中文與英文
- **THEN** 開關是開啟的；標記預覽有勾選項，中文是 `無法判定 (Bypass)`，英文是 `Unable to determine (Bypass)`；沒有錯誤訊息

#### Scenario: 已發布的任務也讀成開啟

- **WHEN** 已發布的任務以前存著序列標註的 `allow_bypass` 是 `false`、單一標籤的也是 `false`，專案負責人與審核員各讀一次任務設定
- **THEN** 兩次的 `data.config` 裡序列標註都是 `true`、單一標籤都是 `false`；資料庫裡存著的內容沒有改變

#### Scenario: 儲存時送關閉也存成開啟

- **WHEN** 專案負責人儲存草稿任務的標記設定，實體辨識的 `allow_bypass` 送 `false`，並改了一個標籤名稱
- **THEN** 回 `200`，回應與存下來的設定都是新的標籤名稱、`allow_bypass` 是 `true`

#### Scenario: 儲存時型別不對照樣拒絕

- **WHEN** 專案負責人儲存草稿任務的標記設定，實體辨識的 `allow_bypass` 送 `null`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一筆 `code` 是 `wrong_type`，已存的設定不變

#### Scenario: 只差在這個值時不多設定版本

- **WHEN** 草稿任務以前存著序列標註的 `allow_bypass` 是 `false`，專案負責人先只改任務名稱並儲存基本資料，再不改任何內容、照讀到的設定儲存標記設定
- **THEN** 兩次都回 `200`，任務名稱是新的，設定版本仍是原本那一個

#### Scenario: 已離開草稿的任務不能藉儲存改動

- **WHEN** 專案負責人對已發布的任務儲存標記設定，序列標註的 `allow_bypass` 送 `false`
- **THEN** 回 `409 TASK_NOT_DRAFT`，存著的內容不變

#### Scenario: 沒有權限的人讀不到也存不了

- **WHEN** 未登入的人、只有標記員身分的人與看不到這個任務的人，各讀一次任務設定、各儲存一次標記設定
- **THEN** 兩種請求都分別回 `401`、`403`、`404`；回應沒有任何設定內容，存著的設定不變

### Requirement: 儲存設定時原樣保留宣告的預填欄位

設定裡宣告的預填欄位（實體或三元組從哪一欄來）沒有畫面可以改。儲存任何一個設定區塊、換資料集時 SHALL 原樣帶到新的設定版本，沒有的 MUST NOT 多出來。讀取設定與設定檔 MUST NOT 給出它；上傳的設定檔寫了它時照不認得的項目拒絕。

來源：規格 03-02 §欄位預覽與欄位的用途 補充條「既有任務的這個設定要原樣保留」；規格 04-02 §整合預覽的宣告預填欄位有另一道守門；clarification Q1。

#### Scenario: 儲存之後還在

- **WHEN** 草稿的設定宣告了實體的預填欄位，依序儲存基本資料、標記設定、抽樣設定，再換上一份欄位相同的資料集
- **THEN** 每一次新的設定版本裡，宣告都和原本相同，那一欄的用途也沒有因此改變

#### Scenario: 沒有宣告的不會多出來

- **WHEN** 沒有宣告的草稿做同樣的儲存；新增任務建立一個任務
- **THEN** 設定裡都沒有這一項

#### Scenario: 讀取設定看不到宣告

- **WHEN** 專案負責人讀取宣告了預填欄位的任務設定
- **THEN** 回應沒有這一項，其他欄位和沒有宣告時相同
