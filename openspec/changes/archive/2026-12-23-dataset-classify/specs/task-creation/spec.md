# Spec Delta

<!--
只改步驟名稱、行為沒有變的 Requirement（審查可以略過）：
- 建立選項的內容、語言與回應標頭（來源一行也縮短了）
- 建立選項由設定提供並在啟動時驗證
- 取消與關閉頁籤用同一個離開確認
- 標記設定檔的下一步由三個條件決定
- 建立請求的形狀
- 建立前再驗一次整份設定
- 啟動設定的提示與抽樣筆數欄位
- 抽樣筆數依大分類預填
- 抽樣筆數沒過時下一步不能點
- 資料隔離開關
- 標記說明的兩組說明與附件
- 說明字數上限
- 送出中不能重複送出
- 建立成功後前往任務詳情並清掉暫存
- 同一次建立帶同一個識別
- 按 F5 或關閉瀏覽器分頁時由瀏覽器先問
- 深色模式、減少動畫與手機寬度
- 標記設定檔的設定在換步、切換頁籤與重新整理時保留
- 新增任務不收目標門檻
- 檔案列的移除鈕滑過變紅

原文還在 `dataset-import`（#1199）的 delta，等它封存後才在主規格裡：
- 對話串的子欄位不是第一層欄位
- 只帶一半的資料集不當成舊表單
-->

## RENAMED Requirements

- FROM: `### Requirement: 第二步的下一步由三個條件決定`
- TO: `### Requirement: 標記設定檔的下一步由三個條件決定`

## ADDED Requirements

### Requirement: 第一步逐檔擋下資料集的上限

加上某個檔案就會超過 10 個檔案、合計 400 MB、200,000 筆，或那個檔案有單筆超過 1 MB、超過 1,000 個第一層欄位時，SHALL 只擋下那一個檔案並說明是哪一項與上限；檔名有平台不收的符號時也 SHALL 在選檔時擋下。上限的數字 SHALL 由建立選項提供。

來源：規格 03-02 §上傳資料集 第 8、9、12 條、§卡控機制、§邊界情況、Q44；api-contract §前端要配合的 第 4 件；03-02-S263。

#### Scenario: 超過資料集上限時擋下那一個檔案

- **WHEN** 使用者要加的 `x.json` 分別：是第 11 個；加上它合計超過 400 MB；加上它共 200,001 筆；第 7 筆超過 1 MB；有 1,001 個欄位
- **THEN** 每一次只有 `x.json` 沒有加入，依序寫「「x.json」：資料集超過 10 個檔案上限」「「x.json」：所有檔案合計超過 400 MB 上限」「「x.json」：資料列合計 200,001 筆，超過 200,000 筆上限」「「x.json」：第 7 筆超過 1 MB 上限」「「x.json」：欄位超過 1,000 個上限」；已通過的檔案不變

#### Scenario: 剛好在上限

- **WHEN** 資料集剛好 10 個檔案、合計 200,000 筆，其中另有一筆不是物件
- **THEN** 都加入，總筆數是 200,000，不是物件的那筆不算

#### Scenario: 檔名有不收的符號

- **WHEN** 使用者選擇檔名是 `a:b.json` 的檔案
- **THEN** 沒有加入，寫「「a:b.json」的檔名有不能用的符號，請改名後重新上傳。不能用：\ / : < > " | ? *」

### Requirement: 平台擋下的資料集問題說出檔案與第幾筆

平台因資料集拒絕建立時，畫面 SHALL 用檔案序號對回自己的檔名，照平台的編號寫第幾筆與哪一種問題；MUST NOT 寫出欄位名稱與內容，也 MUST NOT 顯示平台的訊息。畫面 SHALL 停在「標記說明」，已填的內容都留著。

來源：規格 03-02 §上傳資料集 第 10–12 條、Q45；ui-design §錯誤碼對到畫面上的字；03-02-S266。

#### Scenario: 讀不了的紀錄在畫面上說出第幾筆

- **WHEN** 使用者點「建立任務」，第二個檔案 `b.json` 有兩個同名的欄位，分別在第 7 筆裡、在資料列外面
- **THEN** 停在「標記說明」，已填的內容都還在；分別寫「「b.json」：第 7 筆有同名的欄位，請修正來源檔後重新上傳」「「b.json」有同名的欄位，請修正來源檔後重新上傳」，沒有欄位名稱與內容

#### Scenario: 其他讀不了的紀錄

- **WHEN** `a.json` 第 3 筆分別有存不下的數字、超過 100 層
- **THEN** 分別寫「「a.json」：第 3 筆有平台存不下的數字，請修正來源檔後重新上傳」「「a.json」：第 3 筆的內容超過 100 層，請修正來源檔後重新上傳」

#### Scenario: 不是物件的紀錄不影響第幾筆

- **WHEN** 檔案第 2 筆是數字 `5`，第 4 筆有同名的欄位
- **THEN** 寫的是第 4 筆，不是第 3 筆

#### Scenario: 沒有對應文字的代碼

- **WHEN** 平台回一個畫面不認得的代碼，分別有、沒有檔案序號
- **THEN** 前者寫「「a.json」沒有通過平台的檢查，請確認分類與檔案內容後再試一次。」；後者寫「任務沒有建立成功。…」；都沒有當成成功

### Requirement: 總筆數不同時告訴建立者

建立成功而平台數的總筆數和畫面算的不同時，畫面 SHALL 在前往任務詳情後告訴建立者兩個筆數。

來源：規格 03-02 §建立任務 第 9 條、§邊界情況、Q46；clarification P9；03-02-S268。

#### Scenario: 總筆數不同時告訴建立者

- **WHEN** 平台那一半：宣告 100 筆、實際送出 50 筆的檔案，抽樣筆數是 20
- **THEN** 回 `201`，`datasetRecordCount` 是 50

#### Scenario: 總筆數不同時的畫面

- **WHEN** 畫面那一半：這一頁算出來是 100 筆，建立的回應寫 50 筆
- **THEN** 前往任務詳情，通知第二行是「實際匯入 50 筆，和剛才顯示的 100 筆不同。」；兩個筆數相同時沒有這一行

### Requirement: 建立時說明正在上傳並等夠久

點「建立任務」後 SHALL 說明正在上傳並匯入；畫面 SHALL 至少等 15 分鐘，沒收到結果時以同一次建立的識別再送。

來源：#1200 決定第 11 題；規格 03-02 §建立任務 第 4、5 條；system-design §上限、時間與量測。

#### Scenario: 上傳中的說明

- **WHEN** 使用者點「建立任務」，回應在 6 分鐘後才到
- **THEN** 期間寫「正在上傳並匯入資料集，檔案較大時可能要幾分鐘，請不要關閉這個分頁。」，按鈕不能再點，沒有先當成失敗；之後照回應的結果顯示

### Requirement: 建立成功後一定清掉瀏覽器裡的資料

建立成功後瀏覽器裡的暫存清不掉時，SHALL 不影響建立成功並說明；下次打開平台 SHALL 先清完才讀任何暫存，仍清不掉就 MUST NOT 讀它。

來源：#1200 決定第 13 題；規格 05-03 Q20；規格 03-02 §離開這一頁與重新整理 第 6 條；ui-design N26。

#### Scenario: 暫存清不掉

- **WHEN** 建立成功，瀏覽器拒絕刪除保存的內容；使用者之後重新打開平台，這次可以刪除
- **THEN** 建立照常成功，通知多一行「這次填寫的內容還留在瀏覽器裡，下次打開平台時會清掉。」；重新打開後先清掉，再開新增任務是空白的第一步

#### Scenario: 下次仍然清不掉

- **WHEN** 重新打開平台時仍刪不掉
- **THEN** 新增任務從空白的第一步開始，沒有還原那份內容

### Requirement: 只有 id 可以沒有用途就當清單標題

建立時，清單標題指到沒有用途的欄位，SHALL 只有名稱叫 `id` 時收；其他 SHALL 拒絕。

來源：規格 03-02 §清單標題 第 2、10 條；api-contract §createTask。

#### Scenario: 沒有用途的欄位當清單標題

- **WHEN** 直接送出建立，清單標題分別是沒有用途的 `id` 與沒有用途的 `note`
- **THEN** 前者回 `201`；後者回 `400`，`errors` 有 `payload.listTitle` 的 `list_title_column`

### Requirement: 建立選項的內容、語言與回應標頭

成功回應的 `data` SHALL 依序列出四個大分類（`key`、名稱、`selection`、試標比例 `dryRunSampleRatio`、底下的輸出類型 `key`、名稱、設定宣告 `settings` 與一致性指標 `agreementMetric`）、兩個輸入類型（`key`、名稱、`inputFieldCount`、項目對名稱的退回名稱）、自動猜測的線索詞與還沒選輸入類型時的上限，以及十五個上限。名稱、設定宣告、指標名稱與退回名稱裡給人看的字隨 `Accept-Language`，其餘值不隨語言改變；回應帶 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`。

來源：規格 03-02 §選這個任務要產出什麼、§自動猜測輸入欄位、§上傳資料集 第 2、8 條、§個資審查、§每一種輸出類型的設定欄位、§啟動設定、§標記說明 第 5 條、Q9、Q10、Q12、Q44；api-contract §getTaskCreationOptions；規格 05-02 §八種輸出類型各自的主指標與門檻 第 2 條。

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

#### Scenario: 建立選項帶標記設定檔的進階宣告

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 讀取建立選項
- **THEN** 每一種輸出類型的 `settings` 都有 `template`（物件或 `null`）、`prefill` 與 `entitySource` 三個鍵；`multi_label` 的 `label_options` 欄位有 `maxDepth: 8`、`maxNodes: 500`、`maxTextLength: 100`，`prefill` 是 `{"shapes": ["label_list", "label_paths"], "seeds": "label_options"}`
- **AND** `relation_identification` 的 `entitySource` 是 `{"key": "source_output", "outputType": "entity_recognition"}`、`prefill` 是 `{"shapes": ["triples"], "seeds": "relation_types"}`；其餘七種的 `entitySource` 都是 `null`
- **AND** `sequence_tagging` 與 `entity_recognition` 的 `prefill.shapes` 都是 `["spans"]`、`seeds` 是 `null`；`single_label` 是 `["label"]` 種 `label_options`；`single_dimension` 是 `["number"]`；`multi_dimension` 是 `["number_map"]` 種 `dimensions`；`free_text` 是 `["text"]`

#### Scenario: 設定宣告的字隨語言

- **WHEN** 平台成員以 `Accept-Language: en` 讀取建立選項
- **THEN** `free_text` 的 `input_instruction` 的 `label` 是 `Input section instruction`、`default` 是 `Read the following content`；`free_text` 的 `template` 不是 `null` 時，它的兩段說明也是英文；所有 `key`、`kind`、`required`、限制、數值預設值、`previewOrder`、`prefill` 與 `entitySource` 都與中文回應相同

### Requirement: 按建立任務之前不送出資料集且建立選項碰不到答案

建立選項的回應 MUST NOT 含任何使用者、任務、資料集或權限矩陣的內容；建立者在五個步驟裡上傳、預覽、指定用途、換資料列來源、選分類、填個資審查、設定標記方式、從資料集帶入、使用範本、上傳設定檔、在設定內容區儲存、在預覽上試標、填啟動設定與標記說明、加入附件與換步時，瀏覽器 MUST NOT 把資料集內容、設定檔、「標記設定檔」的設定、說明或附件送到平台，平台也 MUST NOT 寫入任何任務、任務設定或資料集資料；只有按「建立任務」才送出建立請求。

來源：`AGENTS.md` Hard Rule 6；規格 03-02 §五個步驟 補充條「按建立任務之前不寫入」、§從資料集帶入預設值 警示框；規格 05-03 §匯入前的預覽只屬於匯入前 第 1、3 條；system-design §測試集答案隔離；clarification Q1；規格 05-03 Q15（#1200）。

#### Scenario: 以標記員身分讀建立選項取不到答案

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著）送出 `GET /api/v1/task-creation-options`，而那個任務的資料含標準答案 `gold_label`
- **THEN** 回應序列化後不含 `gold_label`、`answer`、`groundTruth`、`isTestItem` 或任何任務名稱與識別碼；`data` 只有四個設定鍵
- **AND** 任何輸出類型的 `fields` 與 `template` 都沒有 `show_reference` 或 `show_reference_to_annotator`

#### Scenario: 走完第一步與回上一步都不送出資料集

- **WHEN** 平台成員上傳兩個資料集檔案、指定用途、換資料列來源、點「下一步」再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 沒有任何請求的 body 含檔案內容或任一筆紀錄的值；除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求
- **AND** 之後讀任務列表，任務數與上傳前相同

#### Scenario: 標記設定檔設定與試標都不送出

- **WHEN** 平台成員以有輸出欄位的資料集進入「標記設定檔」、等帶入完成，改了標籤名稱、點一顆範本、上傳一個設定檔並按「儲存」、在預覽上試標、點「下一步」進「啟動設定」再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；之後讀任務列表，任務數與進「標記設定檔」前相同

#### Scenario: 走到標記說明按建立任務之前都不送出

- **WHEN** 平台成員走到「啟動設定」改了筆數與資料隔離，進「標記說明」填兩組說明、上傳兩個附件、打開強制顯示，再回「啟動設定」又回「標記說明」，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；按「建立任務」之後才恰好有一個 `POST /api/v1/tasks`

### Requirement: 進入新增任務時先確認權限再顯示五個步驟

使用者到達 `/task-management/task-new` 時，畫面 SHALL 先只顯示整頁骨架，拿到建立選項的 `200` 之後才顯示頁首主標題「新增任務」、副標題「依序完成五個步驟以建立標記任務」、五個步驟的進度指示（基本資料、欄位分類、標記設定檔、啟動設定、標記說明）與第一步；側欄目前位置 SHALL 是「任務管理」。網址 MUST NOT 帶任何查詢條件。

來源：規格 03-02 §五個步驟 第 1、2 條、S01；規格 03-01 §新增任務；規格 07-01 §目前位置 第 2 條；ui-design §頁面與路由；03-02-S01（#1200）。

#### Scenario: 五個步驟依序顯示

- **WHEN** 已登入的平台成員（`task.create` 開著）進入新增任務
- **THEN** 顯示「新增任務」與五個步驟的進度指示，依序是基本資料、欄位分類、標記設定檔、啟動設定、標記說明，停在第一步「基本資料」
- **AND** 側欄標示目前位置的是「任務管理」，網址是 `/task-management/task-new`

#### Scenario: 建立選項回來之前只有骨架

- **WHEN** 平台成員進入新增任務，建立選項的請求還沒有回應
- **THEN** 畫面上只有頁首與一張卡片的骨架，沒有進度指示、表單欄位或操作列

### Requirement: 取消與關閉頁籤用同一個離開確認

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

- **WHEN** 使用者在「標記說明」填了審核說明後點「取消」，確認視窗已顯示，點「繼續編輯」；另一次在「啟動設定」按 `Esc`
- **THEN** 視窗關閉，留在原本那一步，「標記說明」的說明、「啟動設定」的筆數與前面各步已填的內容都還在

#### Scenario: 在標記說明取消並離開不建立任務

- **WHEN** 使用者在「標記說明」上傳了一個附件，點「取消」並選「離開」
- **THEN** 回到任務列表，沒有送出任何 `POST /api/v1/tasks`，任務數與進新增任務前相同

#### Scenario: 關閉頁籤也會先確認

- **WHEN** 使用者已填了任務名稱並走到「啟動設定」，切到儀表板頁籤後點新增任務頁籤的關閉按鈕
- **THEN** 先切到新增任務頁籤，顯示本頁的「離開此頁面？」，不是瀏覽器的原生提示；選「繼續編輯」頁籤不關閉
- **AND** 再點一次關閉並選「離開」，頁籤關掉，回到儀表板頁籤

#### Scenario: 什麼都沒填就關閉新增任務的頁籤

- **WHEN** 使用者剛開新增任務頁籤、什麼都沒填，點它的關閉按鈕
- **THEN** 頁籤直接關掉，沒有跳確認

### Requirement: 建立時一次完成五件事並建出草稿

通過檢查的新建立 SHALL 在同一個動作裡寫入：任務（狀態草稿、抽樣筆數、資料隔離、強制顯示；最少標記者數取預設值 2）、建立者為生效中的專案負責人、「標記設定檔」設定的第 1 版、兩組說明與附件的第 1 版指引（兩組都空也建）；回 `201`，`data` 恰有 `taskId` 與 `datasetRecordCount`，後者是平台數出來的總筆數。建立者以外的人 MUST NOT 因此得到任何任務角色。

來源：規格 03-02 §建立任務 第 1、8 條與補充條、§啟動設定 補充條、§標記說明 第 1–4 條、§邊界情況「標記說明只上傳檔案…」「標記說明只填說明…」；clarification Q5、Q13（task-new-create）；api-contract §Response（task-new-create）；本 change clarification Q6（最少標記者數初值 2）、Q10（在任務詳情查看的那一半由 `task-members`、`task-settings` 驗）。

#### Scenario: 建立出來的任務是草稿

- **WHEN** 平台成員以合法內容建立任務
- **THEN** 回 `201`；那個任務的狀態是草稿，名稱與送出的 `name` 相同，任務列表的回應裡它的狀態是草稿

#### Scenario: 建立成功後成為專案負責人

- **WHEN** 平台成員完成五個步驟並建立成功（在任務詳情的成員管理查看見 `task-members`「建立成功後成為專案負責人」）
- **THEN** 那個任務恰好有一筆成員資格：建立者、角色專案負責人、狀態生效中
- **AND** 建立者的任務列表出現這個任務，那一列的 `canDelete` 是 `true`；另一位平台成員的任務列表沒有它

#### Scenario: 抽樣設定在任務詳情看到同一份

- **WHEN** 建立者在「啟動設定」把每回合抽樣筆數設成 7、關掉資料隔離，建立成功（在任務詳情查看見 `task-settings`「抽樣設定在任務詳情看到同一份」）
- **THEN** 那個任務保存的抽樣筆數是 7、資料隔離是關、最少標記者數是 2，建立者與建立時間記在任務上

#### Scenario: 標記說明存進任務

- **WHEN** 建立者在「標記說明」的標記員那一組填了「先讀完整句」並上傳 `guide.pdf`，審核員那一組空著，建立成功（在任務詳情查看見 `task-settings`「標記說明存進任務」）
- **THEN** 那個任務的第 1 版指引：標記員那一組的說明是「先讀完整句」、附件恰好一個 `guide.pdf`（大小與內容和上傳的相同）；審核員那一組的說明是空字串、附件清單是空的

#### Scenario: 標記說明整步可以空著

- **WHEN** 建立者走到「標記說明」，什麼都不填就點「建立任務」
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

#### Scenario: 標記設定檔的設定存成第 1 版

- **WHEN** 平台成員送出單一標籤、標籤 `positive` 與 `negative`、`allow_bypass: true`、欄位 `text` 是輸入、`label` 是輸出、`source` 不使用、100 筆的資料集
- **THEN** 那個任務的設定版本恰好一個、版本號 1；它記下大分類、輸入類型、輸出類型清單 `["single_label"]`、單一標籤的設定片段、欄位用途只有 `text` 與 `label` 兩個、資料集總筆數 100
- **AND** 以「單一標籤」篩選任務列表時這個任務在結果裡，以「多標籤」篩選時不在

### Requirement: 答案在建立時只進不出

資料集的紀錄 SHALL 只在來源檔那幾段，建立請求的 `payload` 只帶欄位名、用途、分類、審查與設定；標準答案與個資只進不出。建立的回應 SHALL 只有 `taskId` 與 `datasetRecordCount`，錯誤回應 MUST NOT 帶送來的值、檔名、欄位名稱、說明文字或內部識別碼。審核員那一組說明與附件與標記員那一組分開保存，這個端點不回任何一組。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣 下方條列；規格 05-03 §匯入前的預覽只屬於匯入前 第 1 條；clarification Q1；api-contract §欄位遮蔽。

#### Scenario: 紀錄的值只在來源檔裡

- **WHEN** 平台成員上傳一個含 `gold_label` 欄、值為 `GOLD-CANARY-5521` 的資料集，把它標成標準答案，走完五個步驟並點「建立任務」，記錄送出的請求
- **THEN** `GOLD-CANARY-5521` 只出現在 `datasetFiles` 那一段；`payload` 與附件裡找不到它，也沒有任何一筆紀錄的值
- **AND** 之後那個任務保存的設定版本裡找不到 `GOLD-CANARY-5521` 與 `gold_label`

#### Scenario: 以標記員身分建立任務只拿回自己的任務 ID

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著），那個任務的審核員說明含 `REVIEW-CANARY-8812`；他以 20 筆的資料集建立一個新任務
- **THEN** 回應的 `data` 恰好是 `{"taskId": "<新任務的 ID>", "datasetRecordCount": 20}`；整個回應找不到 `REVIEW-CANARY-8812`、任何說明文字、附件檔名或別的任務 ID

#### Scenario: 帶資料集建立時回應只有總筆數

- **WHEN** 平台成員帶三種受保護各一欄的資料集建立任務，值、欄位名稱、檔名與審查依據都帶記號；另一次因為切分不合法被拒絕
- **THEN** 成功的 `data` 恰有 `taskId` 與 `datasetRecordCount`；兩個回應都找不到記號，也沒有受保護的欄數、測試集或缺答案的筆數

### Requirement: 啟動設定的提示與抽樣筆數欄位

「啟動設定」SHALL 依序顯示提示「完成任務建立後，再邀請標記員與審核員加入任務。」與「抽樣設定」框：框內是「每回合抽樣筆數」與它的「?」說明泡泡、一個數字欄位，以及「資料隔離」開關。畫面 MUST NOT 顯示百分比、抽樣分佈的進度條或圖例。

來源：規格 03-02 §啟動設定 第 1–3、6 條與補充條、S175、S186；clarification Q7；ui-design §啟動設定「啟動設定」。

#### Scenario: 啟動設定提示成員在建立後邀請

- **WHEN** 使用者進入「啟動設定」，查看開頭的提示
- **THEN** 卡片標題「啟動設定」之下第一個元素是提示「完成任務建立後，再邀請標記員與審核員加入任務。」

#### Scenario: 啟動設定沒有進度條

- **WHEN** 使用者在「啟動設定」查看抽樣設定
- **THEN** 只有一個「每回合抽樣筆數」數字欄位，沒有抽樣分佈的進度條、百分比或「總筆數／試標／正式」圖例

#### Scenario: 說明泡泡寫出範圍

- **WHEN** 資料集共 100 筆，使用者以鍵盤聚焦「每回合抽樣筆數」旁的「?」
- **THEN** 泡泡顯示「每回合抽樣筆數要是 1 到 99 之間的整數（資料集共 100 筆，試標只抽其中一部分）。」；按 `Esc` 收起

### Requirement: 標記說明的兩組說明與附件

「標記說明」SHALL 先顯示「此步驟為選填。不上傳說明，仍可完成任務建立。」，接著上下排的「提供給標記員」與「提供給審核員」兩組，每組有自己的說明欄位、上傳區與附件清單，兩組彼此獨立；最下方是預設關閉的「開始標記前強制顯示」。進「標記說明」時兩個附件清單都是空的。

來源：規格 03-02 §標記說明 第 1–5、7 條與補充條、S193、S194、S197；Ready gate 落差 3、6；ui-design §標記說明「標記說明」。

#### Scenario: 兩組附件清單彼此獨立

- **WHEN** 使用者在標記員那一組上傳了兩個檔案，查看審核員那一組
- **THEN** 它的清單是空的

#### Scenario: 附件支援多檔與逐檔移除

- **WHEN** 使用者在一組裡一次上傳 `a.pdf`、`b.png`、`c.md`，移除 `b.png`
- **THEN** 只有 `b.png` 那一列消失，`a.pdf` 與 `c.md` 還在；焦點落在 `c.md` 的移除鈕

#### Scenario: 附件清單的類型標記跟著語言

- **WHEN** 使用者上傳 `a.pdf`、`b.png`、`c.md`，再把介面切成英文
- **THEN** 類型標記依序是「PDF」「圖片」「Markdown」，切到英文後是 `PDF`、`Image`、`Markdown`

#### Scenario: 進標記說明時附件清單是空的

- **WHEN** 使用者選了任何輸出類型後第一次進入「標記說明」
- **THEN** 兩組的附件清單都是空的，沒有自動放入的檔案

#### Scenario: 強制顯示預設關閉

- **WHEN** 使用者第一次走到「標記說明」，查看「開始標記前強制顯示」
- **THEN** 是關閉的，說明寫「啟用後，標記員進入作業前必須先閱讀說明」

### Requirement: 建立沒有成功時留在標記說明

建立回失敗、重送衝突、權限被收回或設定沒過時，畫面 SHALL 留在「標記說明」、已填的內容與附件 MUST NOT 被清掉，在操作列正上方顯示對應的說明並把焦點移過去，「建立任務」可以再按；MUST NOT 換成頁籤內的無權限畫面。換了帳號時照「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」，不留在這裡。

來源：規格 03-02 §建立任務 第 3、6、7 條、Q19、S207；Ready gate 落差 4；clarification Q8、Q11；ui-design §建立失敗與其他四種狀態；#1200 ui-design §錯誤碼對到畫面上的字。

#### Scenario: 建立失敗後留在標記說明

- **WHEN** 使用者在「標記說明」填了說明並上傳一個附件，點「建立任務」，平台回 `500`
- **THEN** 停在「標記說明」，說明與附件都在；操作列正上方顯示「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」，焦點在這段說明；「建立任務」可以再點
- **AND** 網路中斷、逾時、`422` 與 `403 CSRF_FAILED` 時顯示同一句；`413` 時寫「送出的檔案太大，任務沒有建立。請減少檔案後再試一次。」

#### Scenario: 重送衝突時留在標記說明並說明

- **WHEN** 平台對建立請求回 `409 TASK_CREATE_CONFLICT`
- **THEN** 停在「標記說明」，內容都在；說明是「這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。」

#### Scenario: 平台端的抽樣筆數沒過時說明原因

- **WHEN** 平台對建立請求回 `400 TASK_CREATE_INVALID`，`errors` 只有 `payload.samplingValue` 的 `out_of_range`
- **THEN** 停在「標記說明」，內容都在；說明有「啟動設定」既有的抽樣筆數那一句與「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」

#### Scenario: 平台端的設定重驗沒過時說明是哪一個面板

- **WHEN** 使用者在第一步先勾「序列」的序列標註、再勾「分類」的多標籤（面板 1 是序列標註、面板 2 是多標籤，整份設定的 `outputs` 依同一個順序），畫面上的檢查通過，平台卻回 `400 TASK_CREATE_INVALID`，`errors` 第一筆是 `payload.config.outputs.1.config.label_options.0.color` 的 `branch_color`
- **THEN** 停在「標記說明」，內容都在；說明以「第三步的設定沒有通過檢查：2. 多標籤：」開頭、以「請按「上一步」回去修正。」結尾，原因沿用「標記設定檔」阻擋列對 `branch_color` 的句子

#### Scenario: 權限被收回時留在標記說明

- **WHEN** 平台對建立請求回 `403 PERMISSION_DENIED`
- **THEN** 停在「標記說明」，內容都在，說明是「無權限建立任務」；畫面沒有變成「無法開啟新增任務」

#### Scenario: 再按一次時先拿掉說明

- **WHEN** 建立失敗的說明顯示中，使用者再點「建立任務」
- **THEN** 說明先消失、按鈕進入「建立中…」；這次成功就照成功的流程走

### Requirement: 重新整理後還原原本那一步與全部內容

使用者確認重新整理後，頁面 SHALL 先顯示整頁骨架，讀回保存的內容與建立選項後停在原本那一步，回填任務名稱（含字數計數）、三組選擇、資料集檔案列表與欄位預覽、清單標題、對話串對應、每個檔案的分類與審查、「標記設定檔」的設定與預覽、「啟動設定」的筆數與資料隔離、「標記說明」的說明、附件與強制顯示、這一次建立的識別。資料集或附件沒存下時，其餘照常還原並說明要重選。

來源：規格 03-02 §離開這一頁與重新整理 第 4 條、Q17、S68；Ready gate 落差 7；clarification Q2；ui-design §重新整理後的還原、E11、C3；分類與審查的還原見 `dataset-classification`（#1200）。

#### Scenario: 重新整理後還原到原本那一步

- **WHEN** 使用者填了任務名稱「情感分類」、上傳一個資料集、選「分類」的單一標籤、走到「啟動設定」把筆數改成 13，按 F5 並在瀏覽器的確認視窗選繼續
- **THEN** 先是整頁骨架，接著直接停在「啟動設定」（不先閃第一步），筆數是 13；回第一步時任務名稱是「情感分類」、字數計數是「4 / 100」，三組選擇、資料集檔案列表與欄位預覽都回填

#### Scenario: 標記說明的內容也還原

- **WHEN** 使用者在「標記說明」的標記員那一組填了「先讀完整句」、上傳 `guide.pdf`、打開強制顯示，按 F5 並確認
- **THEN** 停在「標記說明」，說明、`guide.pdf` 與強制顯示都在；之後建立成功時保存的附件與上傳的相同

#### Scenario: 資料集沒存下時其餘照常還原

- **WHEN** 瀏覽器拒絕保存資料集檔案（儲存空間不足），使用者在「啟動設定」按 F5 並確認
- **THEN** 停在「啟動設定」，筆數與其他已填內容都在；卡片之上顯示「重新整理後需要重新選擇資料集檔案。」，「下一步」不能點；回第一步時檔案列表是空的、上傳區上方同一句，重選資料集後可以往前

#### Scenario: 附件沒存下時其餘照常還原

- **WHEN** 瀏覽器拒絕保存附件，使用者在「標記說明」按 F5 並確認
- **THEN** 停在「標記說明」，說明與強制顯示都在；那一組的清單上方顯示「重新整理後需要重新上傳這一組的附件。」，「建立任務」仍可以點

#### Scenario: 保存讀不回時從空白開始

- **WHEN** 重新整理後保存的內容讀取失敗
- **THEN** 停在空白的第一步，沒有任何訊息

### Requirement: 深色模式、減少動畫與手機寬度

新增任務的五個步驟 SHALL 在深色模式下讓表單、卡片、預覽、提示框、開關與步驟指示器的文字與邊框都看得清楚；系統要求減少動畫時，換步與頁首說明的捲動 MUST NOT 平滑捲動、開關不滑動、過場降到最低；在 390 寬的手機上五個步驟都能完整操作，整頁不需要左右捲動。

來源：規格 03-02 §深色模式與動畫 第 1、2 條、§邊界情況「深色模式下走完五個步驟」「要求減少動畫」、S211、S212、S213；Ready gate 落差 8。

#### Scenario: 深色模式下五步都看得清楚

- **WHEN** 使用者把介面切成深色，走過五個步驟
- **THEN** 每一步的表單、卡片、預覽、提示框、上傳區、附件列與步驟指示器的文字與邊框都符合對比要求；資料隔離與強制顯示的開與關分得出來

#### Scenario: 要求減少動畫時動畫降到最低

- **WHEN** 使用者在系統設定裡要求減少動畫，從「標記設定檔」按「下一步」到「啟動設定」，再在「啟動設定」把筆數改成 0
- **THEN** 頁面直接跳到頂端、沒有平滑捲動；頁首說明出現時沒有平滑捲動；切換資料隔離時開關沒有滑動動畫

#### Scenario: 手機能完整操作

- **WHEN** 使用者在 390 寬的手機上走完五個步驟並建立任務；另一次中途點「取消」返回
- **THEN** 五個步驟的填寫與驗證、設定與預覽、抽樣與資料隔離、上傳或略過附件都做得到，「啟動設定」的錯誤說明與頁首說明都看得到；整頁沒有橫向捲軸

### Requirement: 標記設定檔的設定在換步、切換頁籤與重新整理時保留

「標記設定檔」的設定（含階層標籤樹、項目對名稱與實體來源記錄）與設定內容區的草稿 SHALL 保存在本頁，第一次選進的輸出類型用它的預設設定或帶入的值。點「上一步」回第一步再回來、切到別的頁籤再切回、重新整理還原時，設定與草稿 SHALL 原樣還原；回第一步取消某種輸出類型時只移除那一種的設定，其餘保留。預覽上的試標與無法判定的勾選只是畫面狀態，換步或切回後重新開始，MUST NOT 寫進設定、網址、頁籤層或瀏覽器的儲存。

來源：規格 03-02 §業務流程「設定標記方式」A2 與結果、§設定檔工具 補充條（取消輸出類型只移除那一種）、§什麼時候才能離開標記設定檔 補充條、S169；規格 07-02 §切換頁籤與狀態還原；`AGENTS.md` Hard Rule 6；task-new-basics clarification 決議 10；clarification Q2。

#### Scenario: 回第一步再回來設定還在

- **WHEN** 使用者在「標記設定檔」把 PER 改名成 PERSON、在多維度新增一個維度、在多標籤的樹加一個子節點，並在預覽上試標一段，點「上一步」再點「下一步」
- **THEN** PERSON、新增的維度與子節點都在；預覽上先前的試標已清空

#### Scenario: 取消一種輸出類型只移除那一種

- **WHEN** 使用者在「標記設定檔」改過單一標籤與單維度的設定，回第一步取消單維度、加選自由文字，再進「標記設定檔」
- **THEN** 單一標籤的設定照舊，沒有單維度的面板，自由文字的面板是預設值

#### Scenario: 改第一步的選擇只移除被取消的設定

- **WHEN** 使用者在「標記設定檔」把單一標籤的 positive 改名成「正向」、在多標籤的樹加了子節點 `joy`，回第一步取消多標籤，再進「標記設定檔」查看設定內容
- **THEN** 設定內容的 `outputs` 只有單一標籤那一項，標籤選項仍有「正向」；沒有多標籤那一項，也找不到 `joy`

#### Scenario: 切回頁籤還原標記設定檔的設定

- **WHEN** 使用者在「標記設定檔」改了設定、勾了一個「無法判定」並試標幾段，在設定內容區打了字沒儲存，點側欄「儀表板」，再點回新增任務頁籤
- **THEN** 沒有確認視窗；切回後停在「標記設定檔」，設定都在，設定內容區的草稿與「有未儲存的改動」都在，試標與無法判定的勾選清空，面板的展開狀態依已選的數量重算

#### Scenario: 預覽上的試標不進瀏覽器儲存

- **WHEN** 使用者在「標記設定檔」把標籤改名成「機密標籤」、在自由文字預覽的作答框打「試答」，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「試答」；新增任務頁籤的網址仍是 `/task-management/task-new`

#### Scenario: 確認離開後標記設定檔的設定與預覽資料一起清掉

- **WHEN** 使用者在「標記設定檔」把 PER 改名成 PERSON，點「取消」並在確認視窗選「離開」，再從任務列表點「新增任務」，上傳同一個資料集走到「標記設定檔」
- **THEN** 序列標註的標籤類型回到預設的 PER、ORG、LOC；離開之後、重新上傳之前，本頁保留的內容裡沒有「標記設定檔」的設定、設定內容區的草稿、帶入的結果，也沒有上一個資料集的第一筆預覽

### Requirement: 各步驟的操作列

操作列 SHALL 在左邊有「取消」，右邊有「上一步」（第一步沒有）與「下一步」。「基本資料」的六個條件都成立、而且沒有檔案在讀取時，「下一步」到「欄位分類」；離開「欄位分類」的條件成立時到「標記設定檔」；離開「標記設定檔」的三個條件成立時到「啟動設定」；抽樣筆數檢查通過時到「標記說明」。「標記說明」的「下一步」換成「建立任務」，不帶右箭頭，MUST NOT 因為這一步沒填而不能點。點「上一步」回到前一步時，前面各步的內容 SHALL 原封不動。

來源：規格 03-02 §五個步驟 第 1–4 條與「單行道」、§標記說明 第 8 條、§業務流程「設定標記方式」主流程第 2 步與 A2、「設定啟動條件」A2、「建立任務」A2、S02、S04、S05、S198；task-new-basics clarification 決議 7；clarification Q3；Q38；03-02-S05、S230（#1200）。

#### Scenario: 第一步看不到上一步

- **WHEN** 使用者剛進入第一步，查看操作列
- **THEN** 只有「取消」與「下一步」，沒有「上一步」

#### Scenario: 填完第一步才能進第二步

- **WHEN** 任務名稱、資料集、輸入類型、輸入欄位與輸出類型都已就緒，使用者點「下一步」
- **THEN** 進入「欄位分類」：進度指示共五格，第一格是完成、第二格是目前，焦點在卡片標題「欄位分類」，操作列有「取消」「上一步」與「下一步」

#### Scenario: 第一步之後是欄位分類

- **WHEN** 第一步的條件都已成立，使用者點「下一步」再點「上一步」
- **THEN** 先進入「欄位分類」，步驟指示依序是基本資料、欄位分類、標記設定檔、啟動設定、標記說明；再回到「基本資料」，內容都在

#### Scenario: 回上一步內容還在

- **WHEN** 使用者已填完第一步並進到「欄位分類」，點「上一步」
- **THEN** 回到第一步，任務名稱、資料集檔案列、欄位用途、清單標題、對話串對應與三組選擇都還在

#### Scenario: 不能點的下一步用鍵盤也按不到

- **WHEN** 第一步條件沒有全部成立，使用者用 Tab 移到「下一步」並按 Enter
- **THEN** 停在第一步，什麼都沒有改變

#### Scenario: 標記設定檔過關進啟動設定

- **WHEN** 使用者在「標記設定檔」用預設設定點「下一步」
- **THEN** 進入「啟動設定」：進度指示前三格完成、第四格「啟動設定」是目前，焦點在卡片標題「啟動設定」，操作列有「取消」「上一步」與「下一步」

#### Scenario: 從啟動設定回標記設定檔設定還在

- **WHEN** 使用者在「標記設定檔」把 PER 改名成 PERSON 後進「啟動設定」，再點「上一步」
- **THEN** 回到「標記設定檔」，序列標註的標籤類型第一列是 PERSON

#### Scenario: 啟動設定過關進標記說明

- **WHEN** 使用者在「啟動設定」保留預填的合格筆數，點「下一步」
- **THEN** 進入「標記說明」：進度指示前四格完成、第五格「標記說明」是目前，焦點在卡片標題「標記說明」

#### Scenario: 最後一步的下一步變成建立任務

- **WHEN** 使用者走到「標記說明」，查看操作列
- **THEN** 右側依序是「上一步」與「建立任務」，「建立任務」沒有右箭頭而且可以點；兩組說明都空著時仍可以點

#### Scenario: 從標記說明回啟動設定內容還在

- **WHEN** 使用者在「啟動設定」把筆數改成 13、關掉資料隔離，進「標記說明」填了標記員說明，點「上一步」，再點「下一步」
- **THEN** 回到「啟動設定」時筆數是 13、資料隔離是關；再回到「標記說明」時標記員說明還在

### Requirement: 沒有完整資料集的建立一律拒絕

建立請求 SHALL 一定要有分類、審查與來源檔，三者的檔案個數相同；完全沒帶、只帶一部分或個數不同時 MUST 整次拒絕，不留下任何資料。24 小時內以相同內容重送的，SHALL 先認得出來並回原本的任務。

來源：規格 03-02 §卡控機制「繞過畫面，送出的分類或審查不完整…」、§建立任務 第 1、5 條；api-contract §createTask；system-design T7；03-02-S253。

#### Scenario: 繞過畫面也擋得住

- **WHEN** 平台成員不經畫面直接送出建立：少一欄分類；把輸入欄位標成受保護；完全不帶資料集
- **THEN** 都是 `400 TASK_CREATE_INVALID`，代碼依序是 `unclassified_column`、`role_not_public`、`incomplete_dataset`；沒有建立任務、沒有留下資料，錯誤裡沒有欄位的名稱與值

#### Scenario: 只帶一半

- **WHEN** 分別送出：只有來源檔、只有 `payload.dataset`、一份分類配兩個來源檔、只有證明文件
- **THEN** 前三次回 `400`，`errors` 有 `payload.dataset` 的 `incomplete_dataset`；第四次回 `400`，`code` 是 `incomplete_dataset` 或 `evidence_mismatch`；都沒有建立任務

#### Scenario: 更新前建好的任務重送仍認得

- **WHEN** 更新前以 key `K` 不帶資料集建立任務 `T`，更新後 24 小時內以 `K` 與相同內容重送；另一次用新的 key 送出同樣內容
- **THEN** 前者回 `200` 與 `T`；後者回 `400`，`errors` 有 `incomplete_dataset`

#### Scenario: 更新前就開著的畫面

- **WHEN** 更新前開著、沒有「欄位分類」的畫面按「建立任務」被拒絕，使用者重新整理
- **THEN** 已填的內容都還在，停在「欄位分類」，完成分類後建立成功

## MODIFIED Requirements

### Requirement: 清單標題

資料列來源那一列下方 SHALL 有「標記清單標題欄位（清單標題）」下拉，預設「自動（依資料形狀）」；選項只有自動、目前來源用途是輸入或背景的欄位，以及叫 `id` 而用途不是輸出的欄位，用途是輸出的欄位與受保護的欄位 MUST NOT 出現。表格下方的「標記清單預覽」立刻列出前 3 筆的標題；選了某一欄時超過 40 字截斷加「…」、空的顯示「（空白）」。已選的欄位不再合法時退回自動，並顯示「原本選定的欄位已不可用，清單標題已改回自動。」直到重新選一次或移除所有檔案；`id` 改成「不使用」仍算合法。

來源：規格 03-02 §清單標題 第 1–11 條、§卡控機制「清單標題的選項」「已選的清單標題欄位失效」、§邊界情況「清單標題選了 id」兩列、Q1、Q16、S38–S43；受保護的欄位見 `dataset-classification`（#1200）。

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

### Requirement: 建立前在平台端再檢查一次

新的建立（沒有 24 小時內的重送紀錄）SHALL 在寫入前以與畫面相同的規則再檢查一次第一步的選擇、欄位用途、抽樣筆數、說明與附件；任何一項不通過回 `400 TASK_CREATE_INVALID`，`errors` 每個問題一筆，只帶欄位路徑與規則代碼，MUST NOT 回送來的值或附件檔名。抽樣筆數以平台數出來的總筆數核對，宣告的筆數不檢查也不採用。

來源：規格 03-02 §啟動設定 第 7 條、§標記說明 第 5、6 條、§卡控機制「每回合抽樣筆數是 0、負數，或不小於資料集總筆數」「附件不是 PDF…」、§邊界情況「啟動設定的筆數剛好等於資料集總筆數」；clarification Q1、Q12；api-contract §TaskCreateFields、§附件。

#### Scenario: 平台端擋下不在範圍內的抽樣筆數

- **WHEN** 平台成員帶 100 筆的資料集，分別送出 `samplingValue` 為 `100`、`0`、`-3` 的建立請求
- **THEN** 三次都回 `400 TASK_CREATE_INVALID`，`errors` 恰好一筆 `{"location": "body", "field": "payload.samplingValue", "code": "out_of_range"}`（另有英文 `message`）；`samplingValue: 99` 時回 `201`

#### Scenario: 平台端擋下不合規則的第一步選擇

- **WHEN** 平台成員送出 `categories: ["classification"]`、`outputTypes: ["single_label", "multi_label"]`；另一次 `outputTypes` 有 `free_text` 而 `categories` 沒有「生成」；另一次 `inputType: "item_pair"` 而 `fieldRoles` 只有一個 `input`
- **THEN** 依序回 `400`，代碼分別是 `single_selection_exceeded`、`output_outside_category`、`input_count_mismatch`

#### Scenario: 錯誤不回送來的值

- **WHEN** 平台成員帶合法的資料集，送出以「CANARY-NAME-4417」開頭、共 101 個字的名稱，以及一個名為 `gold-answers-8830.gif` 的標記員附件
- **THEN** 回 `400`，`errors` 依序是 `payload.name` 的 `too_long`、`annotatorAttachments.0` 的 `unsupported_format`；外層 `message` 與每一筆 `errors` 的 `field`、`code`、`message` 都找不到 `CANARY-NAME-4417` 或 `gold-answers-8830`

#### Scenario: 平台端擋下不合規則的附件

- **WHEN** 平台成員分別送出：副檔名 `.gif` 的附件、副檔名 `.pdf` 但內容不是以 `%PDF-` 開頭的附件、0 位元組的 `.md`、20,971,521 位元組的 `.png`、標記員那一組 11 個合格附件、超過 10,000 字的審核說明
- **THEN** 每一次都回 `400 TASK_CREATE_INVALID`，代碼依序是 `unsupported_format`、`unsupported_format`、`unsupported_format`、`too_large`、`too_many_attachments`（`field` 是 `annotatorAttachments`）、`too_long`；每一次都沒有寫入任務或附件

#### Scenario: 接受的附件格式

- **WHEN** 平台成員在兩組附件裡各放一個 `.pdf`、`.PNG`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`，內容都與副檔名相符
- **THEN** 回 `201`

### Requirement: 對話串的子欄位不是第一層欄位

建立時，對話串對應裡只有欄位本身 SHALL 是檔案裡的第一層欄位；文字、發言者、發言編號與回覆對象是它裡面的子欄位，MUST NOT 被當成第一層欄位檢查。四個子欄位 SHALL 至少在一則發言出現過。

來源：規格 03-02 §對話串欄位；api-contract §createTask；system-design §用途、清單標題與對話串對到檔案。

#### Scenario: 對話串任務建立得起來

- **WHEN** 平台成員在新增任務上傳 `turns` 是發言清單的資料集，把 `turns` 設成輸入、保留對話串的提議（文字 `text`、發言者 `speaker`、發言編號 `turn_id`），走完步驟並點「建立任務」
- **THEN** 建立成功並前往任務詳情；存下的對話串對應和畫面上選的相同

#### Scenario: 對話串指到沒有的欄位

- **WHEN** 帶資料集的建立請求，對話串的欄位是檔案裡沒有的 `missing`
- **THEN** 回 `400`，`errors` 恰好一項 `payload.threadFields.column` 的 `not_a_column`，沒有子欄位的錯誤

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

- **WHEN** 以一份把「分類」的試標比例設成 `0.2` 的替身設定建構服務，使用者上傳 100 筆的資料集、只選「分類」，進入「啟動設定」
- **THEN** 建立選項的「分類」`dryRunSampleRatio` 是 `0.2`，「啟動設定」預填的筆數是 20

### Requirement: 標記設定檔的下一步由三個條件決定

「標記設定檔」的「下一步」SHALL 只在三個條件都成立時可以點：所有已選輸出類型的設定都通過檢查（含帶入的資料錯誤）、設定內容沒有格式或結構的錯誤、設定內容區沒有未儲存的改動；帶入讀取中也不能點。條件沒過時「下一步」MUST NOT 可以點，滑鼠與鍵盤都按不到，原因即時顯示在設定面板最下方；平台 MUST NOT 自動儲存或丟掉設定內容區的改動。關係識別的語意類型標籤是空的不擋。

來源：規格 03-02 §什麼時候才能離開標記設定檔 第 1–3 條與補充條、§卡控機制 標記設定檔「必填」「設定內容有錯」「未儲存」「語意類型標籤是空的」各列、S76、S77、S101；#760 clarification Q1；clarification Q1、Q25。

#### Scenario: 必填設定沒過時不能前進

- **WHEN** 使用者選了單一標籤，把一列標籤名稱清空，查看「下一步」
- **THEN** 「下一步」不能點；用 Tab 移到它按 Enter 也停在「標記設定檔」，設定不變

#### Scenario: 有未儲存改動時擋下前進

- **WHEN** 所有已選輸出類型的設定都通過檢查，使用者在設定內容區改了內容但沒按「儲存」，試著點「下一步」
- **THEN** 「下一步」不能點，設定面板最下方提示「請先儲存 Code 內容」；設定內容區的改動仍在，沒有被自動儲存，面板上的設定也沒有被覆寫

#### Scenario: 設定內容有錯時擋下前進

- **WHEN** 使用者在設定內容區打了無法解析的內容並按「儲存」
- **THEN** 「下一步」不能點；把內容改正並儲存成功後「下一步」可以點

#### Scenario: 用預設值就能前進

- **WHEN** 使用者選了關係識別（語意類型標籤是空的）與單一標籤，沒有輸出欄位，第一次進入「標記設定檔」
- **THEN** 「下一步」可以點，沒有任何訊息

### Requirement: 建立請求的形狀

建立請求 SHALL 是 `multipart/form-data`：恰好一段 `payload`（五個步驟結果的 JSON，只認契約宣告的欄位）、可重複的 `annotatorAttachments` 與 `reviewerAttachments`，選填、各至多 10 段的 `datasetFiles` 與 `reviewEvidence`，加上必填的 UUID 標頭 `Idempotency-Key`。形狀不對回 `422 VALIDATION_FAILED` 並逐欄列出；整個請求超過總量上限回 `413 TASK_CREATE_REQUEST_TOO_LARGE`。兩者都 MUST NOT 寫入任何東西。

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

### Requirement: 建立前再驗一次整份設定

建立請求帶的「標記設定檔」整份設定 SHALL 以「標記設定檔」那一套整份設定檢查（標籤樹、無法判定、項目對名稱、實體來源記錄）再驗一次；每一個問題在 `400 TASK_CREATE_INVALID` 的 `errors` 裡一筆，路徑以 `payload.config` 開頭、接著整份設定裡的位置，代碼沿用那一套檢查的代碼。同一份設定在畫面上與平台端 SHALL 得到同一份問題清單。

來源：規格 03-02 §什麼時候才能離開標記設定檔 補充條「送出前所有輸出類型的設定再驗一次」；#761 移交；api-contract §TaskCreateFields `config`；task-label-config「整份設定的檢查」。

#### Scenario: 建立前再驗一次整份設定

- **WHEN** 平台成員選了多標籤，送出的 `config` 裡多標籤的標籤樹有一個帶顏色的分支節點，位置是 `outputs[0].config.label_options[0]`
- **THEN** 回 `400 TASK_CREATE_INVALID`，`errors` 有一筆 `field` 為 `payload.config.outputs.0.config.label_options.0.color`、`code` 為 `branch_color`；沒有建立任務

#### Scenario: 實體來源記錄與選擇不一致時建立被擋下

- **WHEN** 平台成員只選了關係識別，送出的 `config` 裡關係識別那一項帶著 `"source_output": "entity_recognition"`
- **THEN** 回 `400`，`errors` 有一筆 `field` 為 `payload.config.outputs.0.config.source_output`、`code` 為 `source_mismatch`

#### Scenario: 設定與第一步的選擇不符時建立被擋下

- **WHEN** 平台成員的 `outputTypes` 是 `["single_label"]`，`config.outputs` 卻是 `multi_label` 那一項
- **THEN** 回 `400`，`errors` 有 `payload.config` 底下的 `selection_mismatch`

### Requirement: 抽樣筆數依大分類預填

第一次進入「啟動設定」時，每回合抽樣筆數 SHALL 預填「資料集實際總筆數 × 已選大分類中最高的試標比例」四捨五入的值，比例取自建立選項。之後回第一步改了資料集或大分類：使用者沒手改過就依新的值重算；手改過就保留他的值。

來源：規格 03-02 §啟動設定 第 4–6 條、§邊界情況「選了多個大分類」「資料集剛好 2 筆」、S176、S177；Ready gate 落差 1、2；clarification Q10。

#### Scenario: 抽樣筆數自動預填

- **WHEN** 使用者在第一步上傳 100 筆的資料集、只選「分類」的單一標籤，進入「啟動設定」
- **THEN** 「每回合抽樣筆數」已預填 12

#### Scenario: 多個大分類取最高比例

- **WHEN** 使用者上傳 100 筆的資料集，選了「分類」的單一標籤與「生成」的自由文字，進入「啟動設定」
- **THEN** 預填的筆數是 18，不是 12

#### Scenario: 資料集剛好 2 筆時預填 0 並擋下

- **WHEN** 使用者上傳剛好 2 筆的資料集、選「分類」，進入「啟動設定」
- **THEN** 欄位是 0，欄位下方顯示「每回合抽樣筆數至少要 1 筆。」、「下一步」不能點；改成 1 後「下一步」可以點

#### Scenario: 沒手改過時依新的資料重算

- **WHEN** 使用者以 100 筆、選「分類」進到「啟動設定」（預填 12），沒改筆數就回第一步改成 200 筆的資料集並加選「生成」，再進「啟動設定」
- **THEN** 筆數是 36

#### Scenario: 手改過的筆數不被覆蓋

- **WHEN** 使用者在「啟動設定」把筆數改成 30，回第一步把資料集換成 20 筆的資料集，再進「啟動設定」
- **THEN** 筆數仍是 30；欄位下方顯示「每回合抽樣筆數要小於資料集總筆數 20 筆，請改成 19 筆以下。」，「下一步」不能點

### Requirement: 抽樣筆數沒過時下一步不能點

每回合抽樣筆數空白、不是整數、小於 1，或不小於資料集總筆數時，「啟動設定」的「下一步」MUST NOT 可以點，滑鼠與鍵盤都按不到；原因 SHALL 跟著輸入即時顯示在欄位下方與頁首各一次（頁首只列第一個），欄位標示為無效。筆數合格時兩處的說明都消失。

來源：規格 03-02 §啟動設定 第 7、9 條、§卡控機制「每回合抽樣筆數是 0、負數，或不小於資料集總筆數」、§邊界情況「啟動設定的筆數剛好等於資料集總筆數」、S178、S185；clarification Q3、Q7。

#### Scenario: 抽樣筆數為零時擋下

- **WHEN** 使用者在「啟動設定」把「每回合抽樣筆數」改成 0，查看「啟動設定」
- **THEN** 「下一步」不能點；欄位下方與頁首各顯示一次「每回合抽樣筆數至少要 1 筆。」，欄位標示為無效；改成負數 `-2` 時是同一句

#### Scenario: 抽樣筆數不小於總筆數時擋下

- **WHEN** 資料集有 100 筆，使用者在「啟動設定」把筆數填 100，查看「啟動設定」
- **THEN** 「下一步」不能點；欄位下方與頁首顯示「每回合抽樣筆數要小於資料集總筆數 100 筆，請改成 99 筆以下。」；改成 10 後兩處的說明都消失、「下一步」可以點

#### Scenario: 筆數空白或不是整數時擋下

- **WHEN** 使用者把筆數清空；另一次填 `2.5`
- **THEN** 兩次「下一步」都不能點，欄位下方與頁首顯示「請輸入每回合抽樣筆數（整數）。」；欄位照使用者打的內容顯示，沒有被改成 0 或上一個值

#### Scenario: 不能點的下一步用鍵盤也按不到

- **WHEN** 筆數是 0，使用者用 Tab 移到「下一步」並按 Enter
- **THEN** 停在「啟動設定」，什麼都沒有改變

### Requirement: 資料隔離開關

「啟動設定」的「資料隔離」開關 SHALL 第一次進入時是開，說明寫「預設啟用，避免試標與正式標記資料混用」（英文 `On by default so dry-run and official-run data don't get mixed.`）；關掉時 MUST NOT 跳確認，建立時照開關的值保存。

來源：規格 03-02 §啟動設定 第 8 條、§資料欄位「資料隔離」、S187；Ready gate 落差 9；clarification Q7、Q9。

#### Scenario: 資料隔離預設開啟

- **WHEN** 使用者第一次進入「啟動設定」，查看「資料隔離」
- **THEN** 開關是開的，說明寫「預設啟用，避免試標與正式標記資料混用」

#### Scenario: 關掉資料隔離不跳確認

- **WHEN** 使用者在「啟動設定」點「資料隔離」開關
- **THEN** 開關變成關，沒有任何確認視窗；回「標記設定檔」再回來仍是關

#### Scenario: 英文介面的資料隔離說明

- **WHEN** 介面是英文，使用者進入「啟動設定」
- **THEN** 開關的標題是 `Data isolation`，說明是 `On by default so dry-run and official-run data don't get mixed.`

### Requirement: 說明字數上限

兩組說明欄位 SHALL 各自以建立選項的字數上限（以字元計）為界；超過時欄位 MUST NOT 截斷使用者的內容，欄位下方與頁首即時顯示「說明最多 {上限} 字，目前 {字數} 字，請刪減後再建立任務。」，欄位標示為無效，「建立任務」不能點，改回上限內後恢復。

來源：規格 03-02 §標記說明 第 2 條；clarification Q12；ui-design §標記說明「說明字數」、M4、C2。

#### Scenario: 說明超過上限時擋下建立

- **WHEN** 使用者在「審核說明內容」貼上 10,001 個字
- **THEN** 欄位保留 10,001 個字；欄位下方與頁首顯示「說明最多 10000 字，目前 10001 字，請刪減後再建立任務。」，「建立任務」不能點；刪掉 1 個字後說明消失、「建立任務」可以點

### Requirement: 送出中不能重複送出

按「建立任務」時，畫面 SHALL 先用「標記設定檔」那一套整份設定檢查再驗一次，沒過就不送出；過了才送出，送出中「建立任務」換成「建立中…」並 MUST NOT 再觸發送出，「上一步」「取消」與「標記說明」的欄位鎖住，結果回來才解開。送出中切到別的頁籤再切回，仍是送出中。

來源：規格 03-02 §建立任務 第 4 條、§卡控機制「建立送出中又點建立任務」、S205；#761 移交；clarification Q14（U2、U3）；ui-design §建立任務。

#### Scenario: 建立中不能重複點

- **WHEN** 使用者點了「建立任務」、請求還沒有回應，再點一次，接著用 Tab 移到它按 Enter
- **THEN** 按鈕文字是「建立中…」、處於等待狀態；只送出了一個建立請求；「上一步」「取消」按不下去，兩組說明欄位不能編輯

#### Scenario: 送出中切走再切回仍在等待

- **WHEN** 使用者點了「建立任務」後立刻點側欄「儀表板」，在請求回應之前切回新增任務頁籤
- **THEN** 「建立任務」仍是「建立中…」、按不下去；只送出了一個建立請求

#### Scenario: 設定沒過時不送出

- **WHEN** 「標記設定檔」的設定在第一次通過後，因回第一步改了資料集而不再通過整份設定檢查，使用者在「標記說明」點「建立任務」
- **THEN** 沒有送出建立請求；操作列上方顯示「第三步的設定沒有通過檢查：{面板序號}. {輸出類型名稱}：{原因}。請按「上一步」回去修正。」，「建立任務」可以再點

### Requirement: 建立成功後前往任務詳情並清掉暫存

建立成功（`201` 或 `200`）時畫面 SHALL 顯示成功通知「任務建立成功，正在前往任務詳情…」，清掉新增任務保留的內容（含重新整理用的保存），移除新增任務頁籤，以加入瀏覽紀錄的方式前往該任務的任務詳情網址，任務列表的讀取失效重抓。成功之後 MUST NOT 再以瀏覽器提示攔下離開。

來源：規格 03-02 §建立任務 第 2 條、§離開這一頁與重新整理 第 6 條、S203、S210、§已確認決議 Q31（建立成功後按瀏覽器上一頁照規格 07-02 的工作頁籤規則，不另設例外）；clarification Q5、Q14（U3、U9）。

#### Scenario: 建立成功後前往任務詳情

- **WHEN** 使用者完成五個步驟並建立成功，回應的 `taskId` 是 `T`（本單驗導覽那一半；任務詳情頁籤與畫面移交 #763）
- **THEN** 出現成功通知「任務建立成功，正在前往任務詳情…」；瀏覽器以加入一筆瀏覽紀錄的方式前往 `/task-management/task-detail?task_id=T`；工作頁籤列上沒有新增任務頁籤

#### Scenario: 建立成功後暫存清掉

- **WHEN** 使用者建立成功之後再點「新增任務」
- **THEN** 停在空白的第一步，沒有任務名稱、檔案列或任何「啟動設定」與「標記說明」的值；這個瀏覽器分頁裡找不到上一次的保存

#### Scenario: 送出中切走時成功之後回來才前往

- **WHEN** 使用者點了「建立任務」後切到儀表板，建立在他切回之前成功
- **THEN** 成功通知在結果回來時就出現，他仍停在儀表板；切回新增任務頁籤時才前往那個任務的任務詳情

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

- **WHEN** 使用者按「建立任務」得到 `500`，按 F5 並確認，還原到「標記說明」後再按「建立任務」
- **THEN** 這個請求的 `Idempotency-Key` 與 F5 之前那一個相同

### Requirement: 按 F5 或關閉瀏覽器分頁時由瀏覽器先問

內容和空白的第一步不一樣、而且還沒建立成功時，頁面 SHALL 在使用者按 F5 或關閉瀏覽器分頁時交給瀏覽器原生提示先問一次，文字由瀏覽器決定；內容沒改過或已建立成功時 MUST NOT 攔下。「啟動設定」與預填值或預設開關不同、「標記說明」有任何文字、附件或開關打開，都算改過。

來源：規格 03-02 §離開這一頁與重新整理 第 1、4 條、§邊界情況「填了一半按 F5」；#759 clarification Q13；clarification Q4。

#### Scenario: 改過東西時按 F5 由瀏覽器先問

- **WHEN** 使用者在「啟動設定」把筆數從預填的 12 改成 13，按 F5
- **THEN** 出現瀏覽器自己的離開提示，不是本頁的「離開此頁面？」；選留下時頁面不變

#### Scenario: 沒改過時按 F5 不問

- **WHEN** 使用者剛進入新增任務、什麼都沒填，按 F5
- **THEN** 沒有任何提示，頁面直接重新載入

#### Scenario: 關閉瀏覽器分頁時由瀏覽器先問

- **WHEN** 使用者在「標記說明」填了說明，關閉這個瀏覽器分頁
- **THEN** 出現瀏覽器自己的離開提示

### Requirement: 新增任務的內容只存在這個瀏覽器分頁並在離開時清掉

本頁保留的內容（含資料集檔案、帶入的彙總、設定內容區的草稿、「啟動設定」與「標記說明」與附件）MUST NOT 寫進網址或頁籤層，只為重新整理還原而保存在這個瀏覽器分頁、只給這次登入讀；另開的瀏覽器分頁與另一次登入 MUST NOT 讀到。確認離開、新增任務頁籤被關掉（含沒改過直接關、全部關閉、失權畫面上關閉）、建立成功與登入狀態結束時，系統 SHALL 清掉保留的內容與保存並停止讀取中的檔案與帶入；之後再開新增任務一律從空白的第一步開始。

同一個瀏覽器改用別的帳號登入時，這個瀏覽器分頁一發現就 SHALL 清掉保留的內容與保存，停在空白的第一步，重新整理也 MUST NOT 還原；還沒送出的內容被清掉時通知一次「已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。」（英文 `Another account is now signed in. Unsent content from the previous account was cleared.`），什麼都沒填過或內容已經送出時 MUST NOT 通知。換了帳號之後才按「建立任務」時 MUST NOT 送出建立請求；平台回 `403 TASK_CREATE_ACCOUNT_MISMATCH` 時重新讀取登入狀態，同樣照這一段。同一個帳號重新登入而這個分頁沒有出現過登入頁時，內容 SHALL 照舊留著。

來源：規格 03-02 §離開這一頁與重新整理 第 2、4–6、9、10 條、Q55、S279；design D17、§卡控機制「從別的地方進入這一頁」、§從資料集帶入預設值 警示框、Q17、S69；規格 07-02 §切換頁籤與狀態還原 第 6 條、Q17；task-new-basics clarification 決議 10；`AGENTS.md` Hard Rule 6；clarification Q2。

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

- **WHEN** 平台成員 A 在新增任務填到「標記說明」，另一個分頁改以 B 登入，A 原本的分頁按 F5 並確認；另一次 A 什麼都沒填
- **THEN** 原本的分頁以 B 的身分顯示空白的第一步，沒有還原 A 的內容；填過的那一次通知一次「已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。」，什麼都沒填的那一次沒有通知

#### Scenario: 換了帳號之後才按建立任務

- **WHEN** A 填到「標記說明」，任務名稱是「機密任務」並上傳了檔案，另一個分頁改以可以建立任務的 B 登入，A 原本的分頁按「建立任務」
- **THEN** 沒有送出建立請求；停在空白的第一步，通知一次，頁籤列只有「新增任務」，這個瀏覽器裡找不到「機密任務」與檔案的內容
- **AND** B 沒有建立任務的權限時，被帶回任務列表並顯示「無權限建立任務」，同一則通知一次

#### Scenario: 送出之後才換了帳號

- **WHEN** A 已按「建立任務」、請求已送出，平台回應前另一個分頁改以 B 登入，平台之後回建立成功或失敗
- **THEN** 兩種都不顯示成功或失敗、沒有打開任務詳情；停在空白的第一步，沒有通知

#### Scenario: 同一個帳號重新登入時內容還在

- **WHEN** A 填到「標記設定檔」並上傳了檔案，登入狀態失效後在另一個分頁以 A 重新登入，原本的分頁點「上一步」
- **THEN** 回到「欄位分類」，已填的內容與檔案都在，沒有通知

### Requirement: 新增任務不收目標門檻

新增任務的五個步驟 MUST NOT 顯示一致性指標、預設門檻或目標門檻，建立請求也 MUST NOT 接受目標門檻。剛建立的任務 SHALL 沒有任何目標門檻，每個輸出類型的生效門檻就是登錄的預設門檻。

來源：規格 03-02 §資料欄位（沒有這一欄）；規格 03-03 §資料欄位「目標一致性門檻」、§抽樣設定 第 10 條。

#### Scenario: 剛建立的任務沒有目標門檻

- **WHEN** 平台成員建立一個有實體辨識的任務，接著讀取任務設定
- **THEN** 實體辨識的 `targetThreshold` 是 `null`、`effectiveThreshold` 是 `0.8`

#### Scenario: 建立請求帶目標門檻被拒

- **WHEN** 建立請求多帶一個 `agreementThresholds` 欄位
- **THEN** 回 `422`，沒有建立任務

### Requirement: 檔案列的移除鈕滑過變紅

第一步資料集檔案與「標記說明」附件的移除鈕，滑鼠移上去時 SHALL 變紅；任務詳情標記說明的附件移除鈕 SHALL 相同。「預覽資料集」不是移除，滑過 MUST 維持原本的顏色，靜態字色與旁邊的移除鈕相同。按鈕的大小、可存取名稱、停用的條件與按下的結果不變。

來源：issue #1177 與維護者 2026-12-22 的裁定（#1164 第 5 題）；原型 `.upload-file-remove`、`.guideline-item-remove`、`.upload-file-preview-btn`；ADR-005 D3、D4；frontend-agent-rules F5、F6；規格 03-02、03-03 沒有這些樣式的條文。

#### Scenario: 資料集檔案列的兩顆按鈕

- **WHEN** 上傳一個讀得到的資料集檔案，讀取「預覽資料集」與移除鈕的計算樣式，再把滑鼠依序移上去
- **THEN** 靜態時兩者都是透明底、字色 `--color-ink-muted`
- **AND** 滑鼠移上去時移除鈕的字色是 `--color-error`、底色 `--color-error-bg`；「預覽資料集」的字色是 `--color-primary-strong`、底色 `--color-primary-soft-bg`

#### Scenario: 附件的移除鈕

- **WHEN** 分別在新增任務「標記說明」與任務詳情標記說明的編輯畫面加一個附件，把滑鼠移到移除鈕上
- **THEN** 兩頁的字色都是 `--color-error`、底色都是 `--color-error-bg`；移開後回到透明底、字色 `--color-ink-muted`
- **AND** 視窗寬度為 390px 時移除鈕仍在該列最右邊、完整可見

## REMOVED Requirements

### Requirement: 建立選項的內容、語言與標頭

**Reason**: 行為沒有變；情境的名稱帶著舊的步驟號碼，要換名稱只能重立一條。

**Migration**: 改看「建立選項的內容、語言與回應標頭」。

### Requirement: 第一步不送出資料集且建立選項碰不到答案

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「按建立任務之前不送出資料集且建立選項碰不到答案」。

### Requirement: 進入新增任務時先確認權限再顯示精靈

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「進入新增任務時先確認權限再顯示五個步驟」。

### Requirement: 取消與關閉頁籤共用離開確認

**Reason**: 行為沒有變；情境的名稱帶著舊的步驟號碼，要換名稱只能重立一條。

**Migration**: 改看「取消與關閉頁籤用同一個離開確認」。

### Requirement: 建立時一次完成四件事並建出草稿

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「建立時一次完成五件事並建出草稿」。

### Requirement: 建立的請求與回應碰不到答案

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「答案在建立時只進不出」。

### Requirement: 第三步的提示與抽樣筆數欄位

**Reason**: 行為沒有變；情境的名稱帶著舊的步驟號碼，要換名稱只能重立一條。

**Migration**: 改看「啟動設定的提示與抽樣筆數欄位」。

### Requirement: 第四步的兩組說明與附件

**Reason**: 行為沒有變；情境的名稱帶著舊的步驟號碼，要換名稱只能重立一條。

**Migration**: 改看「標記說明的兩組說明與附件」。

### Requirement: 建立沒有成功時留在第四步

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「建立沒有成功時留在標記說明」。

### Requirement: 重新整理後還原到原本那一步

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「重新整理後還原原本那一步與全部內容」。

### Requirement: 深色模式、減少動畫與手機

**Reason**: 行為沒有變；情境的名稱帶著舊的步驟號碼，要換名稱只能重立一條。

**Migration**: 改看「深色模式、減少動畫與手機寬度」。

### Requirement: 第二步的設定在換步、切換頁籤與重新整理時保留

**Reason**: 行為沒有變；情境的名稱帶著舊的步驟號碼，要換名稱只能重立一條。

**Migration**: 改看「標記設定檔的設定在換步、切換頁籤與重新整理時保留」。

### Requirement: 四個步驟的操作列

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「各步驟的操作列」。

### Requirement: 只帶一半的資料集不當成舊表單

**Reason**: 行為改變，情境的名稱也跟著改。

**Migration**: 改看「沒有完整資料集的建立一律拒絕」。
