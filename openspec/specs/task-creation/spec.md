# task-creation Specification

## Purpose

新增任務精靈：有「建立新任務」權限的平台成員與系統管理員在這裡填基本資料、上傳並檢查資料集、指定欄位用途、選擇產出，再依序往下走到建立任務；建立選項由後端設定提供，資料集在建立之前只在建立者的瀏覽器裡處理。

## Requirements

### Requirement: 建立選項端點依建立新任務那一格放行

`GET /api/v1/task-creation-options` SHALL 在每一次呼叫都重新判定呼叫者系統角色的「建立新任務」（`task.create`）那一格，與 PRD 上限取交集；格開著回 `200`，格關閉、缺列或矩陣版本列缺漏回 `403 PERMISSION_DENIED`，沒有有效登入狀態回 `401 AUTH_REQUIRED`。判定 MUST NOT 讀任務角色，也 MUST NOT 受「檢視任務列表」那一格影響。

來源：PRD §權限矩陣「03 新增任務」；規格 03-02 §使用角色、§卡控機制 第 1、2 列與「權限每一次請求都重新看一次」；api-contract §getTaskCreationOptions。

#### Scenario: 平台成員與系統管理員取得建立選項

- **WHEN** 矩陣為初始狀態，平台成員、系統管理員與 Seeder 管理員各送出 `GET /api/v1/task-creation-options`
- **THEN** 三者都回 `200`，`success` 為 `true`，`data` 恰好有 `categories`、`inputTypes`、`autoInputGuess`、`limits` 四個鍵

#### Scenario: 建立新任務那一格關掉時回無權限

- **WHEN** 權限設定把平台成員的 `task.create` 關掉，他送出 `GET /api/v1/task-creation-options`；另一次，矩陣上沒有系統管理員 × `task.create` 那一列，系統管理員送出同一個請求
- **THEN** 兩次都回 `403`，錯誤外層 `success` 為 `false`、`code` 為 `PERMISSION_DENIED`、`data` 為 `null`，`message` 不含 `task.create` 或角色名稱

#### Scenario: 沒有登入時回需要登入

- **WHEN** 沒有 access cookie 送出 `GET /api/v1/task-creation-options`；另一次帶的是已停用帳號的 cookie
- **THEN** 兩次都回 `401`，`code` 為 `AUTH_REQUIRED`

#### Scenario: 打開那一格後下一個請求就通過

- **WHEN** 平台成員的 `task.create` 關掉時送出一次請求，接著權限設定把那一格打開，他再送一次
- **THEN** 第一次回 `403`，第二次回 `200`

#### Scenario: 檢視任務列表那一格與任務角色都不影響

- **WHEN** 平台成員的 `task.list.view` 關掉、`task.create` 開著，他在某個任務只有標記員角色，送出 `GET /api/v1/task-creation-options`
- **THEN** 回 `200`，內容與沒有任何任務角色的平台成員拿到的相同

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

### Requirement: 建立選項由設定提供並在啟動時驗證

大分類與輸出類型的對應、各大分類的選擇方式與試標比例、輸入類型與它需要的輸入欄位數與退回名稱、線索詞、每一種輸出類型的設定宣告、範本、帶入的形狀與實體來源，以及說明與附件的上限 SHALL 來自後端設定，調整它們 MUST NOT 需要改程式。設定只能引用名單裡的 key，每一種輸出類型恰好歸在一個大分類、恰好有一份宣告，試標比例大於 0 而且小於 1；不合規則時服務 MUST 在啟動時失敗，不在請求時才回錯誤。

來源：`AGENTS.md` Hard Rule 5；規格 03-02 §目標 第 2 條、§選這個任務要產出什麼 第 13 條、§每一種輸出類型的設定欄位 第 4、7、8 條、§設定檔工具 第 2 條、§階層標籤 第 11 條、§啟動設定 第 4 條、Q8、Q10、Q11；system-design §元件清單「設定」列；task-new-preview-advanced clarification Q6；clarification Q12。

#### Scenario: 退役的輸出類型不出現

- **WHEN** 平台成員分別以 `zh-TW` 與 `en` 讀取建立選項
- **THEN** 所有大分類底下的輸出類型 key 合起來恰好是 `single_label`、`multi_label`、`single_dimension`、`multi_dimension`、`sequence_tagging`、`entity_recognition`、`relation_identification`、`free_text` 八個，每個只出現一次

#### Scenario: 設定引用不在名單的輸出類型時服務起不來

- **WHEN** 以一份把 `legacy_type` 放進「分類」底下的設定建構建立選項
- **THEN** 建構失敗，錯誤列出 `legacy_type`；同樣地，名單裡有 key 沒有歸到任何大分類、或歸到兩個大分類、名稱缺一種語言、`selection` 不是 `single` 或 `multiple`、`inputFieldCount` 不是正整數、線索詞重複或不是小寫時建構都失敗

#### Scenario: 名單隨設定改變而不改程式

- **WHEN** 以一份只有一個大分類「分類」、底下只有 `single_label` 的替身設定與替身名單建構服務，平台成員讀取建立選項
- **THEN** `data.categories` 只有那一個大分類與那一個輸出類型

#### Scenario: 設定宣告不合規則時服務起不來

- **WHEN** 分別以下列設定宣告建構：少了 `free_text` 的宣告、多一份名單外的 `legacy_type`、某欄位的 `kind` 是 `rating`、`free_text` 的欄位 key 是 `show_reference`、`sequence_tagging` 的欄位 key 是 `allow_overlapping`、某欄位的英文標籤是空字串、兩種輸出類型的 `previewOrder` 相同、`single_label` 的預設標籤清單是空的
- **THEN** 每一次建構都失敗，錯誤列出全部問題，不是只列第一個

#### Scenario: 無法判定只宣告一處

- **WHEN** 以一份讓 `single_label` 自己也宣告 `allow_bypass` 欄位的設定宣告建構
- **THEN** 建構失敗；正式設定建構成功時，每一種輸出類型的 `fields` 恰好有一個 `allow_bypass`，而且在最後

#### Scenario: 進階宣告不合規則時服務起不來

- **WHEN** 分別以下列設定建構：`multi_label` 的範本是一棵 9 層的樹、`free_text` 的範本帶著 `show_reference_to_annotator`、某範本的英文說明是空字串、`label_tree` 欄位的 `maxNodes` 是 0、`prefill.shapes` 有 `sentence` 這個不在集合裡的值、`single_label` 的 `prefill.seeds` 指向不存在的欄位、`relation_identification` 的 `entitySource.outputType` 是它自己、`entitySource.key` 與自己的欄位 key 相同、`item_pair` 的 `itemNames` 只有一個
- **THEN** 每一次建構都失敗，錯誤列出全部問題

#### Scenario: 範本以輸出類型為鍵

- **WHEN** 以一份替身名單與替身宣告多一種 `sentiment_score`（欄位與互動和單維度相同，帶一份範本）建構服務，平台成員讀取建立選項
- **THEN** `sentiment_score` 的 `settings.template` 是那一份範本；沒有任何跨輸出類型的組合範本

#### Scenario: 試標比例不合規則時服務起不來

- **WHEN** 分別以下列設定建構：「分類」的 `dryRunSampleRatio` 是 `0`、是 `1`、是 `true`、是字串 `"0.12"`、缺少這個鍵
- **THEN** 每一次建構都失敗，錯誤指出那個大分類與 `dryRunSampleRatio`

#### Scenario: 試標比例隨設定改變而不改程式

- **WHEN** 以一份把「分類」的試標比例設成 `0.2` 的替身設定建構服務，使用者上傳 100 筆的資料集、只選「分類」，進入第三步
- **THEN** 建立選項的「分類」`dryRunSampleRatio` 是 `0.2`，第三步預填的筆數是 20

### Requirement: 建立選項端點的其他錯誤

這個端點 SHALL 只接受 `GET`；其他 method 回 `405 METHOD_NOT_ALLOWED`，`Accept-Language` 協商失敗回 `406 NOT_ACCEPTABLE`，讀權限矩陣失敗回 `500 INTERNAL_ERROR`，MUST NOT 把讀取失敗當成沒有權限回 `403`。端點沒有 path、query 或 body，未宣告的 query 參數 SHALL 被忽略。

來源：api-contract §錯誤、§Request；api-agent-rules A2、A8。

#### Scenario: 用 GET 以外的 method 呼叫

- **WHEN** 平台成員以 `POST` 呼叫 `/api/v1/task-creation-options`
- **THEN** 回 `405`，`code` 為 `METHOD_NOT_ALLOWED`

#### Scenario: 只接受不支援的語言

- **WHEN** 平台成員以 `Accept-Language: fr, en;q=0, zh-TW;q=0` 送出請求
- **THEN** 回 `406`，`code` 為 `NOT_ACCEPTABLE`

#### Scenario: 讀權限矩陣失敗

- **WHEN** 讀權限矩陣時資料庫丟出錯誤，平台成員送出請求
- **THEN** 回 `500`，錯誤外層 `code` 為 `INTERNAL_ERROR`、`data` 為 `null`，不是 `403`

#### Scenario: 未宣告的參數被忽略

- **WHEN** 平台成員送出 `GET /api/v1/task-creation-options?role=admin&categories=x`
- **THEN** 回 `200`，`data` 與不帶參數時完全相同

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

### Requirement: 進入新增任務時先確認權限再顯示精靈

使用者到達 `/task-management/task-new` 時，畫面 SHALL 先只顯示整頁骨架，拿到建立選項的 `200` 之後才顯示頁首主標題「新增任務」、副標題「依序完成四個步驟以建立標記任務」、四個步驟的進度指示（基本資料、標記設定檔、啟動設定、標記說明）與第一步；側欄目前位置 SHALL 是「任務管理」。網址 MUST NOT 帶任何查詢條件。

來源：規格 03-02 §四個步驟 第 1、2 條、S01；規格 03-01 §新增任務；規格 07-01 §目前位置 第 2 條；ui-design §頁面與路由。

#### Scenario: 四個步驟依序顯示

- **WHEN** 已登入的平台成員（`task.create` 開著）進入新增任務
- **THEN** 顯示「新增任務」與四個步驟的進度指示，依序是基本資料、標記設定檔、啟動設定、標記說明，停在第一步「基本資料」
- **AND** 側欄標示目前位置的是「任務管理」，網址是 `/task-management/task-new`

#### Scenario: 建立選項回來之前只有骨架

- **WHEN** 平台成員進入新增任務，建立選項的請求還沒有回應
- **THEN** 畫面上只有頁首與一張卡片的骨架，沒有進度指示、表單欄位或操作列

### Requirement: 沒有建立任務權限的人被帶回任務列表

「建立新任務」那一格不允許的人到達新增任務、而這個頁籤是這次到達才新開的時候，系統 SHALL 移除那個頁籤，以取代歷史紀錄的方式回到 `/task-management/task-list`，在任務列表頁首下方顯示一次「無權限建立任務」（英文 `You don't have permission to create tasks.`）；過程中 MUST NOT 顯示精靈的進度指示、表單或操作列。重新整理任務列表後那句說明不再出現。

來源：規格 03-02 §卡控機制 第 1、2 列、§邊界情況「沒有建立任務權限的人直接打開這一頁」、Q18、S03；規格 07-01 §進入模組的條件 第 3 條；規格 07-02 §權限或資料失效；clarification Q1–Q11（決議 3）。

#### Scenario: 沒有權限的人進不來

- **WHEN** 權限設定把平台成員的 `task.create` 關掉，他在網址列直接開 `/task-management/task-new`
- **THEN** 他停在 `/task-management/task-list`，頁首下方、工具列之上顯示一次「無權限建立任務」，沒有進到精靈
- **AND** 工作頁籤列沒有「新增任務」頁籤；按瀏覽器的上一頁不會回到新增任務

#### Scenario: 角色設定關掉建立新任務那一格的系統管理員也進不來

- **WHEN** 系統管理員的 `task.create` 被關掉，他從任務列表以外的頁面直接開 `/task-management/task-new`
- **THEN** 他停在任務列表，頁首下方顯示一次「無權限建立任務」

#### Scenario: 英文介面被帶回任務列表的說明

- **WHEN** 介面是英文，平台成員的 `task.create` 被關掉，他直接開 `/task-management/task-new`
- **THEN** 任務列表頁首下方顯示 `You don't have permission to create tasks.`

#### Scenario: 重新整理後說明不再出現

- **WHEN** 平台成員被帶回任務列表並看到「無權限建立任務」之後重新整理
- **THEN** 那句說明不再出現，網址沒有 query string

### Requirement: 已開著的新增任務頁籤失權時在頁籤內顯示無權限

新增任務的頁籤在這次到達之前就已開著（切回、依同一性切過去）而建立選項回 `401` 或 `403 PERMISSION_DENIED` 時，那個頁籤 SHALL 留著，內容區只顯示標題「無法開啟新增任務」、說明與「回任務列表」返回連結，MUST NOT 顯示頁首、進度指示、表單或操作列，也不給重試；使用者關掉這個頁籤時 MUST NOT 跳確認，保留的內容一併捨棄。

來源：規格 07-02 §權限或資料失效 第 1、3、5 條、07-02-S26、S28；規格 07-03 §無權限的畫面、§返回操作的去處 第 3 條；clarification Q1–Q11（決議 6）、Q16。

#### Scenario: 切回時沒有權限

- **WHEN** 平台成員在新增任務填了任務名稱後切到儀表板頁籤，閒置期間他的 `task.create` 被關掉，他點回新增任務頁籤
- **THEN** 頁籤還在、沒有自動關閉，內容區顯示「無法開啟新增任務」、說明「目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。」與「回任務列表」

#### Scenario: 切回已載入過的頁籤時發現失去權限

- **WHEN** 新增任務頁籤先前已載入過，閒置期間 `task.create` 被關掉，使用者切回它
- **THEN** 先顯示上次保留的第一步內容，重新取得建立選項回 `403` 後換成「無法開啟新增任務」的畫面，頁籤沒有自動關閉

#### Scenario: 失權的頁籤關掉時不確認

- **WHEN** 新增任務頁籤正顯示「無法開啟新增任務」，使用者點它的關閉按鈕
- **THEN** 頁籤直接關掉，沒有「離開此頁面？」；之後再從任務列表點「新增任務」（權限已恢復）時是空白的第一步

#### Scenario: 點回任務列表

- **WHEN** 使用者在「無法開啟新增任務」的畫面點「回任務列表」
- **THEN** 前往 `/task-management/task-list`；任務列表也擋下他時由那一頁依自己的規則再轉一次

### Requirement: 建立選項讀取失敗時顯示可重試的面板

第一次到達、建立選項因為失去權限以外的原因讀取失敗（`5xx`、網路錯誤）時，頁面 SHALL 顯示頁首與一個面板：標題「新增任務載入失敗」、說明「請重試或稍後再開啟新增任務。」與「重試」，MUST NOT 顯示進度指示、表單或操作列；重試送出中按鈕停用。切回已開著的頁籤時讀取失敗，SHALL 照舊顯示保留的內容。

來源：frontend-agent-rules F8；`design/system/ux-conventions.md` UXC-06；clarification Q17；ui-design §畫面狀態。

#### Scenario: 第一次到達時讀取失敗

- **WHEN** 平台成員進入新增任務，建立選項回 `503`
- **THEN** 頁首下方是「新增任務載入失敗」面板與「重試」，沒有表單；點「重試」後建立選項回 `200`，顯示空白的第一步

#### Scenario: 切回時讀取失敗仍保留內容

- **WHEN** 新增任務頁籤已填了任務名稱「情感分類」，使用者切走再切回，這次建立選項回 `503`
- **THEN** 畫面照舊顯示第一步與「情感分類」，沒有載入失敗面板

### Requirement: 任務名稱

任務名稱 SHALL 是單行必填欄位，提示文字「例：新聞標題情感分類」，最多 100 字並顯示「{n} / 100」計數；可以和其他任務重複，不檢查。名稱空白時「下一步」MUST NOT 可以點，但 MUST NOT 顯示紅字或錯誤框。

來源：規格 03-02 §任務名稱 第 1–4 條、§什麼時候才能離開第一步 第 1 條與補充條、§卡控機制「任務名稱為空」、Q22、S06。

#### Scenario: 任務名稱空白時不能前進

- **WHEN** 其他條件都已就緒，任務名稱是空的，使用者查看「下一步」
- **THEN** 「下一步」不能點，任務名稱欄沒有紅框，畫面上沒有任何紅字或頁首說明

#### Scenario: 任務名稱最多 100 字

- **WHEN** 使用者在任務名稱貼上 101 個字
- **THEN** 欄位只留前 100 個字，計數顯示「100 / 100」

#### Scenario: 名稱和既有任務相同也能前進

- **WHEN** 平台已有名為「情感分類」的任務，使用者把任務名稱填成「情感分類」，其餘條件都已就緒
- **THEN** 「下一步」可以點，沒有任何重複的提示

### Requirement: 上傳資料集

上傳區 SHALL 可以點也可以拖、可一次選多個檔案，說明文字「僅支援 JSON · 最大 200 MB · UTF-8」，上傳後仍留在原處可以繼續追加。每個接受的檔案一列，顯示檔名、大小、預覽按鈕與移除按鈕；所有接受的檔案合起來算同一個資料集。`.json` 檔是一行一筆的寫法時一樣讀得出紀錄。沒有任何檔案時「下一步」MUST NOT 可以點。

來源：規格 03-02 §上傳資料集 第 1–4、7 條與補充條、§卡控機制「沒有上傳任何資料集檔案」、§邊界情況「上傳了檔案又全部移除」「一行一筆的寫法」、S08、S09、S11、S13。

#### Scenario: 沒有資料集時不能前進

- **WHEN** 任務名稱與輸出類型都已選好，還沒上傳任何檔案，使用者查看「下一步」
- **THEN** 「下一步」不能點

#### Scenario: 移除所有檔案後回到不能前進

- **WHEN** 已上傳一個檔案且條件都通過，使用者把那個檔案移除
- **THEN** 「下一步」回到不能點，欄位預覽、清單標題下拉與標記清單預覽一起消失

#### Scenario: 一行一筆的寫法也讀得出來

- **WHEN** 上傳的 `.json` 裡是一行一筆（三個非空行各是一個物件，中間夾一個空白行），上傳完成
- **THEN** 正常解析成 3 筆紀錄，欄位預覽出現並寫「共 3 筆資料」

#### Scenario: 上傳區在上傳後仍然可見

- **WHEN** 已成功上傳一個檔案，查看上傳區
- **THEN** 上傳區還在，可以再拖入一個檔案，檔案列變成兩列

#### Scenario: 多個檔案合成一個資料集

- **WHEN** 使用者先後上傳兩個欄位集合相同、各有 3 筆的檔案
- **THEN** 欄位預覽寫「共 6 筆資料」，缺值的判斷涵蓋 6 筆

### Requirement: 不合格的檔案逐檔擋下

上傳的檔案 SHALL 逐一依副檔名、大小、編碼、JSON 內容、與已上傳檔案的相容性檢查；不合格的那一個檔案 MUST NOT 加入檔案列，在檔案列下方以一行說明指名那個檔案，已通過的其他檔案不受影響。編碼以嚴格 UTF-8 判斷：開頭的 UTF-8 BOM 去掉後照常處理，內容本來就含 U+FFFD 的合法 UTF-8 檔案 MUST NOT 被擋。

來源：規格 03-02 §上傳資料集 補充條、§卡控機制「不是 JSON」「超過 200 MB」「追加的檔案…不一致」「不是 UTF-8 編碼」、Q6、Q12、S10、S12、S18、S181；clarification Q1–Q11（決議 2、11）、Q15、Q19。

#### Scenario: 只收 JSON 的資料集

- **WHEN** 已有一個通過的檔案，使用者再上傳 `notes.txt`
- **THEN** `notes.txt` 沒有出現在檔案列，下方顯示「「notes.txt」：不支援此格式，請上傳 JSON 檔案（.json）」，原本那個檔案還在

#### Scenario: 資料集超過上限

- **WHEN** 使用者上傳一個 209715201 位元組的 `big.json`
- **THEN** 那一個檔案被擋下，顯示「「big.json」：檔案超過 200 MB 上限」，畫面在讀檔之前就顯示這句

#### Scenario: 資料集不是 UTF-8 時擋下

- **WHEN** 使用者上傳一個以 Big5 編碼、內容是合法 JSON 的 `big5.json`
- **THEN** 那一個檔案被擋下，顯示「「big5.json」不是 UTF-8 編碼，請轉成 UTF-8 後重新上傳」，沒有出現亂碼的欄位預覽，「下一步」不能點

#### Scenario: 帶 BOM 或含替代字元的 UTF-8 照常接受

- **WHEN** 使用者上傳一個開頭有 UTF-8 BOM 的檔案，和一個某個字串值含 `U+FFFD` 的合法 UTF-8 檔案
- **THEN** 兩個檔案都加入檔案列，第一個欄位名稱不含 BOM 字元

#### Scenario: 追加的檔案欄位不一致

- **WHEN** 已成功上傳一個欄位是 `id`、`text` 的檔案，使用者追加一個欄位是 `id`、`body` 的 `b.json`
- **THEN** `b.json` 被擋下，顯示「欄位不一致：「b.json」的欄位與已上傳的檔案不同」，原本的檔案與欄位預覽不受影響

#### Scenario: 擋下的說明在下一次選取檔案時換掉

- **WHEN** 上一次選取時 `notes.txt` 被擋下，使用者再選取一個合格的檔案
- **THEN** 「notes.txt」那一行說明消失，只剩這一次選取的結果

### Requirement: 讀取中的檔案顯示進度並可取消

檔案依選取順序一個一個讀取；讀取中的那一列 SHALL 立刻出現並顯示進度條與「讀取中 {p}%」，進入剖析後顯示「分析中…」，讀完後換成完成的樣式。讀取中預覽按鈕停用，按移除按鈕就取消那個檔案、不留任何說明；有檔案在讀取時「下一步」MUST NOT 可以點，資料條件的說明也先不出現。讀取意外失敗時那一列移除並顯示「「{檔名}」無法讀取，請重新上傳」。

來源：規格 03-02 §上傳資料集；clarification Q14；ui-design §Web Worker 的讀取狀態。

#### Scenario: 讀取中顯示進度

- **WHEN** 使用者拖入一個 150 MB 的合格檔案
- **THEN** 檔案列立刻多一列，檔名下方有進度條與「讀取中 {p}%」，預覽按鈕停用，「下一步」不能點，頁首沒有說明

#### Scenario: 讀取中按移除就取消

- **WHEN** 一個檔案正在讀取，使用者按那一列的移除按鈕
- **THEN** 那一列消失，沒有任何錯誤說明；排在它後面的檔案照常讀完

#### Scenario: 讀取意外失敗

- **WHEN** 讀取 `a.json` 的過程意外中止
- **THEN** `a.json` 那一列移除，檔案列下方顯示「「a.json」無法讀取，請重新上傳」

### Requirement: 預覽單一檔案的第一筆紀錄

點檔案列本身或它的預覽按鈕 SHALL 開啟接近滿視窗的唯讀視窗，標題「資料集預覽」，顯示那個檔案第一筆紀錄的原始 JSON；長字串在寬度內換行、不出現橫向捲軸，內容太長在視窗內上下捲。取不出紀錄時依序退回那個檔案自己最佳的資料列來源、再退回原始根節點，視窗 MUST NOT 是空的。關閉按鈕、`Esc` 或點視窗外面都關掉它，焦點回到觸發處。

來源：規格 03-02 §上傳資料集 第 5、6 條與補充條「預覽退路」、S14；ui-design §單檔預覽視窗。

#### Scenario: 預覽單一檔案的第一筆

- **WHEN** 已上傳一個檔案，使用者點那一列的預覽按鈕
- **THEN** 開啟接近滿視窗的視窗，顯示那個檔案第一筆紀錄的原始內容，內容不能編輯
- **AND** 點視窗外面後視窗關閉，焦點回到那個預覽按鈕

#### Scenario: 點檔案列本身也開預覽

- **WHEN** 使用者點某一個已讀完的檔案列的檔名
- **THEN** 開啟同一個預覽視窗，內容是那個檔案的第一筆紀錄

#### Scenario: 取不出紀錄時退回原始根節點

- **WHEN** 目前資料列來源是 `data.items`，某個檔案在這個來源與它自己的候選都取不出紀錄，使用者預覽它
- **THEN** 視窗顯示那個檔案的原始根節點，不是空白

### Requirement: 資料列來源

上傳後系統 SHALL 自動找出可以當成紀錄清單的陣列（含包在物件裡與多層的寫法）並預設選最合適的那一個。有兩個以上候選時欄位預覽上方出現可以切換的下拉，每個選項寫出位置與筆數，旁邊寫「偵測到 {n} 個候選陣列」；只有一個候選時下拉 MUST NOT 可以點。完全找不到時顯示「找不到資料列：JSON 中沒有可辨識的物件陣列」並擋下前進。換來源後取不出紀錄的檔案 SHALL 逐檔提示、不算進總筆數，換到都取得出的來源後提示解除。

來源：規格 03-02 §資料列來源 第 1–6 條、§卡控機制「完全偵測不到可用的紀錄清單」、§邊界情況「JSON 整份就是一個陣列」「紀錄包在物件的某個鍵底下」、S15–S17；clarification Q1–Q11（決議 2）。

#### Scenario: 找不到可用的資料列

- **WHEN** 上傳的 JSON 是 `{"title": "x", "count": 3}`，上傳完成
- **THEN** 顯示「找不到資料列：JSON 中沒有可辨識的物件陣列」，沒有欄位預覽表格，「下一步」不能點

#### Scenario: 多個候選資料列來源

- **WHEN** 上傳的 JSON 是 `{"train": [3 個物件], "test": [2 個物件]}`，查看欄位預覽上方
- **THEN** 出現可以切換的下拉，選項寫出 `train · 3 筆` 與 `test · 2 筆`，旁邊寫「偵測到 2 個候選陣列」

#### Scenario: 只有一個候選時下拉不能點

- **WHEN** 上傳的 JSON 整份就是一個物件陣列，查看那個下拉
- **THEN** 下拉不能點，選項是那個陣列與它的筆數

#### Scenario: 換來源後取不出紀錄的檔案被指名

- **WHEN** 兩個檔案在 `train` 底下都有紀錄，但只有 `a.json` 有 `test`；使用者把資料列來源換成 `test`
- **THEN** 顯示「「b.json」在資料列來源「test」下取不出紀錄，這個檔案的資料不算進總筆數」，總筆數只算 `a.json` 的 `test`
- **AND** 換回 `train` 後那句提示消失

### Requirement: 資料集至少要 2 筆

合併後、在目前資料列來源下的紀錄少於 2 筆時，「下一步」MUST NOT 可以點，資料列來源那一列與頁首 SHALL 顯示「資料集至少要 2 筆資料，目前只有 {n} 筆」。剛好 2 筆時不擋。

來源：規格 03-02 §上傳資料集 補充條、§什麼時候才能離開第一步 第 4 條與補充條、§卡控機制「資料列少於 2 筆」、§邊界情況「資料集只有 1 筆」、Q9、S180。

#### Scenario: 資料集只有一筆時在第一步擋下

- **WHEN** 上傳的資料集只有 1 筆資料列，使用者完成第一步其餘欄位後查看「下一步」
- **THEN** 不能點，資料列來源那一列與頁首都顯示「資料集至少要 2 筆資料，目前只有 1 筆」

#### Scenario: 剛好兩筆不擋

- **WHEN** 上傳的資料集剛好 2 筆，其餘條件都已就緒
- **THEN** 「下一步」可以點，沒有筆數的說明

### Requirement: 欄位預覽

有至少一個讀完的檔案而且取得出紀錄時，上傳區下方 SHALL 立刻出現欄位預覽，不必點按鈕：表格只顯示前 2 筆，欄位是目前來源所有紀錄第一層鍵的聯集，表頭是原始鍵名與型別摘要（字串、數字、布林、陣列、物件、混合，全空顯示「—」），提示列寫資料總筆數。陣列或物件的格子顯示摘要，滑過去看得到原始內容；還沒指定用途的欄，格子文字是淡色。

來源：規格 03-02 §欄位預覽與欄位的用途 第 1–5 條、§資料欄位「欄位的用途」、§邊界情況「不同紀錄的欄位不完全一樣」「有時是字串有時是數字」、S19、S20、S32。

#### Scenario: 欄位預覽自動出現

- **WHEN** 使用者剛上傳成功一個 5 筆的檔案，不點任何按鈕
- **THEN** 上傳區下方出現欄位預覽表格，表格只有 2 列資料，提示列寫「共 5 筆資料」

#### Scenario: 欄位是所有紀錄的聯集

- **WHEN** 資料集第 4 筆才有 `note` 鍵，查看欄位預覽的欄位
- **THEN** `note` 也是一欄；把它指定為輸入後，回饋寫出缺它的筆數

#### Scenario: 型別混用顯示混合

- **WHEN** 某個欄位有時是字串有時是數字，查看它的型別摘要
- **THEN** 顯示「混合」

### Requirement: 欄位用途與缺值回饋

每一欄表頭下方 SHALL 有用途下拉，選項是 `— 不使用 —`、`Evidence（背景）`、`Input（輸入）`、`Output（輸出）`，可存取名稱是「角色：{欄名}」，預設「不使用」。缺值看全部紀錄：沒有這個鍵、`null`、空字串或只有空白、空陣列、空物件；`0` 與 `false` 算有值。輸入或背景有缺值時顯示紅色「{m}/{t} 筆缺值」與前幾筆的 `id` 或列號並擋下前進；全部有值顯示綠色「全部 {t} 筆有值」；輸出顯示藍色「{p}/{t} 筆有預標記」且不擋。

來源：規格 03-02 §欄位預覽與欄位的用途 第 6–10 條與補充條、§卡控機制「任一輸入或背景欄位有缺值」「輸出欄位有缺值」、§邊界情況「0 或 false」「全部是空陣列」、Q13、Q14、S26–S31、S35。

#### Scenario: 輸入欄位有缺值時擋下

- **WHEN** 某個輸入欄位 `text` 有 3 筆缺值（第 2、5、9 筆，紀錄沒有 `id`），查看第一步
- **THEN** 「下一步」不能點；那一欄下方顯示紅色「3/10 筆缺值」與「如：#2、#5、#9」，頁首也顯示一次「輸入欄位「text」有 3 筆缺值，請補齊資料或把它改成「不使用」」

#### Scenario: 背景欄位全部有值時顯示確認

- **WHEN** 某個欄位被指定為背景且 10 筆都有值，查看那一欄的回饋
- **THEN** 綠色「全部 10 筆有值」，不擋前進

#### Scenario: 背景欄位有缺值時擋下

- **WHEN** 某個背景欄位 `context` 有 2 筆缺值，查看第一步
- **THEN** 「下一步」不能點；欄位下方顯示紅色「2/10 筆缺值」與有問題的紀錄，頁首也顯示一次「背景欄位「context」有 2 筆缺值，請補齊資料或把它改成「不使用」」

#### Scenario: 輸出欄位有缺值不擋

- **WHEN** 某個輸出欄位 20 筆中有 10 筆沒有值，其餘條件都已就緒，使用者點「下一步」
- **THEN** 可以前進；那一欄顯示藍色「10/20 筆有預標記」

#### Scenario: 零與否算有值

- **WHEN** 某個輸入欄位的值全部是 `0`；另一次全部是 `false`
- **THEN** 兩次都是綠色確認，不是缺值錯誤

#### Scenario: 空陣列算缺值

- **WHEN** 某個欄位的值全部是空陣列，使用者把它指定為輸入
- **THEN** 顯示缺值錯誤並擋下前進

#### Scenario: 改回不使用就解除阻擋

- **WHEN** 某個輸入欄位有缺值而擋住了前進，使用者把那一欄改成「不使用」
- **THEN** 那一欄的錯誤與頁首的說明立刻消失；其餘條件成立時「下一步」立刻可以點

### Requirement: 欄位用途的重設與依來源保存

檔案清單是空的時候上傳（第一次上傳，或全部移除後再上傳）就是重新上傳；重新上傳或移除任一檔案時，所有來源的欄位用途 SHALL 重設、所有欄位回到「沒有指定過」，接著依自動猜測的規則重新猜一次。已有檔案時追加一個相容的檔案不是重新上傳：用途 MUST NOT 重設，缺值與覆蓋率改以合併後的全部紀錄重算。換資料列來源時，各來源已指定的用途各自記著，換回來自動還原；檢查只看目前的來源。

來源：規格 03-02 §欄位預覽與欄位的用途 第 11、12 條、S36、S37。

#### Scenario: 重新上傳後欄位用途重設

- **WHEN** 使用者已把 `label` 指定為輸出、`meta` 指定為背景，然後移除檔案並重新上傳一個有 `text`、`label`、`meta` 的資料集
- **THEN** `label` 與 `meta` 回到「不使用」，`text` 重新取得輸入

#### Scenario: 切換資料列來源保留各自的用途

- **WHEN** 使用者在來源 A 把 `q` 指定為背景，切到來源 B 把 `x` 指定為輸入，再切回來源 A
- **THEN** `q` 仍是背景；切到 B 時 `x` 仍是輸入

#### Scenario: 移除其中一個檔案也重設用途

- **WHEN** 已上傳 `a.json` 與 `b.json`（欄位都是 `id`、`text`、`label`），使用者把 `label` 指定為輸出、`text` 改成「不使用」，然後移除 `b.json`
- **THEN** `label` 回到「不使用」，`text` 重新取得輸入

#### Scenario: 追加相容的檔案不重設用途

- **WHEN** 已上傳 `a.json`（`id`、`text`、`label`，3 筆），使用者把 `label` 指定為輸出、`text` 改成「不使用」，再追加欄位相同、3 筆的 `b.json`
- **THEN** `label` 仍是輸出、`text` 仍是「不使用」；提示列寫「共 6 筆資料」，`label` 的覆蓋率以 6 筆計算

### Requirement: 自動猜測只指定輸入

欄名（不分大小寫）含建立選項線索詞任一個的欄位，SHALL 依原始出現順序被指定為輸入，讓輸入欄位總數最多到目前輸入類型需要的數量（還沒選輸入類型時依建立選項的上限）；超出上限與沒命中的維持「不使用」。猜測只作用在還沒指定過用途的欄位（自動猜過或手動選過都算指定過），在三個時點執行：重新上傳或移除檔案後、第一次換到某個資料列來源時、選擇或改變輸入類型時；MUST NOT 收回已指定的輸入。平台 MUST NOT 自動把任何欄位指定為背景或輸出，欄名像答案（例如含 `gold`）也一樣。

來源：規格 03-02 §自動猜測輸入欄位 第 1–5 條與警示框、§卡控機制「欄位名稱像是答案」、§邊界情況「多個線索」「還沒選輸入類型」「gold_label」、Q15、S21–S23、S33、S34；`AGENTS.md` Hard Rule 6。

#### Scenario: 欄名像輸入的欄位自動指定為輸入

- **WHEN** 資料集有一欄叫 `text`，其餘欄名都沒有線索，欄位預覽完成初始化
- **THEN** `text` 那一欄的用途已經是「Input（輸入）」，不必點任何東西

#### Scenario: 不自動猜測背景與輸出

- **WHEN** 資料集有 `gold_label`、`answer`、`gold_entities` 三欄，欄位預覽完成初始化
- **THEN** 三欄的用途都是「不使用」，沒有任何一欄是輸出或背景；標記清單預覽與清單標題下拉都不含它們

#### Scenario: 自動猜測不覆寫手動指定

- **WHEN** 使用者已手動把 `context` 指定為背景，之後選了輸入類型讓欄位預覽重新初始化
- **THEN** `context` 仍然是背景

#### Scenario: 多個欄名都命中線索

- **WHEN** 資料集依序有 `text` 與 `content` 兩欄，輸入類型是單一項目，欄位預覽完成初始化
- **THEN** 只有 `text` 成為輸入，`content` 維持「不使用」

#### Scenario: 還沒選輸入類型時只猜一個

- **WHEN** 資料集有兩欄都命中線索，還沒選輸入類型，欄位預覽完成初始化
- **THEN** 只有一欄成為輸入

#### Scenario: 選了項目對時補猜沒指定過的欄位

- **WHEN** 資料集依序有 `text`、`content`、`meta`，還沒選輸入類型時 `text` 已被猜成輸入；使用者選「項目對」
- **THEN** `content` 成為輸入，`text` 仍是輸入，`meta` 仍是「不使用」

#### Scenario: 改回單一項目時不收回輸入

- **WHEN** 輸入類型是項目對，`text` 與 `content` 都是輸入；使用者改選「單一項目」
- **THEN** 兩欄仍都是輸入，表格下方與頁首顯示輸入欄位數量不符的說明

#### Scenario: 手動改成不使用的欄位不再被猜

- **WHEN** 還沒選輸入類型時 `text` 被猜成輸入，使用者把它改成「不使用」，接著選「單一項目」
- **THEN** `text` 仍是「不使用」，沒有任何欄位被重新指定為輸入

### Requirement: 輸入欄位數量與輸入類型必填

離開第一步 SHALL 已選輸入類型，而且輸入欄位的數量恰好等於那個輸入類型需要的數量（單一項目 1 個、項目對 2 個）。沒選輸入類型時，輸入類型那一組下方與頁首顯示「請先選擇輸入類型」；數量不符時，表格正下方與頁首顯示要指定幾個與目前幾個。

來源：規格 03-02 §什麼時候才能離開第一步 第 3、5 條與補充條、§卡控機制「還沒選輸入類型」「輸入欄位不是恰好 1／2 個」、Q4、S24、S25、S179；clarification Q1–Q11（決議 2）。

#### Scenario: 輸入欄位數量不符輸入類型

- **WHEN** 輸入類型是單一項目，使用者指定了兩個輸入欄位，查看第一步
- **THEN** 「下一步」不能點，表格下方與頁首都顯示「輸入類型是「單一項目」，請恰好指定 1 個輸入欄位（目前 2 個）」

#### Scenario: 項目對需要兩個輸入欄位

- **WHEN** 輸入類型是項目對，只指定了一個輸入欄位，查看第一步
- **THEN** 「下一步」不能點，表格下方與頁首都顯示「輸入類型是「項目對」，請恰好指定 2 個輸入欄位（目前 1 個）」

#### Scenario: 沒選輸入類型時不能前進

- **WHEN** 第一步已填任務名稱、已選輸出類型、資料集通過檢查，但沒有選輸入類型，查看「下一步」
- **THEN** 不能點，輸入類型那一組下方與頁首都顯示「請先選擇輸入類型」

### Requirement: 第一步的說明即時出現且頁首只列第一個

資料條件（輸入類型、找不到資料列、少於 2 筆、輸入欄位數量、缺值）的說明 SHALL 不必點「下一步」就出現：在至少一個檔案讀完、而且沒有檔案在讀取時才計算，在欄位下方與頁首各顯示一次；頁首只列第一個沒過的條件，依輸入類型、找不到資料列、少於 2 筆、數量、表格順序第一個缺值欄位排列。被擋下的檔案只在檔案列下方說明，MUST NOT 進頁首。剛進頁時 MUST NOT 有任何紅字。

來源：規格 03-02 §什麼時候才能離開第一步 補充條、Q22；clarification Q18。

#### Scenario: 剛進頁時沒有任何說明

- **WHEN** 使用者剛進入第一步，什麼都沒填
- **THEN** 畫面上沒有頁首說明，也沒有任何紅字；「下一步」不能點

#### Scenario: 多個條件沒過時頁首只列第一個

- **WHEN** 上傳一個只有 1 筆的檔案，沒有選輸入類型
- **THEN** 頁首說明只有一句「請先選擇輸入類型」；資料列來源那一列仍顯示「資料集至少要 2 筆資料，目前只有 1 筆」
- **AND** 選了輸入類型之後，頁首換成「資料集至少要 2 筆資料，目前只有 1 筆」

#### Scenario: 被擋下的檔案不進頁首

- **WHEN** 輸入類型已選，使用者上傳一個合格的 5 筆檔案與一個不是 UTF-8 的檔案
- **THEN** 不是 UTF-8 的那個只在檔案列下方說明；頁首沒有編碼的說明

#### Scenario: 沒選輸出類型時不能前進

- **WHEN** 其他條件都已就緒，沒有選任何輸出類型，查看「下一步」
- **THEN** 不能點，畫面上沒有任何紅字或頁首說明

### Requirement: 清單標題

資料列來源那一列下方 SHALL 有「標記清單標題欄位（清單標題）」下拉，預設「自動（依資料形狀）」；選項只有自動、目前來源用途是輸入或背景的欄位，以及叫 `id` 而用途不是輸出的欄位，用途是輸出的欄位 MUST NOT 出現。表格下方的「標記清單預覽」立刻列出前 3 筆的標題；選了某一欄時超過 40 字截斷加「…」、空的顯示「（空白）」。已選的欄位不再合法時退回自動，並顯示「原本選定的欄位已不可用，清單標題已改回自動。」直到重新選一次或移除所有檔案；`id` 改成「不使用」仍算合法。

來源：規格 03-02 §清單標題 第 1–11 條、§卡控機制「清單標題的選項」「已選的清單標題欄位失效」、§邊界情況「清單標題選了 id」兩列、Q1、Q16、S38–S43。

#### Scenario: 清單標題只列得出輸入與背景

- **WHEN** 資料集有用途是輸入的 `text`、背景的 `context`、輸出的 `gold_label`，以及不使用的 `id` 與 `meta`，使用者開啟清單標題下拉
- **THEN** 選項只有「自動（依資料形狀）」、`text`、`context` 與 `id`；沒有 `gold_label` 與 `meta`

#### Scenario: 清單標題預覽顯示前三筆

- **WHEN** 使用者在清單標題選了輸入欄位 `text`，查看「標記清單預覽」
- **THEN** 立刻顯示前 3 筆 `text` 的值，一筆一行，在欄位預覽表格下方

#### Scenario: 清單標題的欄位失效後回到自動

- **WHEN** 清單標題已選輸入欄位 `text`，使用者把那一欄改成「不使用」
- **THEN** 清單標題回到「自動（依資料形狀）」並顯示「原本選定的欄位已不可用，清單標題已改回自動。」，預覽改以自動呈現

#### Scenario: id 改成輸出時清單標題回到自動

- **WHEN** 清單標題選的是 `id`，使用者把 `id` 改成輸出
- **THEN** 清單標題回到「自動」並顯示同一句提示

#### Scenario: 失效提示會一直留著

- **WHEN** 清單標題剛因為欄位失效而退回自動，使用者繼續改其他欄位的用途
- **THEN** 那個提示還在；重新選一次清單標題後消失；另一次改為移除所有檔案後也消失

#### Scenario: id 改成不使用時清單標題不變

- **WHEN** 清單標題選的是 `id`，使用者把 `id` 改成「不使用」
- **THEN** 清單標題維持 `id`，不退回自動，沒有提示

#### Scenario: 選定欄位的標題截斷與空白

- **WHEN** 清單標題選了 `text`，第 1 筆的 `text` 有 60 個字、第 2 筆是空字串
- **THEN** 預覽第 1 行是前 40 個字加「…」，第 2 行是「（空白）」

### Requirement: 對話串欄位

輸入欄位在前幾筆紀錄是非空的物件陣列、而且有子欄位在所有元素都是字串時，表格下方 SHALL 出現「對話串欄位 ({欄名})」確認區：勾選項「以對話串呈現此輸入欄位」已勾，文字、發言者、發言編號依偵測預填，回覆對象預設不使用且 MUST NOT 被預填；沒有合格候選時不顯示回覆對象下拉。取消勾選就是取消提議，之後換資料集也不再預填；對應變得不合法時重新偵測，回覆對象失效只清它。輸入類型是項目對時不提議。

來源：規格 03-02 §對話串欄位 第 1–11 條與補充條、§卡控機制「建立者取消對話串提議」、§邊界情況「回覆對象是空值」「已確認對話串後換掉資料集」「取消了提議之後又換資料集」、S44–S50；clarification §移出本次的驗收標準。

#### Scenario: 對話串欄位的確認區

- **WHEN** 輸入欄位 `turns` 是物件陣列，每則都有字串的 `text` 與 `speaker`，欄位預覽完成初始化
- **THEN** 表格下方出現「對話串欄位 (turns)」，勾選項已勾，文字欄位是 `text`、發言者欄位是 `speaker`

#### Scenario: 不是物件陣列就不提議對話串

- **WHEN** 輸入欄位是字串，欄位預覽完成初始化
- **THEN** 不出現對話串確認區

#### Scenario: 不預填回覆對象

- **WHEN** 物件陣列裡有一個合格的回覆對象候選 `reply_to`，查看回覆對象那個下拉
- **THEN** 預設是「不使用」，系統沒有替建立者選

#### Scenario: 回覆對象留空就是根發言

- **WHEN** 建立者把回覆對象對應到 `reply_to`，某一則發言的 `reply_to` 在資料裡是 `null`
- **THEN** 第一步保留這個對應，那一則不算缺值、不擋前進（那一則在下游以根發言呈現、不縮排，移交 #760 驗收）

#### Scenario: 沒有候選就不顯示回覆對象

- **WHEN** 物件陣列裡沒有任何合格的回覆對象候選，查看確認區
- **THEN** 沒有回覆對象那個下拉，其餘三個下拉都在

#### Scenario: 取消對話串提議後不再自動提議

- **WHEN** 建立者已取消對話串提議，接著移除所有檔案、重新上傳一個同樣是物件陣列的資料集
- **THEN** 勾選項沒有勾，四個下拉停用，不再自動預填

#### Scenario: 回覆對象失效時只清它

- **WHEN** 已確認四個對應，換資料列來源後回覆對象那個子欄位不再合法
- **THEN** 只有回覆對象被清空，文字、發言者與發言編號保留

#### Scenario: 項目對不提議對話串

- **WHEN** 輸入類型是項目對，兩個輸入欄位之一是符合條件的物件陣列
- **THEN** 不出現對話串確認區

### Requirement: 選這個任務要產出什麼

三組選擇 SHALL 依序是「大分類（可多選）」「輸入類型（單選）」「輸出類型」，沒有外層標題，輸出類型的標題不寫選擇方式。大分類與輸入類型永遠看得到；沒選大分類時輸出類型只顯示灰色「請先選擇大分類」；選一個直接列它的輸出類型、不加子標題，選兩個以上依大分類順序分組並加子標題。各大分類依建立選項的 `selection` 單選或多選，跨大分類可同時選；取消大分類時那一組與已選的一起消失。輸入類型 MUST NOT 過濾大分類或輸出類型。

來源：規格 03-02 §選這個任務要產出什麼 第 1–11、13 條與補充條、§資料欄位「大分類」「輸入類型」「輸出類型」、§邊界情況「先選了分類再選回歸」「取消序列」、Q2、Q3、S51–S59、S184；Ready gate 落差第 9 條。

#### Scenario: 三組選擇沒有外層標題

- **WHEN** 使用者在第一步查看「要產出什麼」那一區的標題
- **THEN** 大分類、輸入類型、輸出類型三組各自顯示「大分類（可多選）」「輸入類型（單選）」「輸出類型」，沒有「任務類型」或「請選擇任務類型」

#### Scenario: 沒有選大分類時不顯示輸出類型

- **WHEN** 使用者剛進第一步，查看輸出類型那一區
- **THEN** 顯示灰色提示「請先選擇大分類」，沒有任何選項

#### Scenario: 選一個大分類不加分組標題

- **WHEN** 使用者只選了「序列」，查看輸出類型那一區
- **THEN** 直接顯示序列標註、實體辨識、關係識別，沒有分組標題

#### Scenario: 選兩個以上大分類要分組

- **WHEN** 使用者選了「分類」與「序列」，查看輸出類型那一區
- **THEN** 依「分類」「序列」順序分兩組顯示，各有子標題

#### Scenario: 取消大分類時已選的輸出類型一起消失

- **WHEN** 使用者在「序列」底下選了實體辨識與關係識別，取消「序列」
- **THEN** 那一組選項消失，已選的也一起取消；再選回「序列」時兩個都沒有選

#### Scenario: 分類與回歸同組只能選一個

- **WHEN** 使用者已在「分類」底下選了單一標籤，選同一組的多標籤
- **THEN** 單一標籤自動取消，只留多標籤

#### Scenario: 分類與回歸各自保留一個

- **WHEN** 使用者已在「分類」底下選了單一標籤，再選「回歸」底下的單維度
- **THEN** 兩個都留著，各組一個

#### Scenario: 序列可以同時選多個

- **WHEN** 使用者在「序列」底下選了實體辨識，再選關係識別
- **THEN** 兩個都留著

#### Scenario: 跨大分類可以同時選

- **WHEN** 使用者選了「分類」與「序列」兩個大分類，各選一個輸出類型
- **THEN** 兩個都留著

#### Scenario: 選項目對時大分類與輸出類型不變

- **WHEN** 使用者選了「序列」與「生成」，再選輸入類型「項目對」
- **THEN** 四個大分類仍都看得到，序列與生成的輸出類型仍都在、已選的不變

#### Scenario: 輸入類型互斥

- **WHEN** 使用者已選「單一項目」，再選「項目對」
- **THEN** 只有「項目對」是選取狀態

### Requirement: 切換語言時選項文字跟著換

切換介面語言時，大分類、輸入類型與輸出類型的名稱 SHALL 換成另一種語言，取自那一種語言的建立選項；已選的狀態、任務名稱、資料集與欄位用途 MUST NOT 改變。

來源：規格 03-02 §選這個任務要產出什麼 第 12 條、S60；規格 07-01 §語言切換。

#### Scenario: 切換語言時選項文字跟著換

- **WHEN** 使用者已選「分類」與單一標籤、輸入類型「單一項目」，切換成英文
- **THEN** 選項顯示 `Classification`、`Single Label`、`Single item`，三者仍是選取狀態，任務名稱與欄位用途不變

### Requirement: 新增任務是只能開一個且會回報未儲存的工作頁籤

新增任務 SHALL 是工作頁籤的一種頁面：頁籤標題固定是「新增任務」／`New Task`、沒有小標籤，永遠只能開一個。頁籤還開著時從任何入口再開新增任務，SHALL 切回那個頁籤並由本頁還原已填的內容與目前步驟。點側欄或另一個頁籤是切換頁籤，MUST NOT 跳確認。內容和空白的第一步不一樣時，頁籤 SHALL 回報有未儲存變更。

來源：規格 07-02 §開啟頁籤與去重、§切換頁籤與狀態還原、§未儲存保護 第 4 條、§頁籤的標題 第 2 條、07-02-S08；規格 03-02 §離開這一頁與重新整理 第 7、8 條、§邊界情況「填了一半點側欄的其他模組」、Q23；clarification Q1–Q11（決議 4、5）。

#### Scenario: 再點新增任務切回既有頁籤

- **WHEN** 使用者在新增任務填了任務名稱「情感分類」、上傳一個檔案並選了「分類」，切到任務列表頁籤，再點「新增任務」
- **THEN** 切回原本的新增任務頁籤，沒有新開第二個；任務名稱、檔案列、欄位用途與「分類」都還在，沒有整頁骨架

#### Scenario: 新增任務只能開一個

- **WHEN** 新增任務的頁籤已經開著，使用者在網址列再開 `/task-management/task-new`，接著從任務列表再點一次「新增任務」
- **THEN** 兩次都切到既有的新增任務頁籤，頁籤列上始終只有一個新增任務

#### Scenario: 點側欄切頁籤不跳確認

- **WHEN** 使用者已填了任務名稱，點側欄的「儀表板」
- **THEN** 切到儀表板，沒有跳確認，新增任務的頁籤還留在頁籤列上；點回它時已填的內容與目前步驟都在

#### Scenario: 改過東西才回報未儲存

- **WHEN** 使用者剛進新增任務；接著填一個字再刪掉；接著上傳一個檔案
- **THEN** 前兩個時點頁籤都沒有未儲存變更，第三個時點有；被擋下的檔案說明不算改過

#### Scenario: 切回時讀取中的檔案照實際進度顯示

- **WHEN** 一個大檔正在讀取時使用者切到儀表板，等一段時間後切回
- **THEN** 那一列照實際進度顯示，讀完了就是完成的樣式

### Requirement: 取消與關閉頁籤共用離開確認

使用者點「取消」或關閉新增任務的工作頁籤、而內容和空白的第一步不一樣時，系統 SHALL 顯示本頁的確認視窗：標題「離開此頁面？」，內容「你有尚未儲存的變更，離開將會遺失所有已填寫的內容。」，選擇「繼續編輯」與「離開」；這兩種離開 MUST NOT 用瀏覽器原生提示。按 F5 與關閉瀏覽器分頁不經這個視窗，由瀏覽器原生提示先問。選「離開」不建立任務：點「取消」的回任務列表，關閉頁籤的關掉頁籤；選「繼續編輯」、`Esc` 或點視窗外面留在原處。沒改過時兩者都不確認。

來源：規格 03-02 §離開這一頁與重新整理 第 1–3 條與補充條、§卡控機制「已經改過東西又要離開或取消」、§邊界情況「什麼都沒填就點取消」「什麼都沒填就關閉新增任務的頁籤」、Q20、Q21、S61、S62、S64、S65、S67；規格 07-02 §未儲存保護 第 6 條、07-02-S16；task-new-basics clarification Q12、Q13；clarification Q4。

#### Scenario: 取消會先確認

- **WHEN** 使用者已填了任務名稱，點「取消」
- **THEN** 顯示「離開此頁面？」、內容「你有尚未儲存的變更，離開將會遺失所有已填寫的內容。」與「繼續編輯」「離開」兩個選擇，焦點在「繼續編輯」

#### Scenario: 選離開就不建立任務

- **WHEN** 使用者點了「取消」，確認視窗已顯示，點「離開」
- **THEN** 回到任務列表，沒有建立任何任務，工作頁籤列上沒有新增任務頁籤；再點「新增任務」是空白的第一步

#### Scenario: 什麼都沒改就取消不確認

- **WHEN** 使用者剛進來什麼都沒填，點「取消」
- **THEN** 直接回到任務列表，沒有跳確認

#### Scenario: 選繼續編輯留在原處

- **WHEN** 使用者在第四步填了審核說明後點「取消」，確認視窗已顯示，點「繼續編輯」；另一次在第三步按 `Esc`
- **THEN** 視窗關閉，留在原本那一步，第四步的說明、第三步的筆數與前面各步已填的內容都還在

#### Scenario: 在第四步取消並離開不建立任務

- **WHEN** 使用者在第四步上傳了一個附件，點「取消」並選「離開」
- **THEN** 回到任務列表，沒有送出任何 `POST /api/v1/tasks`，任務數與進新增任務前相同

#### Scenario: 關閉頁籤也會先確認

- **WHEN** 使用者已填了任務名稱並走到第三步，切到儀表板頁籤後點新增任務頁籤的關閉按鈕
- **THEN** 先切到新增任務頁籤，顯示本頁的「離開此頁面？」，不是瀏覽器的原生提示；選「繼續編輯」頁籤不關閉
- **AND** 再點一次關閉並選「離開」，頁籤關掉，回到儀表板頁籤

#### Scenario: 什麼都沒填就關閉新增任務的頁籤

- **WHEN** 使用者剛開新增任務頁籤、什麼都沒填，點它的關閉按鈕
- **THEN** 頁籤直接關掉，沒有跳確認

### Requirement: 有輸入的新增任務頁籤不被淘汰也不被全部關閉

新增任務的頁籤離開作用中之後，頁籤層 SHALL 仍記得它有沒有未儲存變更。有未儲存變更時，開第 9 個頁籤的淘汰 MUST NOT 選它，「全部關閉」MUST 跳過它並算進跳過數量；沒有未儲存變更時，它和其他頁籤一樣可被淘汰或全部關閉，之後再開新增任務是空白的第一步。

來源：規格 07-02 §數量上限與淘汰 第 1–3 條、§未儲存保護 第 4、5 條、§全部關閉、07-02-S11、S13、S35；workspace-tabs acceptance（#725 移交 #759 的四項）。

#### Scenario: 切到別的頁籤後仍記得未儲存

- **WHEN** 使用者在新增任務填了任務名稱，切到儀表板頁籤
- **THEN** 新增任務頁籤仍標示有未儲存變更；點它的關閉按鈕時先切過去並顯示「離開此頁面？」

#### Scenario: 有未儲存變更的頁籤不被淘汰

- **WHEN** 已開 8 個頁籤，最久沒用的是填了任務名稱的新增任務頁籤，其餘都沒有未儲存變更；使用者開第 9 個頁籤
- **THEN** 新增任務頁籤保留、內容不變，被淘汰的是次久沒用的那一個

#### Scenario: 達上限時淘汰最久沒用的

- **WHEN** 已開 8 個頁籤，最久沒用的是什麼都沒填的新增任務頁籤；使用者開第 9 個頁籤，之後再從任務列表點「新增任務」
- **THEN** 新增任務頁籤被淘汰並推進最近關閉的清單；再開的新增任務是空白的第一步

#### Scenario: 全部關閉跳過未儲存的

- **WHEN** 開著儀表板、任務列表與填了任務名稱的新增任務三個頁籤，使用者點「全部關閉」
- **THEN** 儀表板與任務列表被關閉，新增任務頁籤保留、內容不變，說明寫「1 個頁籤有未儲存變更，沒有關閉。」
- **AND** 另一次新增任務什麼都沒填時，三個頁籤都被關閉

### Requirement: 第二步的下一步由三個條件決定

第二步的「下一步」SHALL 只在三個條件都成立時可以點：所有已選輸出類型的設定都通過檢查（含帶入的資料錯誤）、設定內容沒有格式或結構的錯誤、設定內容區沒有未儲存的改動；帶入讀取中也不能點。條件沒過時「下一步」MUST NOT 可以點，滑鼠與鍵盤都按不到，原因即時顯示在設定面板最下方；平台 MUST NOT 自動儲存或丟掉設定內容區的改動。關係識別的語意類型標籤是空的不擋。

來源：規格 03-02 §什麼時候才能離開第二步 第 1–3 條與補充條、§卡控機制 第二步「必填」「設定內容有錯」「未儲存」「語意類型標籤是空的」各列、S76、S77、S101；#760 clarification Q1；clarification Q1、Q25。

#### Scenario: 必填設定沒過時不能前進

- **WHEN** 使用者選了單一標籤，把一列標籤名稱清空，查看「下一步」
- **THEN** 「下一步」不能點；用 Tab 移到它按 Enter 也停在第二步，設定不變

#### Scenario: 有未儲存改動時擋下前進

- **WHEN** 所有已選輸出類型的設定都通過檢查，使用者在設定內容區改了內容但沒按「儲存」，試著點「下一步」
- **THEN** 「下一步」不能點，設定面板最下方提示「請先儲存 Code 內容」；設定內容區的改動仍在，沒有被自動儲存，面板上的設定也沒有被覆寫

#### Scenario: 設定內容有錯時擋下前進

- **WHEN** 使用者在設定內容區打了無法解析的內容並按「儲存」
- **THEN** 「下一步」不能點；把內容改正並儲存成功後「下一步」可以點

#### Scenario: 用預設值就能前進

- **WHEN** 使用者選了關係識別（語意類型標籤是空的）與單一標籤，沒有輸出欄位，第一次進入第二步
- **THEN** 「下一步」可以點，沒有任何訊息

### Requirement: 建立任務依新增任務那一格放行且每個請求重看

`POST /api/v1/tasks` SHALL 在每一個請求（含同一次建立的重送）都重新判定呼叫者系統角色在 PRD「新增任務」那一格（`task.create`）的值；格開著才往下，格關閉、缺列或矩陣版本列缺漏回 `403 PERMISSION_DENIED`，沒有有效登入狀態回 `401 AUTH_REQUIRED`。判定 MUST 在讀請求內容之前完成，被擋下的請求 MUST NOT 寫入任何東西，也 MUST NOT 回任何任務。判定不讀任務角色。

來源：PRD §權限矩陣「03 新增任務」；規格 03-02 §使用角色、§建立任務 第 7 條、§卡控機制「建立者的建立任務權限在送出之後被收回」、S201；api-contract §createTask。

#### Scenario: 平台成員與系統管理員建立任務

- **WHEN** 矩陣為初始狀態，平台成員、系統管理員與 Seeder 管理員各以合法內容與各自的 `Idempotency-Key` 送出 `POST /api/v1/tasks`
- **THEN** 三者都回 `201`，`data` 恰好是 `{"taskId": "<UUID>"}`，回應帶 `Location: /api/v1/tasks/<taskId>`

#### Scenario: 權限被收回時重送也擋下

- **WHEN** 平台成員以 key `K` 第一次送出並得到 `201`；接著權限設定把平台成員的 `task.create` 關掉，他以同一個 `K` 與相同內容重送
- **THEN** 重送回 `403`，`code` 為 `PERMISSION_DENIED`、`data` 為 `null`，回應任何地方都沒有第一次建立的任務 ID；資料庫的任務數與重送前相同

#### Scenario: 新增任務那一格關掉時不看請求內容

- **WHEN** 平台成員的 `task.create` 關掉，他送出一個 `payload` 不是 JSON、也缺少 `Idempotency-Key` 的請求；另一次，矩陣上沒有系統管理員 × `task.create` 那一列，系統管理員送出合法的請求
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，不是 `422`；`message` 不含 `task.create` 或角色名稱；沒有寫入任務、設定版本、指引版本、成員資格、重送紀錄或附件

#### Scenario: 沒有登入時回需要登入

- **WHEN** 沒有 access cookie 送出 `POST /api/v1/tasks`；另一次帶的是已停用帳號的 cookie
- **THEN** 兩次都回 `401`，`code` 為 `AUTH_REQUIRED`，什麼都沒寫入

#### Scenario: 驗不過 CSRF 時擋下

- **WHEN** 平台成員帶著 access cookie、但沒有帶 `X-CSRF-Token` 送出合法的建立請求
- **THEN** 回 `403`，`code` 為 `CSRF_FAILED`，什麼都沒寫入

#### Scenario: 任務角色與檢視任務列表那一格不影響建立

- **WHEN** 平台成員的 `task.list.view` 關掉、`task.create` 開著，他在另一個任務只有標記員角色，送出合法的建立請求
- **THEN** 回 `201`；建立的任務裡他是生效中的專案負責人，其他使用者沒有因此得到這個任務的任何角色

### Requirement: 另一個分頁換了帳號時建立被擋下

建立請求 SHALL 接受選用的預期帳號標頭 `X-Expected-Account-Id`；帶了而與目前登入的帳號不同時回 `403 TASK_CREATE_ACCOUNT_MISMATCH`，判定在「新增任務」那一格之後、讀請求內容之前，MUST NOT 寫入任何東西。標頭不是 UUID 回 `422 VALIDATION_FAILED`；沒帶就不核對。

來源：clarification Q6；api-contract §createTask Request、§錯誤；system-design §權限檢查點。

#### Scenario: 另一個分頁換了帳號後建立任務被擋下

- **WHEN** 平台成員 A 進新增任務後，同一個瀏覽器的另一個分頁改以平台成員 B 登入；原分頁以 `X-Expected-Account-Id: <A 的帳號 ID>` 送出合法的建立請求
- **THEN** 回 `403`，`code` 為 `TASK_CREATE_ACCOUNT_MISMATCH`、`data` 為 `null`；沒有任何任務以 B 為專案負責人被建立，重送紀錄與附件也都沒有寫入

#### Scenario: 預期帳號相同或沒帶時照常建立

- **WHEN** 平台成員 A 以 `X-Expected-Account-Id: <A 的帳號 ID>` 送出合法的建立請求；另一次不帶這個標頭
- **THEN** 兩次都回 `201`

#### Scenario: 預期帳號不是 UUID

- **WHEN** 平台成員以 `X-Expected-Account-Id: not-a-uuid` 送出合法的建立請求
- **THEN** 回 `422`，`code` 為 `VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: 新增任務那一格先於帳號核對

- **WHEN** 平台成員 B 的 `task.create` 關掉，原分頁以 `X-Expected-Account-Id: <A 的帳號 ID>` 送出請求
- **THEN** 回 `403 PERMISSION_DENIED`，不是 `TASK_CREATE_ACCOUNT_MISMATCH`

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

### Requirement: 建立前再驗一次整份設定

建立請求帶的第二步整份設定 SHALL 以第二步那一套整份設定檢查（標籤樹、無法判定、項目對名稱、實體來源記錄）再驗一次；每一個問題在 `400 TASK_CREATE_INVALID` 的 `errors` 裡一筆，路徑以 `payload.config` 開頭、接著整份設定裡的位置，代碼沿用那一套檢查的代碼。同一份設定在畫面上與平台端 SHALL 得到同一份問題清單。

來源：規格 03-02 §什麼時候才能離開第二步 補充條「送出前所有輸出類型的設定再驗一次」；#761 移交；api-contract §TaskCreateFields `config`；task-label-config「整份設定的檢查」。

#### Scenario: 建立前再驗一次整份設定

- **WHEN** 平台成員選了多標籤，送出的 `config` 裡多標籤的標籤樹有一個帶顏色的分支節點，位置是 `outputs[0].config.label_options[0]`
- **THEN** 回 `400 TASK_CREATE_INVALID`，`errors` 有一筆 `field` 為 `payload.config.outputs.0.config.label_options.0.color`、`code` 為 `branch_color`；沒有建立任務

#### Scenario: 實體來源記錄與選擇不一致時建立被擋下

- **WHEN** 平台成員只選了關係識別，送出的 `config` 裡關係識別那一項帶著 `"source_output": "entity_recognition"`
- **THEN** 回 `400`，`errors` 有一筆 `field` 為 `payload.config.outputs.0.config.source_output`、`code` 為 `source_mismatch`

#### Scenario: 設定與第一步的選擇不符時建立被擋下

- **WHEN** 平台成員的 `outputTypes` 是 `["single_label"]`，`config.outputs` 卻是 `multi_label` 那一項
- **THEN** 回 `400`，`errors` 有 `payload.config` 底下的 `selection_mismatch`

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

### Requirement: 第三步的提示與抽樣筆數欄位

第三步「啟動設定」SHALL 依序顯示提示「完成任務建立後，再邀請標記員與審核員加入任務。」與「抽樣設定」框：框內是「每回合抽樣筆數」與它的「?」說明泡泡、一個數字欄位，以及「資料隔離」開關。畫面 MUST NOT 顯示百分比、抽樣分佈的進度條或圖例。

來源：規格 03-02 §啟動設定 第 1–3、6 條與補充條、S175、S186；clarification Q7；ui-design §第三步「啟動設定」。

#### Scenario: 第三步提示成員在建立後邀請

- **WHEN** 使用者進入第三步，查看開頭的提示
- **THEN** 卡片標題「啟動設定」之下第一個元素是提示「完成任務建立後，再邀請標記員與審核員加入任務。」

#### Scenario: 第三步沒有進度條

- **WHEN** 使用者在第三步查看抽樣設定
- **THEN** 只有一個「每回合抽樣筆數」數字欄位，沒有抽樣分佈的進度條、百分比或「總筆數／試標／正式」圖例

#### Scenario: 說明泡泡寫出範圍

- **WHEN** 資料集共 100 筆，使用者以鍵盤聚焦「每回合抽樣筆數」旁的「?」
- **THEN** 泡泡顯示「每回合抽樣筆數要是 1 到 99 之間的整數（資料集共 100 筆，試標只抽其中一部分）。」；按 `Esc` 收起

### Requirement: 抽樣筆數依大分類預填

第一次進入第三步時，每回合抽樣筆數 SHALL 預填「資料集實際總筆數 × 已選大分類中最高的試標比例」四捨五入的值，比例取自建立選項。之後回第一步改了資料集或大分類：使用者沒手改過就依新的值重算；手改過就保留他的值。

來源：規格 03-02 §啟動設定 第 4–6 條、§邊界情況「選了多個大分類」「資料集剛好 2 筆」、S176、S177；Ready gate 落差 1、2；clarification Q10。

#### Scenario: 抽樣筆數自動預填

- **WHEN** 使用者在第一步上傳 100 筆的資料集、只選「分類」的單一標籤，進入第三步
- **THEN** 「每回合抽樣筆數」已預填 12

#### Scenario: 多個大分類取最高比例

- **WHEN** 使用者上傳 100 筆的資料集，選了「分類」的單一標籤與「生成」的自由文字，進入第三步
- **THEN** 預填的筆數是 18，不是 12

#### Scenario: 資料集剛好 2 筆時預填 0 並擋下

- **WHEN** 使用者上傳剛好 2 筆的資料集、選「分類」，進入第三步
- **THEN** 欄位是 0，欄位下方顯示「每回合抽樣筆數至少要 1 筆。」、「下一步」不能點；改成 1 後「下一步」可以點

#### Scenario: 沒手改過時依新的資料重算

- **WHEN** 使用者以 100 筆、選「分類」進到第三步（預填 12），沒改筆數就回第一步改成 200 筆的資料集並加選「生成」，再進第三步
- **THEN** 筆數是 36

#### Scenario: 手改過的筆數不被覆蓋

- **WHEN** 使用者在第三步把筆數改成 30，回第一步把資料集換成 20 筆的資料集，再進第三步
- **THEN** 筆數仍是 30；欄位下方顯示「每回合抽樣筆數要小於資料集總筆數 20 筆，請改成 19 筆以下。」，「下一步」不能點

### Requirement: 抽樣筆數沒過時下一步不能點

每回合抽樣筆數空白、不是整數、小於 1，或不小於資料集總筆數時，第三步的「下一步」MUST NOT 可以點，滑鼠與鍵盤都按不到；原因 SHALL 跟著輸入即時顯示在欄位下方與頁首各一次（頁首只列第一個），欄位標示為無效。筆數合格時兩處的說明都消失。

來源：規格 03-02 §啟動設定 第 7、9 條、§卡控機制「每回合抽樣筆數是 0、負數，或不小於資料集總筆數」、§邊界情況「第三步的筆數剛好等於資料集總筆數」、S178、S185；clarification Q3、Q7。

#### Scenario: 抽樣筆數為零時擋下

- **WHEN** 使用者在第三步把「每回合抽樣筆數」改成 0，查看第三步
- **THEN** 「下一步」不能點；欄位下方與頁首各顯示一次「每回合抽樣筆數至少要 1 筆。」，欄位標示為無效；改成負數 `-2` 時是同一句

#### Scenario: 抽樣筆數不小於總筆數時擋下

- **WHEN** 資料集有 100 筆，使用者在第三步把筆數填 100，查看第三步
- **THEN** 「下一步」不能點；欄位下方與頁首顯示「每回合抽樣筆數要小於資料集總筆數 100 筆，請改成 99 筆以下。」；改成 10 後兩處的說明都消失、「下一步」可以點

#### Scenario: 筆數空白或不是整數時擋下

- **WHEN** 使用者把筆數清空；另一次填 `2.5`
- **THEN** 兩次「下一步」都不能點，欄位下方與頁首顯示「請輸入每回合抽樣筆數（整數）。」；欄位照使用者打的內容顯示，沒有被改成 0 或上一個值

#### Scenario: 不能點的下一步用鍵盤也按不到

- **WHEN** 筆數是 0，使用者用 Tab 移到「下一步」並按 Enter
- **THEN** 停在第三步，什麼都沒有改變

### Requirement: 資料隔離開關

第三步的「資料隔離」開關 SHALL 第一次進入時是開，說明寫「預設啟用，避免試標與正式標記資料混用」（英文 `On by default so dry-run and official-run data don't get mixed.`）；關掉時 MUST NOT 跳確認，建立時照開關的值保存。

來源：規格 03-02 §啟動設定 第 8 條、§資料欄位「資料隔離」、S187；Ready gate 落差 9；clarification Q7、Q9。

#### Scenario: 資料隔離預設開啟

- **WHEN** 使用者第一次進入第三步，查看「資料隔離」
- **THEN** 開關是開的，說明寫「預設啟用，避免試標與正式標記資料混用」

#### Scenario: 關掉資料隔離不跳確認

- **WHEN** 使用者在第三步點「資料隔離」開關
- **THEN** 開關變成關，沒有任何確認視窗；回第二步再回來仍是關

#### Scenario: 英文介面的資料隔離說明

- **WHEN** 介面是英文，使用者進入第三步
- **THEN** 開關的標題是 `Data isolation`，說明是 `On by default so dry-run and official-run data don't get mixed.`

### Requirement: 第四步的兩組說明與附件

第四步「標記說明」SHALL 先顯示「此步驟為選填。不上傳說明，仍可完成任務建立。」，接著上下排的「提供給標記員」與「提供給審核員」兩組，每組有自己的說明欄位、上傳區與附件清單，兩組彼此獨立；最下方是預設關閉的「開始標記前強制顯示」。進第四步時兩個附件清單都是空的。

來源：規格 03-02 §標記說明 第 1–5、7 條與補充條、S193、S194、S197；Ready gate 落差 3、6；ui-design §第四步「標記說明」。

#### Scenario: 兩組附件清單彼此獨立

- **WHEN** 使用者在標記員那一組上傳了兩個檔案，查看審核員那一組
- **THEN** 它的清單是空的

#### Scenario: 附件支援多檔與逐檔移除

- **WHEN** 使用者在一組裡一次上傳 `a.pdf`、`b.png`、`c.md`，移除 `b.png`
- **THEN** 只有 `b.png` 那一列消失，`a.pdf` 與 `c.md` 還在；焦點落在 `c.md` 的移除鈕

#### Scenario: 附件清單的類型標記跟著語言

- **WHEN** 使用者上傳 `a.pdf`、`b.png`、`c.md`，再把介面切成英文
- **THEN** 類型標記依序是「PDF」「圖片」「Markdown」，切到英文後是 `PDF`、`Image`、`Markdown`

#### Scenario: 進第四步時附件清單是空的

- **WHEN** 使用者選了任何輸出類型後第一次進入第四步
- **THEN** 兩組的附件清單都是空的，沒有自動放入的檔案

#### Scenario: 強制顯示預設關閉

- **WHEN** 使用者第一次走到第四步，查看「開始標記前強制顯示」
- **THEN** 是關閉的，說明寫「啟用後，標記員進入作業前必須先閱讀說明」

### Requirement: 附件逐檔檢查

加入附件時 SHALL 逐檔判斷：副檔名不是 `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`，或是 0 位元組，算格式不支援；超過單檔上限、或這一組已達個數上限的也擋下。合格的依序加入；同一批有不合格的，發一則不自動消失的錯誤通知，每個被擋下的檔案一行寫出檔名與原因。上限取自建立選項。

來源：規格 03-02 §標記說明 第 5、6 條、§卡控機制「附件不是 PDF…」「圖片不是 PNG…」、S195、S196；Ready gate 落差 5；clarification Q8、Q12。

#### Scenario: 不支援的附件格式被擋下

- **WHEN** 使用者在標記員那一組一次拖入 `a.pdf`、`notes.docx`、`d.md`
- **THEN** 清單多出 `a.pdf` 與 `d.md`；出現一則錯誤通知，寫「「notes.docx」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。」，通知不會自己消失

#### Scenario: 不支援的圖片格式被擋下

- **WHEN** 使用者上傳一張 `cat.gif`
- **THEN** 它沒有加入清單，錯誤通知指出 `cat.gif` 與同一句原因

#### Scenario: 空檔案被當成格式不支援

- **WHEN** 使用者上傳一個 0 位元組的 `empty.md`
- **THEN** 它沒有加入清單，錯誤通知寫「「empty.md」不是支援的格式，沒有加入。…」

#### Scenario: 超過大小與數量上限的檔案被擋下

- **WHEN** 標記員那一組已有 9 個附件，使用者一次再選 `big.pdf`（20,971,521 位元組）、`x.pdf`、`y.pdf`
- **THEN** 清單多出 `x.pdf`，共 10 個；同一則通知有兩行：「「big.pdf」超過 20 MB，沒有加入。每個附件最多 20 MB。」與「「y.pdf」沒有加入，這一組的附件已達 10 個。」

#### Scenario: 同名檔案各自一列

- **WHEN** 使用者兩次上傳名稱都是 `guide.pdf` 的檔案
- **THEN** 清單有兩列 `guide.pdf`

### Requirement: 說明字數上限

兩組說明欄位 SHALL 各自以建立選項的字數上限（以字元計）為界；超過時欄位 MUST NOT 截斷使用者的內容，欄位下方與頁首即時顯示「說明最多 {上限} 字，目前 {字數} 字，請刪減後再建立任務。」，欄位標示為無效，「建立任務」不能點，改回上限內後恢復。

來源：規格 03-02 §標記說明 第 2 條；clarification Q12；ui-design §第四步「說明字數」、M4、C2。

#### Scenario: 說明超過上限時擋下建立

- **WHEN** 使用者在「審核說明內容」貼上 10,001 個字
- **THEN** 欄位保留 10,001 個字；欄位下方與頁首顯示「說明最多 10000 字，目前 10001 字，請刪減後再建立任務。」，「建立任務」不能點；刪掉 1 個字後說明消失、「建立任務」可以點

### Requirement: 送出中不能重複送出

按「建立任務」時，畫面 SHALL 先用第二步那一套整份設定檢查再驗一次，沒過就不送出；過了才送出，送出中「建立任務」換成「建立中…」並 MUST NOT 再觸發送出，「上一步」「取消」與第四步的欄位鎖住，結果回來才解開。送出中切到別的頁籤再切回，仍是送出中。

來源：規格 03-02 §建立任務 第 4 條、§卡控機制「建立送出中又點建立任務」、S205；#761 移交；clarification Q14（U2、U3）；ui-design §建立任務。

#### Scenario: 建立中不能重複點

- **WHEN** 使用者點了「建立任務」、請求還沒有回應，再點一次，接著用 Tab 移到它按 Enter
- **THEN** 按鈕文字是「建立中…」、處於等待狀態；只送出了一個建立請求；「上一步」「取消」按不下去，兩組說明欄位不能編輯

#### Scenario: 送出中切走再切回仍在等待

- **WHEN** 使用者點了「建立任務」後立刻點側欄「儀表板」，在請求回應之前切回新增任務頁籤
- **THEN** 「建立任務」仍是「建立中…」、按不下去；只送出了一個建立請求

#### Scenario: 設定沒過時不送出

- **WHEN** 第二步的設定在第一次通過後，因回第一步改了資料集而不再通過整份設定檢查，使用者在第四步點「建立任務」
- **THEN** 沒有送出建立請求；操作列上方顯示「第二步的設定沒有通過檢查：{面板序號}. {輸出類型名稱}：{原因}。請按「上一步」回去修正。」，「建立任務」可以再點

### Requirement: 建立成功後前往任務詳情並清掉暫存

建立成功（`201` 或 `200`）時畫面 SHALL 顯示成功通知「任務建立成功，正在前往任務詳情…」，清掉新增任務保留的內容（含重新整理用的保存），移除新增任務頁籤，以加入瀏覽紀錄的方式前往該任務的任務詳情網址，任務列表的讀取失效重抓。成功之後 MUST NOT 再以瀏覽器提示攔下離開。

來源：規格 03-02 §建立任務 第 2 條、§離開這一頁與重新整理 第 6 條、S203、S210、§已確認決議 Q31（建立成功後按瀏覽器上一頁照規格 07-02 的工作頁籤規則，不另設例外）；clarification Q5、Q14（U3、U9）。

#### Scenario: 建立成功後前往任務詳情

- **WHEN** 使用者完成四步並建立成功，回應的 `taskId` 是 `T`（本單驗導覽那一半；任務詳情頁籤與畫面移交 #763）
- **THEN** 出現成功通知「任務建立成功，正在前往任務詳情…」；瀏覽器以加入一筆瀏覽紀錄的方式前往 `/task-management/task-detail?task_id=T`；工作頁籤列上沒有新增任務頁籤

#### Scenario: 建立成功後暫存清掉

- **WHEN** 使用者建立成功之後再點「新增任務」
- **THEN** 停在空白的第一步，沒有任務名稱、檔案列或任何第三、四步的值；這個瀏覽器分頁裡找不到上一次的保存

#### Scenario: 送出中切走時成功之後回來才前往

- **WHEN** 使用者點了「建立任務」後切到儀表板，建立在他切回之前成功
- **THEN** 成功通知在結果回來時就出現，他仍停在儀表板；切回新增任務頁籤時才前往那個任務的任務詳情

### Requirement: 建立沒有成功時留在第四步

建立回失敗、重送衝突、權限被收回、換了帳號或設定沒過時，畫面 SHALL 留在第四步、已填的內容與附件 MUST NOT 被清掉，在操作列正上方顯示對應的說明並把焦點移過去，「建立任務」可以再按；MUST NOT 換成頁籤內的無權限畫面。

來源：規格 03-02 §建立任務 第 3、6、7 條、Q19、S207；Ready gate 落差 4；clarification Q6、Q8、Q11；ui-design §建立失敗與其他四種狀態。

#### Scenario: 建立失敗後留在第四步

- **WHEN** 使用者在第四步填了說明並上傳一個附件，點「建立任務」，平台回 `500`
- **THEN** 停在第四步，說明與附件都在；操作列正上方顯示「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」，焦點在這段說明；「建立任務」可以再點
- **AND** 網路中斷、逾時、`413`、`422` 與 `403 CSRF_FAILED` 時顯示同一句

#### Scenario: 重送衝突時留在第四步並說明

- **WHEN** 平台對建立請求回 `409 TASK_CREATE_CONFLICT`
- **THEN** 停在第四步，內容都在；說明是「這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。」

#### Scenario: 平台端的其他檢查沒過時顯示建立失敗

- **WHEN** 平台對建立請求回 `400 TASK_CREATE_INVALID`，`errors` 只有 `payload.samplingValue` 的 `out_of_range`
- **THEN** 停在第四步，內容都在；說明是「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」，不逐欄顯示

#### Scenario: 平台端的設定重驗沒過時說明是哪一個面板

- **WHEN** 使用者在第一步先勾「序列」的序列標註、再勾「分類」的多標籤（面板 1 是序列標註、面板 2 是多標籤，整份設定的 `outputs` 依同一個順序），畫面上的檢查通過，平台卻回 `400 TASK_CREATE_INVALID`，`errors` 第一筆是 `payload.config.outputs.1.config.label_options.0.color` 的 `branch_color`
- **THEN** 停在第四步，內容都在；說明以「第二步的設定沒有通過檢查：2. 多標籤：」開頭、以「請按「上一步」回去修正。」結尾，原因沿用第二步阻擋列對 `branch_color` 的句子

#### Scenario: 權限被收回時留在第四步

- **WHEN** 平台對建立請求回 `403 PERMISSION_DENIED`
- **THEN** 停在第四步，內容都在，說明是「無權限建立任務」；畫面沒有變成「無法開啟新增任務」

#### Scenario: 換了帳號時留在第四步並說明

- **WHEN** 平台對建立請求回 `403 TASK_CREATE_ACCOUNT_MISMATCH`
- **THEN** 停在第四步，內容都在，說明是「你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。」

#### Scenario: 再按一次時先拿掉說明

- **WHEN** 建立失敗的說明顯示中，使用者再點「建立任務」
- **THEN** 說明先消失、按鈕進入「建立中…」；這次成功就照成功的流程走

### Requirement: 同一次建立帶同一個識別

畫面 SHALL 在第一次按「建立任務」時產生這一次建立的識別，之後的每一次送出（含失敗後再按、重新整理還原後再按）都帶同一個，直到建立成功或離開這一頁；收到重送衝突之後，下一次按才換新的。送出時一併帶上進新增任務時登入的帳號 ID。

來源：規格 03-02 §建立任務 第 5、6 條；clarification Q2、Q6、Q11；system-design §前端要遵守的後端約束。

#### Scenario: 失敗後再按用同一個識別

- **WHEN** 使用者第一次按「建立任務」得到 `500`，再按一次
- **THEN** 兩個請求的 `Idempotency-Key` 相同，`X-Expected-Account-Id` 都是他的帳號 ID

#### Scenario: 衝突之後再按換新的識別

- **WHEN** 使用者按「建立任務」得到 `409`，再按一次
- **THEN** 第二個請求的 `Idempotency-Key` 與第一個不同

#### Scenario: 重新整理後再按仍是同一次

- **WHEN** 使用者按「建立任務」得到 `500`，按 F5 並確認，還原到第四步後再按「建立任務」
- **THEN** 這個請求的 `Idempotency-Key` 與 F5 之前那一個相同

### Requirement: 按 F5 或關閉瀏覽器分頁時由瀏覽器先問

內容和空白的第一步不一樣、而且還沒建立成功時，頁面 SHALL 在使用者按 F5 或關閉瀏覽器分頁時交給瀏覽器原生提示先問一次，文字由瀏覽器決定；內容沒改過或已建立成功時 MUST NOT 攔下。第三步與預填值或預設開關不同、第四步有任何文字、附件或開關打開，都算改過。

來源：規格 03-02 §離開這一頁與重新整理 第 1、4 條、§邊界情況「填了一半按 F5」；#759 clarification Q13；clarification Q4。

#### Scenario: 改過東西時按 F5 由瀏覽器先問

- **WHEN** 使用者在第三步把筆數從預填的 12 改成 13，按 F5
- **THEN** 出現瀏覽器自己的離開提示，不是本頁的「離開此頁面？」；選留下時頁面不變

#### Scenario: 沒改過時按 F5 不問

- **WHEN** 使用者剛進入新增任務、什麼都沒填，按 F5
- **THEN** 沒有任何提示，頁面直接重新載入

#### Scenario: 關閉瀏覽器分頁時由瀏覽器先問

- **WHEN** 使用者在第四步填了說明，關閉這個瀏覽器分頁
- **THEN** 出現瀏覽器自己的離開提示

### Requirement: 重新整理後還原到原本那一步

使用者確認重新整理後，頁面 SHALL 先顯示整頁骨架，讀回保存的內容與建立選項後停在原本那一步，回填任務名稱（含字數計數）、三組選擇、資料集檔案列表與欄位預覽、清單標題、對話串對應、第二步的設定與預覽、第三步的筆數與資料隔離、第四步的說明、附件與強制顯示、這一次建立的識別。資料集或附件沒存下時，其餘照常還原並說明要重選。

來源：規格 03-02 §離開這一頁與重新整理 第 4 條、Q17、S68；Ready gate 落差 7；clarification Q2；ui-design §重新整理後的還原、E11、C3。

#### Scenario: 重新整理後還原到原本那一步

- **WHEN** 使用者填了任務名稱「情感分類」、上傳一個資料集、選「分類」的單一標籤、走到第三步把筆數改成 13，按 F5 並在瀏覽器的確認視窗選繼續
- **THEN** 先是整頁骨架，接著直接停在第三步（不先閃第一步），筆數是 13；回第一步時任務名稱是「情感分類」、字數計數是「4 / 100」，三組選擇、資料集檔案列表與欄位預覽都回填

#### Scenario: 第四步的內容也還原

- **WHEN** 使用者在第四步的標記員那一組填了「先讀完整句」、上傳 `guide.pdf`、打開強制顯示，按 F5 並確認
- **THEN** 停在第四步，說明、`guide.pdf` 與強制顯示都在；之後建立成功時保存的附件與上傳的相同

#### Scenario: 資料集沒存下時其餘照常還原

- **WHEN** 瀏覽器拒絕保存資料集檔案（儲存空間不足），使用者在第三步按 F5 並確認
- **THEN** 停在第三步，筆數與其他已填內容都在；卡片之上顯示「重新整理後需要重新選擇資料集檔案。」，「下一步」不能點；回第一步時檔案列表是空的、上傳區上方同一句，重選資料集後可以往前

#### Scenario: 附件沒存下時其餘照常還原

- **WHEN** 瀏覽器拒絕保存附件，使用者在第四步按 F5 並確認
- **THEN** 停在第四步，說明與強制顯示都在；那一組的清單上方顯示「重新整理後需要重新上傳這一組的附件。」，「建立任務」仍可以點

#### Scenario: 保存讀不回時從空白開始

- **WHEN** 重新整理後保存的內容讀取失敗
- **THEN** 停在空白的第一步，沒有任何訊息

### Requirement: 深色模式、減少動畫與手機

新增任務的四步 SHALL 在深色模式下讓表單、卡片、預覽、提示框、開關與步驟指示器的文字與邊框都看得清楚；系統要求減少動畫時，換步與頁首說明的捲動 MUST NOT 平滑捲動、開關不滑動、過場降到最低；在 390 寬的手機上四步都能完整操作，整頁不需要左右捲動。

來源：規格 03-02 §深色模式與動畫 第 1、2 條、§邊界情況「深色模式下走完四步」「要求減少動畫」、S211、S212、S213；Ready gate 落差 8。

#### Scenario: 深色模式下四步都看得清楚

- **WHEN** 使用者把介面切成深色，走過四個步驟
- **THEN** 每一步的表單、卡片、預覽、提示框、上傳區、附件列與步驟指示器的文字與邊框都符合對比要求；資料隔離與強制顯示的開與關分得出來

#### Scenario: 要求減少動畫時動畫降到最低

- **WHEN** 使用者在系統設定裡要求減少動畫，從第二步按「下一步」到第三步，再在第三步把筆數改成 0
- **THEN** 頁面直接跳到頂端、沒有平滑捲動；頁首說明出現時沒有平滑捲動；切換資料隔離時開關沒有滑動動畫

#### Scenario: 手機能完整操作

- **WHEN** 使用者在 390 寬的手機上走完四個步驟並建立任務；另一次中途點「取消」返回
- **THEN** 四步的填寫與驗證、設定與預覽、抽樣與資料隔離、上傳或略過附件都做得到，第三步的錯誤說明與頁首說明都看得到；整頁沒有橫向捲軸

### Requirement: 第二步的設定在換步、切換頁籤與重新整理時保留

第二步的設定（含階層標籤樹、項目對名稱與實體來源記錄）與設定內容區的草稿 SHALL 保存在本頁，第一次選進的輸出類型用它的預設設定或帶入的值。點「上一步」回第一步再回來、切到別的頁籤再切回、重新整理還原時，設定與草稿 SHALL 原樣還原；回第一步取消某種輸出類型時只移除那一種的設定，其餘保留。預覽上的試標與無法判定的勾選只是畫面狀態，換步或切回後重新開始，MUST NOT 寫進設定、網址、頁籤層或瀏覽器的儲存。

來源：規格 03-02 §業務流程「設定標記方式」A2 與結果、§設定檔工具 補充條（取消輸出類型只移除那一種）、§什麼時候才能離開第二步 補充條、S169；規格 07-02 §切換頁籤與狀態還原；`AGENTS.md` Hard Rule 6；task-new-basics clarification 決議 10；clarification Q2。

#### Scenario: 回第一步再回來設定還在

- **WHEN** 使用者在第二步把 PER 改名成 PERSON、在多維度新增一個維度、在多標籤的樹加一個子節點，並在預覽上試標一段，點「上一步」再點「下一步」
- **THEN** PERSON、新增的維度與子節點都在；預覽上先前的試標已清空

#### Scenario: 取消一種輸出類型只移除那一種

- **WHEN** 使用者在第二步改過單一標籤與單維度的設定，回第一步取消單維度、加選自由文字，再進第二步
- **THEN** 單一標籤的設定照舊，沒有單維度的面板，自由文字的面板是預設值

#### Scenario: 改第一步的選擇只移除被取消的設定

- **WHEN** 使用者在第二步把單一標籤的 positive 改名成「正向」、在多標籤的樹加了子節點 `joy`，回第一步取消多標籤，再進第二步查看設定內容
- **THEN** 設定內容的 `outputs` 只有單一標籤那一項，標籤選項仍有「正向」；沒有多標籤那一項，也找不到 `joy`

#### Scenario: 切回頁籤還原第二步的設定

- **WHEN** 使用者在第二步改了設定、勾了一個「無法判定」並試標幾段，在設定內容區打了字沒儲存，點側欄「儀表板」，再點回新增任務頁籤
- **THEN** 沒有確認視窗；切回後停在第二步，設定都在，設定內容區的草稿與「有未儲存的改動」都在，試標與無法判定的勾選清空，面板的展開狀態依已選的數量重算

#### Scenario: 預覽上的試標不進瀏覽器儲存

- **WHEN** 使用者在第二步把標籤改名成「機密標籤」、在自由文字預覽的作答框打「試答」，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「試答」；新增任務頁籤的網址仍是 `/task-management/task-new`

#### Scenario: 確認離開後第二步的設定與預覽資料一起清掉

- **WHEN** 使用者在第二步把 PER 改名成 PERSON，點「取消」並在確認視窗選「離開」，再從任務列表點「新增任務」，上傳同一個資料集走到第二步
- **THEN** 序列標註的標籤類型回到預設的 PER、ORG、LOC；離開之後、重新上傳之前，本頁保留的內容裡沒有第二步的設定、設定內容區的草稿、帶入的結果，也沒有上一個資料集的第一筆預覽

### Requirement: 新增任務的內容只存在這個瀏覽器分頁並在離開時清掉

本頁保留的內容（含資料集檔案、帶入的彙總、設定內容區的草稿、第三、四步與附件）MUST NOT 寫進網址或頁籤層，只為重新整理還原而保存在這個瀏覽器分頁、只給這次登入讀；另開的瀏覽器分頁與另一次登入 MUST NOT 讀到。確認離開、新增任務頁籤被關掉（含沒改過直接關、全部關閉、失權畫面上關閉）、建立成功與登入狀態結束時，系統 SHALL 清掉保留的內容與保存並停止讀取中的檔案與帶入；之後再開新增任務一律從空白的第一步開始。

來源：規格 03-02 §離開這一頁與重新整理 第 2、4–6 條、§卡控機制「從別的地方進入這一頁」、§從資料集帶入預設值 警示框、Q17、S69；規格 07-02 §切換頁籤與狀態還原 第 6 條、Q17；task-new-basics clarification 決議 10；`AGENTS.md` Hard Rule 6；clarification Q2。

#### Scenario: 頁籤保存的資料不含資料集內容

- **WHEN** 使用者上傳一個含 `gold_label` 欄的資料集並填了任務名稱「機密任務」，讀取這個瀏覽器分頁保存的工作頁籤資料與網址
- **THEN** 都找不到「機密任務」、`gold_label` 或資料集裡任一筆的值；新增任務頁籤的網址是 `/task-management/task-new`

#### Scenario: 另開的瀏覽器分頁讀不到保存

- **WHEN** 使用者在新增任務填了任務名稱「情感分類」並上傳資料集，在同一個瀏覽器另開一個分頁進入 `/task-management/task-new`
- **THEN** 新分頁是空白的第一步；原分頁按 F5 確認後仍還原「情感分類」與資料集

#### Scenario: 從別的地方進來就從空白開始

- **WHEN** 使用者填了任務名稱並上傳檔案，關閉新增任務頁籤並選「離開」，再從任務列表點「新增任務」
- **THEN** 停在空白的第一步，沒有任務名稱、沒有檔案列；這個瀏覽器分頁裡找不到上一次的保存

#### Scenario: 帶入讀取中確認離開會停止讀取

- **WHEN** 帶入讀取中，使用者點「取消」並在確認視窗選「離開」，再點「新增任務」
- **THEN** 停在空白的第一步；之後頁面沒有收到上一次帶入的結果，也沒有出現帶入讀取中或失敗的訊息

#### Scenario: 登出後下一位看不到上一位的內容

- **WHEN** 平台成員 A 在新增任務填了任務名稱並上傳檔案後登出，同一個瀏覽器分頁由平台成員 B 登入並開新增任務
- **THEN** B 看到的是空白的第一步；這個瀏覽器分頁裡找不到 A 的任務名稱或資料集內容

#### Scenario: 換了帳號後重新整理從空白開始

- **WHEN** 平台成員 A 在新增任務填到第四步，另一個分頁改以 B 登入，A 原本的分頁按 F5 並確認
- **THEN** 原本的分頁以 B 的身分顯示空白的第一步，沒有還原 A 的內容

### Requirement: 四個步驟的操作列

操作列 SHALL 在左邊有「取消」，右邊有「上一步」（第一步沒有）與「下一步」。第一步的「下一步」只在六個條件都成立、而且沒有檔案在讀取時可以點；點了以後換成第二步「標記設定檔」。第二步的「下一步」依離開第二步的三個條件決定；點了以後換成第三步「啟動設定」。第三步的「下一步」依抽樣筆數檢查決定；點了以後換成第四步「標記說明」。第四步的「下一步」換成「建立任務」，不帶右箭頭，MUST NOT 因為第四步沒填而不能點。點「上一步」回到前一步時，前面各步的內容 SHALL 原封不動。

來源：規格 03-02 §四個步驟 第 1–4 條與「單行道」、§標記說明 第 8 條、§業務流程「設定標記方式」主流程第 2 步與 A2、「設定啟動條件」A2、「建立任務」A2、S02、S04、S05、S198；task-new-basics clarification 決議 7；clarification Q3。

#### Scenario: 第一步看不到上一步

- **WHEN** 使用者剛進入第一步，查看操作列
- **THEN** 只有「取消」與「下一步」，沒有「上一步」

#### Scenario: 填完第一步才能進第二步

- **WHEN** 任務名稱、資料集、輸入類型、輸入欄位與輸出類型都已就緒，使用者點「下一步」
- **THEN** 進入第二步「標記設定檔」：進度指示第一格是完成、第二格是目前，焦點在卡片標題「標記設定檔」，操作列有「取消」「上一步」與「下一步」

#### Scenario: 回上一步內容還在

- **WHEN** 使用者已填完第一步並進到第二步，點「上一步」
- **THEN** 回到第一步，任務名稱、資料集檔案列、欄位用途、清單標題、對話串對應與三組選擇都還在

#### Scenario: 不能點的下一步用鍵盤也按不到

- **WHEN** 第一步條件沒有全部成立，使用者用 Tab 移到「下一步」並按 Enter
- **THEN** 停在第一步，什麼都沒有改變

#### Scenario: 第二步過關進第三步

- **WHEN** 使用者在第二步用預設設定點「下一步」
- **THEN** 進入第三步：進度指示前兩格完成、第三格「啟動設定」是目前，焦點在卡片標題「啟動設定」，操作列有「取消」「上一步」與「下一步」

#### Scenario: 從第三步回第二步設定還在

- **WHEN** 使用者在第二步把 PER 改名成 PERSON 後進第三步，再點「上一步」
- **THEN** 回到第二步，序列標註的標籤類型第一列是 PERSON

#### Scenario: 第三步過關進第四步

- **WHEN** 使用者在第三步保留預填的合格筆數，點「下一步」
- **THEN** 進入第四步：進度指示前三格完成、第四格「標記說明」是目前，焦點在卡片標題「標記說明」

#### Scenario: 第四步的下一步變成建立任務

- **WHEN** 使用者走到第四步，查看操作列
- **THEN** 右側依序是「上一步」與「建立任務」，「建立任務」沒有右箭頭而且可以點；兩組說明都空著時仍可以點

#### Scenario: 從第四步回第三步內容還在

- **WHEN** 使用者在第三步把筆數改成 13、關掉資料隔離，進第四步填了標記員說明，點「上一步」，再點「下一步」
- **THEN** 回到第三步時筆數是 13、資料隔離是關；再回到第四步時標記員說明還在

### Requirement: 新增任務不收目標門檻

新增任務的四個步驟 MUST NOT 顯示一致性指標、預設門檻或目標門檻，建立請求也 MUST NOT 接受目標門檻。剛建立的任務 SHALL 沒有任何目標門檻，每個輸出類型的生效門檻就是登錄的預設門檻。

來源：規格 03-02 §資料欄位（沒有這一欄）；規格 03-03 §資料欄位「目標一致性門檻」、§抽樣設定 第 10 條。

#### Scenario: 剛建立的任務沒有目標門檻

- **WHEN** 平台成員建立一個有實體辨識的任務，接著讀取任務設定
- **THEN** 實體辨識的 `targetThreshold` 是 `null`、`effectiveThreshold` 是 `0.8`

#### Scenario: 建立請求帶目標門檻被拒

- **WHEN** 建立請求多帶一個 `agreementThresholds` 欄位
- **THEN** 回 `422`，沒有建立任務

### Requirement: 檔案列的移除鈕滑過變紅

第一步資料集檔案與第四步附件的移除鈕，滑鼠移上去時 SHALL 變紅；任務詳情標記說明的附件移除鈕 SHALL 相同。「預覽資料集」不是移除，滑過 MUST 維持原本的顏色，靜態字色與旁邊的移除鈕相同。按鈕的大小、可存取名稱、停用的條件與按下的結果不變。

來源：issue #1177 與維護者 2026-12-22 的裁定（#1164 第 5 題）；原型 `.upload-file-remove`、`.guideline-item-remove`、`.upload-file-preview-btn`；ADR-005 D3、D4；frontend-agent-rules F5、F6；規格 03-02、03-03 沒有這些樣式的條文。

#### Scenario: 資料集檔案列的兩顆按鈕

- **WHEN** 上傳一個讀得到的資料集檔案，讀取「預覽資料集」與移除鈕的計算樣式，再把滑鼠依序移上去
- **THEN** 靜態時兩者都是透明底、字色 `--color-ink-muted`
- **AND** 滑鼠移上去時移除鈕的字色是 `--color-error`、底色 `--color-error-bg`；「預覽資料集」的字色是 `--color-primary-strong`、底色 `--color-primary-soft-bg`

#### Scenario: 附件的移除鈕

- **WHEN** 分別在新增任務第四步與任務詳情標記說明的編輯畫面加一個附件，把滑鼠移到移除鈕上
- **THEN** 兩頁的字色都是 `--color-error`、底色都是 `--color-error-bg`；移開後回到透明底、字色 `--color-ink-muted`
- **AND** 視窗寬度為 390px 時移除鈕仍在該列最右邊、完整可見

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
