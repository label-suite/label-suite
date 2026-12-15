## MODIFIED Requirements

### Requirement: 建立選項的內容、語言與標頭

成功回應的 `data` SHALL 依序列出四個大分類（`key`、名稱、`selection`、底下的輸出類型 `key`、名稱與設定宣告 `settings`）、兩個輸入類型（`key`、名稱、`inputFieldCount`、項目對名稱的退回名稱）、自動猜測的線索詞與還沒選輸入類型時的上限，以及六個上限。名稱、設定宣告與退回名稱裡給人看的字隨 `Accept-Language`，其餘值不隨語言改變；回應帶 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`。

來源：規格 03-02 §選這個任務要產出什麼 第 1–4、12 條、§自動猜測輸入欄位 第 1、2 條、§任務名稱 第 2 條、§上傳資料集 第 2 條、§每一種輸出類型的設定欄位 第 4–7 條、§項目對名稱 第 4 條、Q9、Q10、Q12；clarification Q15、Q17、Q18；api-contract §Response。

#### Scenario: 中文的建立選項

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 送出 `GET /api/v1/task-creation-options`
- **THEN** `data.categories` 依序是 `classification`「分類」`single`（`single_label`「單一標籤」、`multi_label`「多標籤」）、`regression`「回歸」`single`（`single_dimension`「單維度」、`multi_dimension`「多維度」）、`sequence`「序列」`multiple`（`sequence_tagging`「序列標註」、`entity_recognition`「實體辨識」、`relation_identification`「關係識別」）、`generation`「生成」`multiple`（`free_text`「自由文字」）
- **AND** `data.inputTypes` 依序是 `{"key": "single_item", "name": "單一項目", "inputFieldCount": 1, "itemNameFallbacks": null}` 與 `{"key": "item_pair", "name": "項目對", "inputFieldCount": 2, "itemNameFallbacks": ["句子 A", "句子 B"]}`
- **AND** `data.autoInputGuess` 是 `{"cues": ["text", "content", "sentence", "passage", "document", "body", "context"], "limitWithoutInputType": 1}`，`data.limits` 是 `{"taskNameMaxLength": 100, "datasetFileMaxBytes": 209715200, "datasetMinRecords": 2, "configFileMaxBytes": 1048576, "itemNameMaxLength": 100, "prefillDistinctValuesMax": 500}`
- **AND** 回應標頭有 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`

#### Scenario: 英文的建立選項

- **WHEN** 同一位平台成員以 `Accept-Language: en` 送出同一個請求
- **THEN** 大分類名稱依序是 `Classification`、`Regression`、`Sequence`、`Generation`，輸入類型是 `Single item`、`Item pair`，`item_pair` 的 `itemNameFallbacks` 是 `["Sentence A", "Sentence B"]`，`entity_recognition` 的名稱是 `Entity Recognition`
- **AND** 所有 `key`、順序、`selection`、`inputFieldCount`、線索詞與六個上限都與中文回應相同；外層 `message` 是 `Success`

#### Scenario: 建立選項不帶任務列表的分組

- **WHEN** 平台成員送出 `GET /api/v1/task-creation-options`
- **THEN** 每一個輸出類型物件恰好只有 `key`、`name` 與 `settings` 三個鍵，沒有 `group`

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

大分類與輸出類型的對應、各大分類的選擇方式、輸入類型與它需要的輸入欄位數與退回名稱、線索詞、每一種輸出類型的設定宣告、範本、帶入的形狀與實體來源 SHALL 來自後端設定，調整它們 MUST NOT 需要改程式。設定只能引用名單裡的 key，每一種輸出類型恰好歸在一個大分類、恰好有一份宣告；不合規則時服務 MUST 在啟動時失敗，不在請求時才回錯誤。

來源：`AGENTS.md` Hard Rule 5；規格 03-02 §目標 第 2 條、§選這個任務要產出什麼 第 13 條、§每一種輸出類型的設定欄位 第 4、7、8 條、§設定檔工具 第 2 條、§階層標籤 第 11 條、Q8、Q10、Q11；system-design §載入時多加的驗證；clarification Q6。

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

### Requirement: 第一步不送出資料集且建立選項碰不到答案

建立選項的回應 MUST NOT 含任何使用者、任務、資料集或權限矩陣的內容；建立者在第一步與第二步上傳、預覽、指定用途、換資料列來源、設定標記方式、從資料集帶入、使用範本、上傳設定檔、在設定內容區儲存、在預覽上試標與換步時，瀏覽器 MUST NOT 把資料集內容、設定檔或第二步的設定送到平台，平台也 MUST NOT 寫入任何任務、任務設定或資料集資料。

來源：`AGENTS.md` Hard Rule 6；規格 03-02 §四個步驟 補充條「按建立任務之前不寫入」、§從資料集帶入預設值 警示框；規格 05-03 §匯入前的預覽只屬於匯入前 第 1、3 條；system-design §從資料集帶入的資料從哪裡來。

#### Scenario: 以標記員身分讀建立選項取不到答案

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著）送出 `GET /api/v1/task-creation-options`，而那個任務的資料含標準答案 `gold_label`
- **THEN** 回應序列化後不含 `gold_label`、`answer`、`groundTruth`、`isTestItem` 或任何任務名稱與識別碼；`data` 只有四個設定鍵
- **AND** 任何輸出類型的 `fields` 與 `template` 都沒有 `show_reference` 或 `show_reference_to_annotator`

#### Scenario: 走完第一步與回上一步都不送出資料集

- **WHEN** 平台成員上傳兩個資料集檔案、指定用途、換資料列來源、點「下一步」再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 沒有任何請求的 body 含檔案內容或任一筆紀錄的值；除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求
- **AND** 之後讀任務列表，任務數與上傳前相同

#### Scenario: 第二步設定與試標都不送出

- **WHEN** 平台成員以有輸出欄位的資料集進入第二步、等帶入完成，改了標籤名稱、點一顆範本、上傳一個設定檔並按「儲存」、在預覽上試標、點「下一步」進第三步骨架再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；之後讀任務列表，任務數與進第二步前相同

### Requirement: 新增任務的內容只在記憶體並在離開時清掉

本頁保留的內容（含帶入的彙總與設定內容區的草稿）MUST NOT 寫進網址、瀏覽器的 `sessionStorage`、`localStorage` 或 IndexedDB，頁籤層保存的資料只有網址與旗標。確認離開、新增任務頁籤被關掉（含沒改過直接關、全部關閉、失權畫面上關閉）與登入狀態結束時，系統 SHALL 清掉本頁保留的內容並停止讀取中的檔案與帶入；之後再開新增任務一律從空白的第一步開始。

來源：規格 03-02 §離開這一頁與重新整理 第 2、5 條、§卡控機制「從別的地方進入這一頁」、§從資料集帶入預設值 警示框；規格 07-02 §切換頁籤與狀態還原 第 6 條、Q17；task-new-basics clarification 決議 10；`AGENTS.md` Hard Rule 6。

#### Scenario: 頁籤保存的資料不含資料集內容

- **WHEN** 使用者上傳一個含 `gold_label` 欄的資料集並填了任務名稱「機密任務」，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「機密任務」、`gold_label` 或資料集裡任一筆的值；新增任務頁籤的網址是 `/task-management/task-new`

#### Scenario: 帶入結果與設定內容不進瀏覽器儲存

- **WHEN** 使用者以輸出欄位 `sentiment` 值為「機密值」的資料集進入第二步、等帶入完成，再在設定內容區打「草稿字」不儲存，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「機密值」或「草稿字」

#### Scenario: 從別的地方進來就從空白開始

- **WHEN** 使用者填了任務名稱並上傳檔案，關閉新增任務頁籤並選「離開」，再從任務列表點「新增任務」
- **THEN** 停在空白的第一步，沒有任務名稱、沒有檔案列

#### Scenario: 帶入讀取中確認離開會停止讀取

- **WHEN** 帶入讀取中，使用者點「取消」並在確認視窗選「離開」，再點「新增任務」
- **THEN** 停在空白的第一步；之後頁面沒有收到上一次帶入的結果，也沒有出現帶入讀取中或失敗的訊息

#### Scenario: 登出後下一位看不到上一位的內容

- **WHEN** 平台成員 A 在新增任務填了任務名稱並上傳檔案後登出，同一個瀏覽器分頁由平台成員 B 登入並開新增任務
- **THEN** B 看到的是空白的第一步

### Requirement: 第二步的設定在換步與切換頁籤時保留

第二步的設定（含階層標籤樹、項目對名稱與實體來源記錄）與設定內容區的草稿 SHALL 保存在本頁，第一次選進的輸出類型用它的預設設定或帶入的值。點「上一步」回第一步再回來、切到別的頁籤再切回時，設定與草稿 SHALL 原樣還原；回第一步取消某種輸出類型時只移除那一種的設定，其餘保留。預覽上的試標與無法判定的勾選只是畫面狀態，換步或切回後重新開始，MUST NOT 寫進設定、網址、頁籤層或瀏覽器的儲存。

來源：規格 03-02 §業務流程「設定標記方式」A2 與結果、§設定檔工具 補充條（取消輸出類型只移除那一種）、§什麼時候才能離開第二步 補充條、S169；規格 07-02 §切換頁籤與狀態還原；`AGENTS.md` Hard Rule 6；task-new-basics clarification 決議 10。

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

#### Scenario: 第二步的設定與試標不進瀏覽器儲存

- **WHEN** 使用者在第二步把標籤改名成「機密標籤」、在自由文字預覽的作答框打「試答」，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「機密標籤」或「試答」；新增任務頁籤的網址仍是 `/task-management/task-new`

#### Scenario: 確認離開後第二步的設定與預覽資料一起清掉

- **WHEN** 使用者在第二步把 PER 改名成 PERSON，點「取消」並在確認視窗選「離開」，再從任務列表點「新增任務」，上傳同一個資料集走到第二步
- **THEN** 序列標註的標籤類型回到預設的 PER、ORG、LOC；離開之後、重新上傳之前，本頁保留的內容裡沒有第二步的設定、設定內容區的草稿、帶入的結果，也沒有上一個資料集的第一筆預覽

## ADDED Requirements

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

## REMOVED Requirements

### Requirement: 離開第二步的三個條件

**Reason**：設定內容區已經存在，原本的 Scenario「沒有設定內容區時用預設值就能前進」與兩個以替身狀態模擬設定內容區的 Scenario 不再成立；行為改寫在新的「第二步的下一步由三個條件決定」。

**Migration**：「必填設定沒過時不能前進」原樣移過去；「有未儲存改動時擋下前進」「設定內容有錯時擋下前進」改以真的設定內容區驗；「沒有設定內容區時用預設值就能前進」由「用預設值就能前進」取代。
