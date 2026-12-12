# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 四個步驟的操作列與第二步骨架`
- TO: `### Requirement: 四個步驟的操作列與第三步骨架`

## MODIFIED Requirements

### Requirement: 建立選項的內容、語言與標頭

成功回應的 `data` SHALL 依序列出四個大分類（`key`、名稱、`selection`、底下的輸出類型 `key`、名稱與設定宣告 `settings`）、兩個輸入類型（`key`、名稱、`inputFieldCount`）、自動猜測的線索詞與還沒選輸入類型時的上限，以及任務名稱字數、單檔位元組與最少筆數三個上限。名稱與設定宣告裡給人看的字隨 `Accept-Language`，其餘值不隨語言改變；回應帶 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`。

來源：規格 03-02 §選這個任務要產出什麼 第 1–4、12 條、§自動猜測輸入欄位 第 1、2 條、§任務名稱 第 2 條、§上傳資料集 第 2 條、§每一種輸出類型的設定欄位 第 4–7 條、Q9、Q10、Q12；api-contract §Response。

#### Scenario: 中文的建立選項

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 送出 `GET /api/v1/task-creation-options`
- **THEN** `data.categories` 依序是 `classification`「分類」`single`（`single_label`「單一標籤」、`multi_label`「多標籤」）、`regression`「回歸」`single`（`single_dimension`「單維度」、`multi_dimension`「多維度」）、`sequence`「序列」`multiple`（`sequence_tagging`「序列標註」、`entity_recognition`「實體辨識」、`relation_identification`「關係識別」）、`generation`「生成」`multiple`（`free_text`「自由文字」）
- **AND** `data.inputTypes` 依序是 `{"key": "single_item", "name": "單一項目", "inputFieldCount": 1}` 與 `{"key": "item_pair", "name": "項目對", "inputFieldCount": 2}`
- **AND** `data.autoInputGuess` 是 `{"cues": ["text", "content", "sentence", "passage", "document", "body", "context"], "limitWithoutInputType": 1}`，`data.limits` 是 `{"taskNameMaxLength": 100, "datasetFileMaxBytes": 209715200, "datasetMinRecords": 2}`
- **AND** 回應標頭有 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`

#### Scenario: 英文的建立選項

- **WHEN** 同一位平台成員以 `Accept-Language: en` 送出同一個請求
- **THEN** 大分類名稱依序是 `Classification`、`Regression`、`Sequence`、`Generation`，輸入類型是 `Single item`、`Item pair`，`entity_recognition` 的名稱是 `Entity Recognition`
- **AND** 所有 `key`、順序、`selection`、`inputFieldCount`、線索詞與三個上限都與中文回應相同；外層 `message` 是 `Success`

#### Scenario: 建立選項不帶任務列表的分組

- **WHEN** 平台成員送出 `GET /api/v1/task-creation-options`
- **THEN** 每一個輸出類型物件恰好只有 `key`、`name` 與 `settings` 三個鍵，沒有 `group`

#### Scenario: 每一種輸出類型帶著設定宣告

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 讀取建立選項，查看 `sequence_tagging` 與 `free_text` 的 `settings`
- **THEN** `sequence_tagging` 是 `preview: "span_tagging"`、`rendersInput: true`、`rendersEvidence: false`、`showsPreviewTitle: false`、`previewOrder: 10`，`fields` 的 `key` 依序是 `entities`、`snap_unit`、`allow_bypass`，`rejectedKeys` 是一筆 `allow_overlapping`，`retiredKeys` 是空陣列
- **AND** `free_text` 是 `preview: "free_text"`、`rendersInput: true`、`rendersEvidence: true`、`previewOrder: 90`，`input_instruction` 的 `label` 是「輸入區說明」、`default` 是「請閱讀以下內容」、`maxLength` 是 100
- **AND** 八種輸出類型的 `previewOrder` 依序是序列標註 10、實體辨識 20、關係識別 30、單一標籤 40、多標籤 50、單維度 60、多維度 70、自由文字 90，`fields` 的最後一個都是 `allow_bypass`（`boolean`，`default: true`）

#### Scenario: 設定宣告的字隨語言

- **WHEN** 平台成員以 `Accept-Language: en` 讀取建立選項
- **THEN** `free_text` 的 `input_instruction` 的 `label` 是 `Input section instruction`、`default` 是 `Read the following content`；所有 `key`、`kind`、`required`、限制、數值預設值與 `previewOrder` 都與中文回應相同

### Requirement: 建立選項由設定提供並在啟動時驗證

大分類與輸出類型的對應、各大分類的選擇方式、輸入類型與它需要的輸入欄位數、線索詞與每一種輸出類型的設定宣告 SHALL 來自後端設定，調整它們 MUST NOT 需要改程式。設定只能引用輸出類型名單裡的 key，每一種輸出類型恰好歸在一個大分類、恰好有一份宣告；不合規則時服務 MUST 在啟動時失敗，不在請求時才回錯誤。

來源：`AGENTS.md` Hard Rule 5；規格 03-02 §目標 第 2 條、§選這個任務要產出什麼 第 13 條、§每一種輸出類型的設定欄位 第 4、7、8 條、Q10、Q11；system-design §元件清單「設定」列、§載入時的驗證；clarification Q9。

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

### Requirement: 第一步不送出資料集且建立選項碰不到答案

建立選項的回應 MUST NOT 含任何使用者、任務、資料集或權限矩陣的內容；建立者在第一步與第二步上傳、預覽、指定用途、換資料列來源、設定標記方式、在預覽上試標與換步時，瀏覽器 MUST NOT 把資料集內容或第二步的設定送到平台，平台也 MUST NOT 寫入任何任務、任務設定或資料集資料。

來源：`AGENTS.md` Hard Rule 6；規格 03-02 §四個步驟 補充條「按建立任務之前不寫入」；規格 05-03 §匯入前的預覽只屬於匯入前 第 1、3 條；system-design §為什麼資料集不送到後端、§第二步要後端做什麼 第 9 列。

#### Scenario: 以標記員身分讀建立選項取不到答案

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著）送出 `GET /api/v1/task-creation-options`，而那個任務的資料含標準答案 `gold_label`
- **THEN** 回應序列化後不含 `gold_label`、`answer`、`groundTruth`、`isTestItem` 或任何任務名稱與識別碼；`data` 只有四個設定鍵
- **AND** 任何輸出類型的 `fields` 都沒有 `key` 為 `show_reference` 或 `show_reference_to_annotator` 的欄位

#### Scenario: 走完第一步與回上一步都不送出資料集

- **WHEN** 平台成員上傳兩個資料集檔案、指定用途、換資料列來源、點「下一步」再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 沒有任何請求的 body 含檔案內容或任一筆紀錄的值；除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求
- **AND** 之後讀任務列表，任務數與上傳前相同

#### Scenario: 第二步設定與試標都不送出

- **WHEN** 平台成員進入第二步，改了標籤名稱、在預覽上試標、點「下一步」進第三步骨架再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；之後讀任務列表，任務數與進第二步前相同

### Requirement: 四個步驟的操作列與第三步骨架

操作列 SHALL 在左邊有「取消」，右邊有「上一步」（第一步沒有）與「下一步」。第一步的「下一步」只在六個條件都成立、而且沒有檔案在讀取時可以點；點了以後換成第二步「標記設定檔」。第二步的「下一步」依離開第二步的三個條件決定；點了以後換成第三步骨架：只有頁首、進度指示（前兩格完成、第三格目前）、卡片標題「啟動設定」與操作列，第三步的「下一步」MUST NOT 可以點。點「上一步」回到前一步時，前面各步的內容 SHALL 原封不動。

來源：規格 03-02 §四個步驟 第 1–3 條與「單行道」、§業務流程「設定標記方式」主流程第 2 步與 A2、S02、S04、S05；task-new-basics clarification 決議 7；clarification Q7。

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

#### Scenario: 第二步過關進第三步骨架

- **WHEN** 使用者在第二步用預設設定點「下一步」
- **THEN** 進入第三步：進度指示前兩格完成、第三格「啟動設定」是目前，卡片只有標題「啟動設定」，操作列有「取消」「上一步」與不能點的「下一步」

#### Scenario: 從第三步骨架回第二步設定還在

- **WHEN** 使用者在第二步把 PER 改名成 PERSON 後進第三步骨架，再點「上一步」
- **THEN** 回到第二步，序列標註的標籤類型第一列是 PERSON

## ADDED Requirements

### Requirement: 離開第二步的三個條件

第二步的「下一步」SHALL 只在三個條件都成立時可以點：所有已選輸出類型的設定都通過檢查、設定內容沒有格式或結構的錯誤、設定內容區沒有未儲存的改動。條件沒過時「下一步」MUST NOT 可以點，滑鼠與鍵盤都按不到；平台 MUST NOT 自動儲存或丟掉設定內容區的改動。關係識別的語意類型標籤是空的不擋。設定內容區屬 #761，這次後兩個條件在沒有設定內容區時視為成立。

來源：規格 03-02 §什麼時候才能離開第二步 第 1–3 條與補充條、§卡控機制 第二步「必填」「設定內容有錯」「未儲存」「語意類型標籤是空的」各列、S76、S77、S101；clarification Q1、Q2。

#### Scenario: 必填設定沒過時不能前進

- **WHEN** 使用者選了單一標籤，把一列標籤名稱清空，查看「下一步」
- **THEN** 「下一步」不能點；用 Tab 移到它按 Enter 也停在第二步，設定不變

#### Scenario: 有未儲存改動時擋下前進

- **WHEN** 所有已選輸出類型的設定都通過檢查，而設定內容區回報有未儲存的改動（這次以替身狀態模擬設定內容區）
- **THEN** 「下一步」不能點；第二步保存的設定沒有被自動改寫，設定內容區的改動也沒有被丟掉
- **AND** 這次只驗規則那一半；在真的設定內容區改了沒儲存、看到「請先儲存」提示的那一半由 #761 驗

#### Scenario: 設定內容有錯時擋下前進

- **WHEN** 所有已選輸出類型的設定都通過檢查，而設定內容區回報內容有格式錯誤（這次以替身狀態模擬設定內容區）
- **THEN** 「下一步」不能點

#### Scenario: 沒有設定內容區時用預設值就能前進

- **WHEN** 使用者選了關係識別（語意類型標籤是空的）與單一標籤，第一次進入第二步
- **THEN** 「下一步」可以點，沒有任何訊息

### Requirement: 第二步的設定在換步與切換頁籤時保留

第二步的設定 SHALL 保存在本頁，第一次選進的輸出類型用它的預設設定。點「上一步」回第一步再回來、切到別的頁籤再切回時，設定 SHALL 原樣還原；回第一步取消某種輸出類型時只移除那一種的設定，其餘保留，新加的用預設值。預覽上的試標只是畫面狀態，換步或切回後重新開始，MUST NOT 寫進設定、網址、頁籤層或瀏覽器的儲存。

來源：規格 03-02 §業務流程「設定標記方式」A2 與結果、§設定檔工具 補充條（取消輸出類型只移除那一種）；規格 07-02 §切換頁籤與狀態還原；`AGENTS.md` Hard Rule 6；task-new-basics clarification 決議 10。

#### Scenario: 回第一步再回來設定還在

- **WHEN** 使用者在第二步把 PER 改名成 PERSON、在多維度新增一個維度並在預覽上試標一段，點「上一步」再點「下一步」
- **THEN** PERSON 與新增的維度都在；預覽上先前的試標已清空

#### Scenario: 取消一種輸出類型只移除那一種

- **WHEN** 使用者在第二步改過單一標籤與單維度的設定，回第一步取消單維度、加選自由文字，再進第二步
- **THEN** 單一標籤的設定照舊，沒有單維度的面板，自由文字的面板是預設值

#### Scenario: 切回頁籤還原第二步的設定

- **WHEN** 使用者在第二步改了設定並試標幾段，點側欄「儀表板」，再點回新增任務頁籤
- **THEN** 沒有確認視窗；切回後停在第二步，設定都在，試標清空，面板的展開狀態依已選的數量重算

#### Scenario: 第二步的設定與試標不進瀏覽器儲存

- **WHEN** 使用者在第二步把標籤改名成「機密標籤」、在自由文字預覽的作答框打「試答」，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「機密標籤」或「試答」；新增任務頁籤的網址仍是 `/task-management/task-new`

#### Scenario: 確認離開後第二步的設定與預覽資料一起清掉

- **WHEN** 使用者在第二步把 PER 改名成 PERSON，點「取消」並在確認視窗選「離開」，再從任務列表點「新增任務」，上傳同一個資料集走到第二步
- **THEN** 序列標註的標籤類型回到預設的 PER、ORG、LOC；離開之後、重新上傳之前，本頁保留的內容裡沒有第二步的設定，也沒有上一個資料集的第一筆預覽
