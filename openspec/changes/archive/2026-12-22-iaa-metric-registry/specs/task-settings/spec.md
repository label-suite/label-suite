# Spec Delta

## ADDED Requirements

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

- **WHEN** 專案負責人把最少標記者數填成 1、關係識別的目標門檻填成 `2` 並按「儲存」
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

## MODIFIED Requirements

### Requirement: 讀取任務設定只回存著的設定值與版本

`GET /api/v1/tasks/{taskId}/task-settings-detail` 成功時 SHALL 回 `200`，`data` 恰有 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`；專案負責人與審核員拿到相同的欄位集合。`guideline` 恰有 `versionNo`、`forceGuideline`、`annotator`、`reviewer`，兩組各有 `text` 與 `attachments`（每項恰有 `index`、`fileName`、`mediaType`、`byteSize`）；`sampling` 恰有 `samplingValue`、`minAnnotators`、`isolationEnabled`、`isolationLastChange`（從沒變動過是 `null`，否則恰有 `changedAt`、`changedBy`（`name`、`deletedCode`）、`before`、`after`）、`agreementThresholds`（任務的每個輸出類型恰一項，順序同 `outputTypes`，每項恰有 `outputType`、`targetThreshold`、`effectiveThreshold`、`wasReset`）；`review` 恰有 `reviewerCount` 與 `arbiterCount`（只算啟用中）；`resetSettings` 是被基本資料的影響確認重設、還沒再存過那一區的設定鍵，只表示每回合抽樣筆數；目標門檻各自以 `wasReset` 表示。回應帶 `Cache-Control: private, no-store`，MUST NOT 帶資料集筆數、資料列來源、成員名單、名冊人選的姓名、Email、設定版本號或任何識別碼。

來源：規格 03-03 §基本資料 第 1 條、§標記設定 第 1 條、§標記說明 第 1–3 條、§抽樣設定 第 1–5 條、§審核設定 第 1–3 條、§資料隔離 第 9–12 條、§資料欄位、§誰進得來 第 5 條、Q9；Scenario 03-03-S53、S85、S93、S104、S116、S121、S136；api-contract §getTaskSettingsDetail；clarification Q2、Q5（task-settings-edit）、task-members-settings clarification Q2、Q3、Q8；規格 03-03 §抽樣設定 第 2、10、11 條、§資料欄位「目標一致性門檻」。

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

`POST /api/v1/tasks/{taskId}/task-basic-info-impacts` SHALL 只試算不寫入，回 `resets`：三組選擇任一改變時列出每回合抽樣筆數的目前值與儲存後的值（宣告總筆數乘新大分類中最高的試標比例，四捨五入，夾在 1 與總筆數減 1 之間），和目前相同時不列，後面接著會變的目標門檻；只改名稱、欄位用途或對話串時為空。儲存時有重設項而沒有確認，MUST 回 `409 TASK_SETTINGS_RESET_UNCONFIRMED` 且不寫入。

來源：規格 03-03 §調整任務設定 第 20 條與註、Q20、Q65；Scenario 03-03-S92；api-contract §createTaskBasicInfoImpact、§updateTaskBasicInfo；clarification Q4。

#### Scenario: 改任務類型後試算列出要重設的抽樣筆數

- **WHEN** 任務宣告的總筆數是 100、抽樣筆數是 30，專案負責人以新的大分類（最高試標比例 0.18）試算
- **THEN** 回 `200`，`data.resets` 是 `[{ "setting": "samplingValue", "current": 30, "after": 18 }]`，任務的 `revision` 沒有改變

#### Scenario: 只改名稱時沒有重設項

- **WHEN** 專案負責人只改名稱後試算
- **THEN** `data.resets` 是空陣列

#### Scenario: 換算結果夾在可存的範圍內

- **WHEN** 任務宣告的總筆數是 3、抽樣筆數是 2，專案負責人以最高試標比例 0.18 的大分類試算（3 × 0.18 = 0.54，四捨五入為 1，落在可存的 1 到 2 之間）
- **THEN** `data.resets` 是 `[{ "setting": "samplingValue", "current": 2, "after": 1 }]`

- **WHEN** 任務宣告的總筆數是 2、抽樣筆數是 1，專案負責人以最高試標比例 0.18 的大分類試算（2 × 0.18 = 0.36，四捨五入為 0，夾回可存的下限 1，與現值相同）
- **THEN** `data.resets` 是空陣列

#### Scenario: 沒有確認重設就儲存被拒

- **WHEN** 試算有重設項，專案負責人以 `acknowledgeResets: false` 儲存基本資料
- **THEN** 回 `409 TASK_SETTINGS_RESET_UNCONFIRMED`，名稱、三組選擇與抽樣筆數都沒有改變

#### Scenario: 確認重設後抽樣筆數改成試算的值

- **WHEN** 承上一個試算，專案負責人以 `acknowledgeResets: true` 儲存
- **THEN** 回 `200`，之後以同樣的選擇再試算時 `data.resets` 是空陣列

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

### Requirement: 抽樣設定的檢視

抽樣設定的檢視 SHALL 依序顯示：每回合抽樣筆數（「每回合 {n} 筆」）、每個輸出類型一列的指標清單、最少標記者數、資料隔離狀態（「已隔離」「未隔離」）、隔離異動（「最後異動：{操作者} · {時間}」與「{前值} → {後值}」；沒有紀錄時「尚無異動」）。抽樣筆數小於 5 時旁邊多一句小樣本忠告「樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。」，MUST NOT 擋任何操作。MUST NOT 有試標回合、目前判定、「已用試標 / 可進正式」這三列。

來源：規格 03-03 §抽樣設定 第 1–7 條、§資料隔離 第 9–12 條、§邊界情況「每回合抽樣筆數只有 3」；規格 03-02 §啟動設定 第 1–8 條；Scenario 03-03-S121、S122、S124、S133、03-02-S188；ui-design §文案「抽樣設定」、E1、W11；clarification Q2、Q8。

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

### Requirement: 儲存抽樣設定的檢查全有或全無

儲存抽樣設定 SHALL 以 `revision`、`samplingValue`、`minAnnotators`、`isolationEnabled`、`confirmIsolationOff`（預設 `false`）與必填的 `agreementThresholds` 一次寫入，回 `200` 與儲存後的設定及新的 `revision`。`samplingValue` 至少 1 而且小於資料集總筆數，否則 `400` `out_of_range`；`minAnnotators` 至少 2，否則 `400` `below_minimum`；兩個都錯時兩項都列，目標門檻的問題接在後面；兩者只收整數，否則 `422`。任何錯誤 MUST 什麼都沒寫入。儲存 SHALL 清掉 `resetSettings` 裡的 `samplingValue` 與每個目標門檻的重設標示。

來源：規格 03-03 §抽樣設定 第 8–18 條、§卡控機制「每回合抽樣筆數小於 1 或大於等於資料集總筆數」「最少標記者數小於 2」；Scenario 03-03-S91、S129、S130；api-contract §updateTaskSampling。

#### Scenario: 一次儲存是全有或全無

- **WHEN** 專案負責人儲存抽樣設定，`samplingValue` 從 10 改成 20（合法），`minAnnotators` 是 1
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `minAnnotators`、`code` 為 `below_minimum`；再讀一次任務設定，`samplingValue` 仍是 10、`revision` 沒變

- **WHEN** 專案負責人儲存抽樣設定，`samplingValue` 從 10 改成 20（合法），實體辨識的目標門檻是 `1.5`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `agreementThresholds.0.targetThreshold`、`code` 為 `threshold_out_of_range`；再讀一次任務設定，`samplingValue` 仍是 10、目標門檻與 `revision` 都沒變

#### Scenario: 抽樣筆數的範圍會擋

- **WHEN** 資料集總筆數是 100，專案負責人以 `samplingValue: 100` 儲存，另一次以 `samplingValue: 0` 儲存
- **THEN** 兩次都回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `samplingValue`、`code` 為 `out_of_range`，回應本文找不到送出的數字

#### Scenario: 最少標記者數的下限會擋

- **WHEN** 專案負責人以 `minAnnotators: 1` 儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `minAnnotators`、`code` 為 `below_minimum`

#### Scenario: 抽樣筆數只收整數

- **WHEN** 專案負責人以 `samplingValue: "5"` 儲存，另一次以 `5.0` 儲存
- **THEN** 兩次都回 `422`

#### Scenario: 過時的版本被拒

- **WHEN** 專案負責人以舊的 `revision` 儲存抽樣設定
- **THEN** 回 `409 TASK_SETTINGS_CONFLICT`，什麼都沒寫入

### Requirement: 抽樣設定的編輯

抽樣設定的編輯 SHALL 並排「每回合抽樣筆數」與「最少標記者數」兩個可直接鍵入的數字欄，接著是逐輸出類型的指標與目標門檻，最後是資料隔離開關。抽樣筆數的規則放在標籤旁的說明氣泡，欄下 MUST NOT 有常駐提示；這個欄位只收固定筆數，MUST NOT 有百分比的切換。按「儲存」才檢查：抽樣筆數不是 1 以上的整數時欄下「每回合抽樣筆數要是 1 以上的整數。」、最少標記者數小於 2 時欄下「最少標記者數需 >= 2。」，焦點移到第一個錯誤。抽樣筆數的上限由平台檢查，擋下時欄下「每回合抽樣筆數超出可抽樣的範圍，請調低後再儲存。」。儲存成功通知「抽樣設定已更新」。

來源：規格 03-03 §抽樣設定 第 8–18 條、§設定分頁的區塊導覽與編輯 第 21 條；Scenario 03-03-S129、S130、S131、S132、S158；ui-design §文案「抽樣設定」、E2；clarification Q11；說明氣泡與錯誤的字面：維護者 2026-12-22 裁定（issue #1119）。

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

- **WHEN** 專案負責人把最少標記者數填成 1 並按「儲存」
- **THEN** 欄下顯示「最少標記者數需 >= 2。」，沒有送出儲存
