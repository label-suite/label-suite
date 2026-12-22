# Spec Delta

## ADDED Requirements

### Requirement: 建立任務時就匯入並定版

帶資料集的建立請求 SHALL 在同一個動作裡匯入、定版並把版本綁定到任務，全部成立才回 `201`；MUST NOT 有資料集還沒好的任務。權限只看「建立新任務」那一格。

來源：規格 05-03 §定版：要嘛全部完成，要嘛完全沒發生 第 9 條、Q15；規格 03-02 §建立任務 第 1 條；api-contract §createTask；05-03-S51。

#### Scenario: 建立任務時就定版

- **WHEN** 平台成員完成分類與審查，以 100 筆的資料集建立任務
- **THEN** 回 `201`，`datasetRecordCount` 是 100；任務綁定的版本是已定版的第 1 版，恰有一筆定版的稽核紀錄

#### Scenario: 沒有權限時不收檔案

- **WHEN** 「建立新任務」那一格關著的平台成員與未登入的人，各送出一個宣告長度 400 MB 的建立請求
- **THEN** 分別在收完內容之前就得到 `403` 與 `401`，暫存目錄與儲存都沒有檔案

### Requirement: 總筆數以平台數的為準

帶資料集時，任務的總筆數 SHALL 是平台數出來的可接受紀錄數，並用它檢查抽樣筆數；和送來的宣告不同時不得因此拒絕。

來源：規格 03-02 §建立任務 第 9 條、§卡控機制、Q46；03-02-S267。

#### Scenario: 總筆數以平台數的為準

- **WHEN** 請求宣告 100 筆，平台數出來是 50 筆，抽樣筆數分別是 20 與 50
- **THEN** 第一次回 `201`，`datasetRecordCount` 是 50，之後讀到的總筆數也是 50；第二次回 `400`，`errors` 有 `payload.samplingValue` 的 `out_of_range`，沒有留下任何資料

### Requirement: 對話串的子欄位不是第一層欄位

建立時，對話串對應裡只有欄位本身 SHALL 是有列出用途的第一層欄位；文字、發言者、發言編號與回覆對象是它裡面的子欄位，MUST NOT 被當成第一層欄位檢查。帶資料集時，四個子欄位 SHALL 至少在一則發言出現過。

來源：規格 03-02 §對話串欄位；api-contract §createTask；system-design §用途、清單標題與對話串對到檔案。

#### Scenario: 對話串任務建立得起來

- **WHEN** 平台成員在新增任務上傳 `turns` 是發言清單的資料集，把 `turns` 設成輸入、保留對話串的提議（文字 `text`、發言者 `speaker`、發言編號 `turn_id`），走完步驟並點「建立任務」
- **THEN** 建立成功並前往任務詳情；存下的對話串對應和畫面上選的相同

#### Scenario: 對話串指到沒有的欄位

- **WHEN** 不帶資料集的建立請求，對話串的欄位是用途清單裡沒有的 `missing`
- **THEN** 回 `400`，`errors` 恰好一項 `payload.threadFields.column` 的 `not_a_column`，沒有子欄位的錯誤

### Requirement: 只帶一半的資料集不當成舊表單

`payload.dataset`、來源檔與證明文件都沒有帶時，SHALL 照原本的方式建立沒有資料集的任務；分類與來源檔只有其中一種，或個數不同時，MUST 整次拒絕。

來源：#1199「既有的四步畫面在（二）完成之前要照常能用」；規格 03-02 §卡控機制；api-contract §createTask Request、§相容。

#### Scenario: 舊表單照常建立

- **WHEN** 使用者走完現在的四個步驟並點「建立任務」
- **THEN** 建立成功、前往任務詳情；`datasetRecordCount` 是 `null`，概覽的總筆數是 `—`，發布條件寫「這個任務還沒有資料集」

#### Scenario: 只帶一半

- **WHEN** 分別送出：只有來源檔、只有 `payload.dataset`、一份分類配兩個來源檔、只有證明文件
- **THEN** 前三次回 `400`，`errors` 有 `payload.dataset` 的 `incomplete_dataset`；第四次回 `400`，`code` 是 `incomplete_dataset` 或 `evidence_mismatch`；都沒有建立任務

## MODIFIED Requirements

### Requirement: 建立選項的內容、語言與標頭

成功回應的 `data` SHALL 依序列出四個大分類（`key`、名稱、`selection`、試標比例 `dryRunSampleRatio`、底下的輸出類型 `key`、名稱、設定宣告 `settings` 與一致性指標 `agreementMetric`）、兩個輸入類型（`key`、名稱、`inputFieldCount`、項目對名稱的退回名稱）、自動猜測的線索詞與還沒選輸入類型時的上限，以及十五個上限。名稱、設定宣告、指標名稱與退回名稱裡給人看的字隨 `Accept-Language`，其餘值不隨語言改變；回應帶 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`。

來源：規格 03-02 §選這個任務要產出什麼 第 1–4、12 條、§自動猜測輸入欄位 第 1、2 條、§任務名稱 第 2 條、§上傳資料集 第 2、8 條、§個資審查、§每一種輸出類型的設定欄位 第 4–7 條、§項目對名稱 第 4 條、§啟動設定 第 4–6 條、§標記說明 第 5 條、Q9、Q10、Q12、Q44；task-new-preview-advanced clarification Q15、Q17、Q18；clarification Q12；api-contract §getTaskCreationOptions；規格 05-02 §八種輸出類型各自的主指標與門檻 第 2 條（指標名稱與預設門檻的內容見 `iaa-metric-registry`）。

#### Scenario: 中文的建立選項

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 送出 `GET /api/v1/task-creation-options`
- **THEN** `data.categories` 依序是 `classification`「分類」`single`（`single_label`「單一標籤」、`multi_label`「多標籤」）、`regression`「回歸」`single`（`single_dimension`「單維度」、`multi_dimension`「多維度」）、`sequence`「序列」`multiple`（`sequence_tagging`「序列標註」、`entity_recognition`「實體辨識」、`relation_identification`「關係識別」）、`generation`「生成」`multiple`（`free_text`「自由文字」）
- **AND** 四個大分類的 `dryRunSampleRatio` 依序是 `0.12`、`0.15`、`0.15`、`0.18`
- **AND** `data.inputTypes` 依序是 `{"key": "single_item", "name": "單一項目", "inputFieldCount": 1, "itemNameFallbacks": null}` 與 `{"key": "item_pair", "name": "項目對", "inputFieldCount": 2, "itemNameFallbacks": ["句子 A", "句子 B"]}`
- **AND** `data.autoInputGuess` 是 `{"cues": ["text", "content", "sentence", "passage", "document", "body", "context"], "limitWithoutInputType": 1}`，`data.limits` 是 `{"taskNameMaxLength": 100, "datasetFileMaxBytes": 209715200, "datasetMinRecords": 2, "configFileMaxBytes": 1048576, "itemNameMaxLength": 100, "prefillDistinctValuesMax": 500, "guidelineTextMaxLength": 10000, "guidelineAttachmentsMaxCount": 10, "guidelineAttachmentMaxBytes": 20971520, "datasetFilesMaxCount": 10, "datasetTotalMaxBytes": 419430400, "datasetMaxRecords": 200000, "datasetRecordMaxBytes": 1048576, "datasetMaxColumns": 1000, "reviewBasisMaxLength": 500}`
- **AND** 回應標頭有 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`

#### Scenario: 英文的建立選項

- **WHEN** 同一位平台成員以 `Accept-Language: en` 送出同一個請求
- **THEN** 大分類名稱依序是 `Classification`、`Regression`、`Sequence`、`Generation`，輸入類型是 `Single item`、`Item pair`，`item_pair` 的 `itemNameFallbacks` 是 `["Sentence A", "Sentence B"]`，`entity_recognition` 的名稱是 `Entity Recognition`
- **AND** 所有 `key`、順序、`selection`、`dryRunSampleRatio`、`inputFieldCount`、線索詞與十五個上限都與中文回應相同；外層 `message` 是 `Success`

#### Scenario: 建立選項不帶任務列表的分組

- **WHEN** 平台成員送出 `GET /api/v1/task-creation-options`
- **THEN** 每一個輸出類型物件恰好只有 `key`、`name`、`settings` 與 `agreementMetric` 四個鍵，沒有 `group`

#### Scenario: 每一種輸出類型帶著設定宣告

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 讀取建立選項，查看 `sequence_tagging` 與 `free_text` 的 `settings`
- **THEN** `sequence_tagging` 是 `preview: "span_tagging"`、`rendersInput: true`、`rendersEvidence: false`、`showsPreviewTitle: false`、`previewOrder: 10`，`fields` 的 `key` 依序是 `entities`、`snap_unit`、`allow_bypass`，`rejectedKeys` 是一筆 `allow_overlapping`，`retiredKeys` 是空陣列
- **AND** `free_text` 是 `preview: "free_text"`、`rendersInput: true`、`rendersEvidence: true`、`previewOrder: 90`，`input_instruction` 的 `label` 是「輸入區說明」、`default` 是「請閱讀以下內容」、`maxLength` 是 100
- **AND** 八種輸出類型的 `previewOrder` 依序是序列標註 10、實體辨識 20、關係識別 30、單一標籤 40、多標籤 50、單維度 60、多維度 70、自由文字 90，`fields` 的最後一個都是 `allow_bypass`（`boolean`，`default: true`）

#### Scenario: 建立選項帶第二步的進階宣告

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 讀取建立選項
- **THEN** 每一種輸出類型的 `settings` 都有 `template`（物件或 `null`）、`prefill` 與 `entitySource` 三個鍵；`multi_label` 的 `label_options` 欄位有 `maxDepth: 8`、`maxNodes: 500`、`maxTextLength: 100`，`prefill` 是 `{"shapes": ["label_list", "label_paths"], "seeds": "label_options"}`
- **AND** `relation_identification` 的 `entitySource` 是 `{"key": "source_output", "outputType": "entity_recognition"}`、`prefill` 是 `{"shapes": ["triples"], "seeds": "relation_types"}`；其餘七種的 `entitySource` 都是 `null`
- **AND** `sequence_tagging` 與 `entity_recognition` 的 `prefill.shapes` 都是 `["spans"]`、`seeds` 是 `null`；`single_label` 是 `["label"]` 種 `label_options`；`single_dimension` 是 `["number"]`；`multi_dimension` 是 `["number_map"]` 種 `dimensions`；`free_text` 是 `["text"]`

#### Scenario: 設定宣告的字隨語言

- **WHEN** 平台成員以 `Accept-Language: en` 讀取建立選項
- **THEN** `free_text` 的 `input_instruction` 的 `label` 是 `Input section instruction`、`default` 是 `Read the following content`；`free_text` 的 `template` 不是 `null` 時，它的兩段說明也是英文；所有 `key`、`kind`、`required`、限制、數值預設值、`previewOrder`、`prefill` 與 `entitySource` 都與中文回應相同

### Requirement: 第一步不送出資料集且建立選項碰不到答案

建立選項的回應 MUST NOT 含任何使用者、任務、資料集或權限矩陣的內容；建立者在第一步到第四步上傳、預覽、指定用途、換資料列來源、設定標記方式、從資料集帶入、使用範本、上傳設定檔、在設定內容區儲存、在預覽上試標、填啟動設定與標記說明、加入附件與換步時，瀏覽器 MUST NOT 把資料集內容、設定檔、第二步的設定、說明或附件送到平台，平台也 MUST NOT 寫入任何任務、任務設定或資料集資料；只有按「建立任務」才送出建立請求，而且四個步驟的畫面送出的建立請求 MUST NOT 含資料集的紀錄。

來源：`AGENTS.md` Hard Rule 6；規格 03-02 §四個步驟 補充條「按建立任務之前不寫入」、§從資料集帶入預設值 警示框；規格 05-03 §匯入前的預覽只屬於匯入前 第 1、3 條；system-design §測試集答案隔離；clarification Q1。

#### Scenario: 以標記員身分讀建立選項取不到答案

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著）送出 `GET /api/v1/task-creation-options`，而那個任務的資料含標準答案 `gold_label`
- **THEN** 回應序列化後不含 `gold_label`、`answer`、`groundTruth`、`isTestItem` 或任何任務名稱與識別碼；`data` 只有四個設定鍵
- **AND** 任何輸出類型的 `fields` 與 `template` 都沒有 `show_reference` 或 `show_reference_to_annotator`

#### Scenario: 走完第一步與回上一步都不送出資料集

- **WHEN** 平台成員上傳兩個資料集檔案、指定用途、換資料列來源、點「下一步」再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 沒有任何請求的 body 含檔案內容或任一筆紀錄的值；除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求
- **AND** 之後讀任務列表，任務數與上傳前相同

#### Scenario: 第二步設定與試標都不送出

- **WHEN** 平台成員以有輸出欄位的資料集進入第二步、等帶入完成，改了標籤名稱、點一顆範本、上傳一個設定檔並按「儲存」、在預覽上試標、點「下一步」進第三步再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；之後讀任務列表，任務數與進第二步前相同

#### Scenario: 走到第四步按建立任務之前都不送出

- **WHEN** 平台成員走到第三步改了筆數與資料隔離，進第四步填兩組說明、上傳兩個附件、打開強制顯示，再回第三步又回第四步，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；按「建立任務」之後才恰好有一個 `POST /api/v1/tasks`

### Requirement: 建立請求的形狀

建立請求 SHALL 是 `multipart/form-data`：恰好一段 `payload`（四個步驟結果的 JSON，只認契約宣告的欄位）、可重複的 `annotatorAttachments` 與 `reviewerAttachments`，選填、各至多 10 段的 `datasetFiles` 與 `reviewEvidence`，加上必填的 UUID 標頭 `Idempotency-Key`。形狀不對回 `422 VALIDATION_FAILED` 並逐欄列出；整個請求超過總量上限回 `413 TASK_CREATE_REQUEST_TOO_LARGE`。兩者都 MUST NOT 寫入任何東西。

來源：api-contract §createTask Request、§錯誤；api-agent-rules A7；`AGENTS.md` Hard Rule 9。

#### Scenario: 缺少或寫錯重送識別

- **WHEN** 平台成員送出合法內容但沒有 `Idempotency-Key`；另一次 `Idempotency-Key` 是 `abc`
- **THEN** 兩次都回 `422 VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: payload 不合契約

- **WHEN** 平台成員分別送出：沒有 `payload` 段、兩段 `payload`、`payload` 不是 JSON、`payload` 多一個 `status: "published"` 欄位、`samplingValue` 是 `true`、多一個名為 `datasetFile` 的表單段
- **THEN** 每一次都回 `422 VALIDATION_FAILED`，`errors` 指出出錯的欄位或段；沒有一次建立任務

#### Scenario: 附件檔名不合法

- **WHEN** 平台成員送出一個檔名是 `../evil.pdf` 的標記員附件
- **THEN** 回 `422 VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: 請求超過總量上限

- **WHEN** 平台成員送出的整個請求比 `payload`、兩組附件、來源檔與證明文件四種上限的總和（1,002 MB）多 1 位元組
- **THEN** 回 `413`，`code` 為 `TASK_CREATE_REQUEST_TOO_LARGE`，什麼都沒寫入

#### Scenario: 來源檔的檔名或段數不合法

- **WHEN** 平台成員分別送出：11 個 `datasetFiles`、11 個 `reviewEvidence`、檔名是 `a:b.json` 的來源檔、`payload.dataset` 多一個 `note` 欄位
- **THEN** 每一次都回 `422 VALIDATION_FAILED`，什麼都沒寫入，回應沒有檔名

### Requirement: 建立前在平台端再檢查一次

新的建立（沒有 24 小時內的重送紀錄）SHALL 在寫入前以與畫面相同的規則再檢查一次第一步的選擇、欄位用途、抽樣筆數、說明與附件；任何一項不通過回 `400 TASK_CREATE_INVALID`，`errors` 每個問題一筆，只帶欄位路徑與規則代碼，MUST NOT 回送來的值或附件檔名。沒有帶資料集時，抽樣筆數以建立時宣告的總筆數核對；帶資料集時以平台數出來的總筆數核對，宣告的筆數不檢查也不採用。

來源：規格 03-02 §啟動設定 第 7 條、§標記說明 第 5、6 條、§卡控機制「每回合抽樣筆數是 0、負數，或不小於資料集總筆數」「附件不是 PDF…」、§邊界情況「第三步的筆數剛好等於資料集總筆數」；clarification Q1、Q12；api-contract §TaskCreateFields、§附件。

#### Scenario: 平台端擋下不在範圍內的抽樣筆數

- **WHEN** 平台成員不帶資料集，以 `datasetRecordCount: 100` 分別送出 `samplingValue` 為 `100`、`0`、`-3` 的建立請求
- **THEN** 三次都回 `400 TASK_CREATE_INVALID`，`errors` 恰好一筆 `{"location": "body", "field": "payload.samplingValue", "code": "out_of_range"}`（另有英文 `message`）；`samplingValue: 99` 時回 `201`

#### Scenario: 平台端擋下不合規則的第一步選擇

- **WHEN** 平台成員送出 `categories: ["classification"]`、`outputTypes: ["single_label", "multi_label"]`；另一次 `outputTypes` 有 `free_text` 而 `categories` 沒有「生成」；另一次 `inputType: "item_pair"` 而 `fieldRoles` 只有一個 `input`
- **THEN** 依序回 `400`，代碼分別是 `single_selection_exceeded`、`output_outside_category`、`input_count_mismatch`

#### Scenario: 錯誤不回送來的值

- **WHEN** 平台成員送出以「CANARY-NAME-4417」開頭、共 101 個字的名稱，`datasetRecordCount: 5000` 而 `samplingValue: 73519`，以及一個名為 `gold-answers-8830.gif` 的標記員附件
- **THEN** 回 `400`，`errors` 依序是 `payload.name` 的 `too_long`、`payload.samplingValue` 的 `out_of_range`、`annotatorAttachments.0` 的 `unsupported_format`；外層 `message` 與每一筆 `errors` 的 `field`、`code`、`message` 都找不到 `CANARY-NAME-4417`、`gold-answers-8830` 或 `73519`

#### Scenario: 平台端擋下不合規則的附件

- **WHEN** 平台成員分別送出：副檔名 `.gif` 的附件、副檔名 `.pdf` 但內容不是以 `%PDF-` 開頭的附件、0 位元組的 `.md`、20,971,521 位元組的 `.png`、標記員那一組 11 個合格附件、超過 10,000 字的審核說明
- **THEN** 每一次都回 `400 TASK_CREATE_INVALID`，代碼依序是 `unsupported_format`、`unsupported_format`、`unsupported_format`、`too_large`、`too_many_attachments`（`field` 是 `annotatorAttachments`）、`too_long`；每一次都沒有寫入任務或附件

#### Scenario: 接受的附件格式

- **WHEN** 平台成員在兩組附件裡各放一個 `.pdf`、`.PNG`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`，內容都與副檔名相符
- **THEN** 回 `201`

### Requirement: 建立時一次完成四件事並建出草稿

通過檢查的新建立 SHALL 在同一個動作裡寫入：任務（狀態草稿、抽樣筆數、資料隔離、強制顯示；最少標記者數取預設值 2）、建立者為生效中的專案負責人、第二步設定的第 1 版、兩組說明與附件的第 1 版指引（兩組都空也建）；回 `201`，`data` 恰有 `taskId` 與 `datasetRecordCount`；沒有帶資料集時後者是 `null`，任務沒有資料集。建立者以外的人 MUST NOT 因此得到任何任務角色。

來源：規格 03-02 §建立任務 第 1、8 條與補充條、§啟動設定 補充條、§標記說明 第 1–4 條、§邊界情況「第四步只上傳檔案…」「第四步只填說明…」；clarification Q5、Q13（task-new-create）；api-contract §Response（task-new-create）；本 change clarification Q6（最少標記者數初值 2）、Q10（在任務詳情查看的那一半由 `task-members`、`task-settings` 驗）。

#### Scenario: 建立出來的任務是草稿

- **WHEN** 平台成員以合法內容建立任務
- **THEN** 回 `201`；那個任務的狀態是草稿，名稱與送出的 `name` 相同，任務列表的回應裡它的狀態是草稿

#### Scenario: 建立成功後成為專案負責人

- **WHEN** 平台成員完成四步並建立成功（在任務詳情的成員管理查看見 `task-members`「建立成功後成為專案負責人」）
- **THEN** 那個任務恰好有一筆成員資格：建立者、角色專案負責人、狀態生效中
- **AND** 建立者的任務列表出現這個任務，那一列的 `canDelete` 是 `true`；另一位平台成員的任務列表沒有它

#### Scenario: 抽樣設定在任務詳情看到同一份

- **WHEN** 建立者在第三步把每回合抽樣筆數設成 7、關掉資料隔離，建立成功（在任務詳情查看見 `task-settings`「抽樣設定在任務詳情看到同一份」）
- **THEN** 那個任務保存的抽樣筆數是 7、資料隔離是關、最少標記者數是 2，建立者與建立時間記在任務上

#### Scenario: 標記說明存進任務

- **WHEN** 建立者在第四步的標記員那一組填了「先讀完整句」並上傳 `guide.pdf`，審核員那一組空著，建立成功（在任務詳情查看見 `task-settings`「標記說明存進任務」）
- **THEN** 那個任務的第 1 版指引：標記員那一組的說明是「先讀完整句」、附件恰好一個 `guide.pdf`（大小與內容和上傳的相同）；審核員那一組的說明是空字串、附件清單是空的

#### Scenario: 第四步整步可以空著

- **WHEN** 建立者走到第四步，什麼都不填就點「建立任務」
- **THEN** 建立成功；那個任務的第 1 版指引兩組說明都是空字串、兩組附件都是空的，強制顯示是關

#### Scenario: 只填標記員說明也可以

- **WHEN** 建立者只填了「標記說明內容」就點「建立任務」
- **THEN** 建立成功，審核員那一組是空的

#### Scenario: 只填審核員說明也可以

- **WHEN** 建立者只填了「審核說明內容」就點「建立任務」
- **THEN** 建立成功，標記員那一組是空的

#### Scenario: 只上傳檔案不填說明也可以

- **WHEN** 建立者在標記員那一組只上傳了一個附件、說明欄位空著，點「建立任務」
- **THEN** 建立成功，標記員那一組有那個附件、說明是空字串

#### Scenario: 第二步的設定存成第 1 版

- **WHEN** 平台成員送出單一標籤、標籤 `positive` 與 `negative`、`allow_bypass: true`、欄位 `text` 是輸入、`label` 是輸出、`source` 不使用、`datasetRecordCount: 100`
- **THEN** 那個任務的設定版本恰好一個、版本號 1；它記下大分類、輸入類型、輸出類型清單 `["single_label"]`、單一標籤的設定片段、欄位用途只有 `text` 與 `label` 兩個、資料集總筆數 100
- **AND** 以「單一標籤」篩選任務列表時這個任務在結果裡，以「多標籤」篩選時不在

### Requirement: 建立中途失敗就整件事回到原狀

建立過程中任何一步失敗（附件存不進去、寫入或確認失敗、資料庫無法連線，或匯入、定版、綁定失敗）時，系統 SHALL 不留下任務、設定版本、指引版本、成員資格、重送紀錄、資料集、版本或這一次的附件、來源檔與證明文件，回 `500 INTERNAL_ERROR`，回應 MUST NOT 帶任務 ID。

來源：規格 03-02 §建立任務 第 3 條、§卡控機制「建立過程中任何一步失敗」、Q19、S206；規格 05-03 §定版：要嘛全部完成，要嘛完全沒發生 第 10 條、Q17、05-03-S52；upload-storage「已確認的業務結果決定本批檔案的保留或回復」；api-contract §錯誤 `500`。

#### Scenario: 建立中途失敗就全部回到原狀

- **WHEN** 平台成員帶兩個附件送出合法的建立請求，寫入指引版本時資料庫丟出錯誤；另一次，第二個附件寫進共用儲存時失敗
- **THEN** 兩次都回 `500`，`code` 為 `INTERNAL_ERROR`、`data` 為 `null`；查看任務列表沒有多出任務，資料庫沒有任何新的任務、設定版本、指引版本、成員資格或重送紀錄，共用儲存裡沒有這一次的附件

#### Scenario: 失敗之後同一次建立可以再送

- **WHEN** 上一個情境的第一次失敗之後，平台成員以同一個 `Idempotency-Key` 與相同內容再送，這次資料庫正常
- **THEN** 回 `201`，建立恰好一個任務

#### Scenario: 建立任務失敗時不留資料

- **WHEN** 平台成員帶資料集建立任務，依序讓匯入、定版、綁定與確認的每一個寫入點各失敗一次
- **THEN** 每一次都回 `500 INTERNAL_ERROR`；沒有任務、資料集、版本、項目、受保護紀錄、稽核紀錄、來源檔、證明文件或附件留下
- **AND** 以同一個 `Idempotency-Key` 與相同內容再送，建立恰好一個任務

#### Scenario: 不知道有沒有成立時用同一個識別再送

- **WHEN** 確認時斷線而其實已經成立；另一次斷線而沒有成立；兩次都回 `500`，之後以同一個 `Idempotency-Key` 與相同內容再送
- **THEN** 第一種得到 `200` 與原本的任務，它的來源檔都在；第二種得到 `201`；兩種最後都恰好一個任務

### Requirement: 同一次建立的重送

同一個人在 24 小時內以同一個 `Idempotency-Key` 重送時：內容（`payload`，以及附件、來源檔與證明文件的檔名、大小、內容與順序）相同 SHALL 回 `200` 與原本那一個任務、什麼都不寫入；內容不同 SHALL 回 `409 TASK_CREATE_CONFLICT`，不建立新任務、MUST NOT 帶原本那一個的 ID。超過 24 小時當成新的建立。

來源：規格 03-02 §建立任務 第 5、6 條與補充條、§卡控機制 重送三列、S202、S208、S209；clarification Q11；api-contract §Response、§錯誤 `409`。

#### Scenario: 重送相同內容拿到原本那一個

- **WHEN** 平台成員以 key `K` 建立任務得到 `201` 與 `taskId` `T`，接著以 `K` 與完全相同的內容與附件重送
- **THEN** 重送回 `200`，`data` 是 `{"taskId": "T"}`、沒有 `Location`；資料庫只有一個任務，附件沒有多存一份

#### Scenario: 同時送出兩次同一次建立只建一個

- **WHEN** 平台成員以 key `K` 與相同內容同時送出兩個建立請求
- **THEN** 一個回 `201`、另一個回 `200`，兩者的 `taskId` 相同；資料庫只有一個任務

#### Scenario: 重送不同內容回報衝突

- **WHEN** 平台成員以 key `K` 建立任務得到 `201`，接著以 `K` 送出只把 `samplingValue` 從 12 改成 13 的內容；另一次內容相同但把兩個附件的順序對調
- **THEN** 兩次都回 `409`，錯誤外層 `code` 為 `TASK_CREATE_CONFLICT`、`data` 為 `null`，回應任何地方都沒有原本那一個任務的 ID；資料庫仍只有一個任務，它的抽樣筆數仍是 12

#### Scenario: 不同內容就算不合規則也是衝突

- **WHEN** 平台成員以 key `K` 建立任務後，以 `K` 送出 `samplingValue: 0` 的內容
- **THEN** 回 `409 TASK_CREATE_CONFLICT`，不是 `400`

#### Scenario: 重送超過二十四小時不保證同一個

- **WHEN** 平台成員以 key `K` 建立任務 `T`，24 小時又 1 秒後以 `K` 與相同內容重送
- **THEN** 回 `201`，`taskId` 不是 `T`；資料庫有兩個任務，`T` 仍在

#### Scenario: 不同的人用同一個識別各自建立

- **WHEN** 平台成員 A 與 B 各自以同一個 key `K` 送出不同內容
- **THEN** 兩者都回 `201`，各建一個任務，沒有衝突

#### Scenario: 帶資料集的重送

- **WHEN** 平台成員以 key `K` 帶兩個來源檔建立任務 `T`，接著以 `K` 重送：內容完全相同；兩個來源檔對調；只把一欄從可公開改成個資；換掉一份證明文件
- **THEN** 第一次重送回 `200`，`data` 是 `T` 與同一個總筆數，資料集沒有多一份；其餘三次都回 `409 TASK_CREATE_CONFLICT`，沒有 `T` 的 ID

#### Scenario: 升級前後的重送認得出來

- **WHEN** 升級前以 key `K` 由舊表單建立任務 `T`，升級後 24 小時內以 `K` 與相同內容重送
- **THEN** 回 `200` 與 `T`，沒有第二個任務

### Requirement: 建立的請求與回應碰不到答案

四個步驟的畫面送出的建立請求 MUST NOT 含資料集的任何一筆紀錄，只帶欄位名、用途、宣告的總筆數與設定；帶資料集的請求裡，標準答案與個資只進不出。建立的回應 SHALL 只有 `taskId` 與 `datasetRecordCount`，錯誤回應 MUST NOT 帶送來的值、附件檔名、說明文字或內部識別碼。審核員那一組說明與附件與標記員那一組分開保存，這個端點不回任何一組。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣 下方條列；規格 05-03 §匯入前的預覽只屬於匯入前 第 1 條；clarification Q1；api-contract §欄位遮蔽。

#### Scenario: 建立請求不帶資料集內容

- **WHEN** 平台成員上傳一個含 `gold_label` 欄、值為 `GOLD-CANARY-5521` 的資料集（`gold_label` 維持不使用），走完四步並點「建立任務」，記錄送出的請求
- **THEN** 建立請求的 `payload` 與附件裡找不到 `GOLD-CANARY-5521` 或任何一筆紀錄的值；`fieldRoles` 有 `gold_label: "unused"`，`datasetRecordCount` 是資料集的總筆數
- **AND** 之後那個任務保存的設定版本裡也找不到 `GOLD-CANARY-5521`

#### Scenario: 以標記員身分建立任務只拿回自己的任務 ID

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著），那個任務的審核員說明含 `REVIEW-CANARY-8812`；他建立一個新任務
- **THEN** 回應的 `data` 恰好是 `{"taskId": "<新任務的 ID>", "datasetRecordCount": null}`；整個回應找不到 `REVIEW-CANARY-8812`、任何說明文字、附件檔名或別的任務 ID

#### Scenario: 帶資料集建立時回應只有總筆數

- **WHEN** 平台成員帶三種受保護各一欄的資料集建立任務，值、欄位名稱、檔名與審查依據都帶記號；另一次因為切分不合法被拒絕
- **THEN** 成功的 `data` 恰有 `taskId` 與 `datasetRecordCount`；兩個回應都找不到記號，也沒有受保護的欄數、測試集或缺答案的筆數
