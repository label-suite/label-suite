# Spec Delta

## MODIFIED Requirements

### Requirement: 外框只有列出的欄位

`getAnnotationWorkspace` SHALL 恰好只有下列 Scenario 列出的欄位，筆數只算自己受派、沒有被排除的作業。帶來的那一筆不是自己的時，直接給自己的第一筆，MUST NOT 有換過了的旗標或原因。`cycleNo` 與 `roundNo` SHALL 是這個回應讀的那一次執行的，和它在同一句讀出來；同一個任務的同一個階段裡，兩個數字合起來 MUST 只指一次執行。正式標記的 `roundNo` 是 `null`，沒有執行時兩個都是 `null`。

來源：規格 04-02 §這一頁讀得到什麼、不得改什麼、§左欄 第 3、4 條、§網址一直指向目前這一筆 第 8 條、§右欄 第 8、11、12 條、Q56、Q57、Q59；`api-contract.md` §getAnnotationWorkspace（#778、#1279 與本 change）。

#### Scenario: 外框拿得到的

- **WHEN** 標記員讀試標第 2 回合，自己有 10 筆、送出 4 筆；整個回合 30 筆、資料集 200 筆
- **THEN** 恰好有 `taskName`、`outputTypes`（每項恰為 `key`、`name`、`group`、`preview`、`showsPreviewTitle`、`rendersInput`、`rendersEvidence`、`entitySource`、`allowsBypass`、`fields`、`settings`、`answerRules`）、`itemNames`、`itemCount` 10、`submittedCount` 4、`guidelineText`、`currentItem`（恰為 `datasetItemId`、`position`）、`guidelineId`、`guidelineFiles`（每項恰為 `index`、`fileName`、`mediaType`）、`guidelineConfirmationRequired`、`cycleNo` 1、`roundNo` 2

#### Scenario: 外框裡完全沒有的

- **WHEN** 承上，審核員那一組的說明、別的指引版本、標記員那一組檔案的大小、上傳時間與存放的位置、別人的確認、抽樣設定、一致性門檻、設定檔檔名、設定裡沒登錄、不收與已淘汰的鍵、實體來源的紀錄、宣告的預填欄位、欄位的用途與大分類、別人的姓名與進度都帶記號
- **THEN** 回應、標頭與紀錄檔都找不到記號，沒有 30 與 200，也沒有「另有一組說明」「有新版」的欄位

#### Scenario: 帶來的那一筆不能用

- **WHEN** 帶來的那一筆分別是不存在、別人的、上一個回合的、格式不對，另一次沒有帶
- **THEN** 五次都是 `200` 而且相同：`currentItem` 是自己的第一筆、`position` 1

#### Scenario: 一筆都沒有

- **WHEN** 標記員沒有分到任何一筆；另兩次任務退回草稿、正式標記還沒開始
- **THEN** 第一次的 `cycleNo` 與 `roundNo` 是那個回合的，後兩次是 `null`；三次都是 `itemCount` 0、`submittedCount` 0、`guidelineText` 空字串、`currentItem` `null`、`guidelineId` `null`、`guidelineFiles` 空的、`guidelineConfirmationRequired` `false`

#### Scenario: 每一種輸出類型只給登錄的設定

- **WHEN** 凍結的順序是單選、單一維度；單選的設定另有沒登錄的鍵；另一次任務有序列標註，舊的設定把允許無法判定關掉
- **THEN** `outputTypes` 照這個順序；`settings` 的鍵都在 `fields` 裡；`itemNames` 是空陣列，配對任務時是兩個名稱、空的照給空字串；序列標註的 `allowsBypass` 是 `true`

#### Scenario: 設定不完整時的外框

- **WHEN** 兩種輸出類型裡有一種缺少必要的設定
- **THEN** 回應是 `200`、`outputTypes` 是空陣列，其他欄位照常，沒有缺什麼的說明；題目照給，`prefills` 是空陣列

#### Scenario: 瀏覽器用登錄的欄位判斷作答

- **WHEN** 輸出類型清單多一種虛構的輸出類型，它有兩個標籤欄位、兩個數字欄位與兩個開關，登錄的都不是第一個
- **THEN** 外框的 `answerRules` 恰有 `maxPaths`、`positionsRequired`、`overlapSetting`、`labelSetting`、`lengthSetting`、`selectionSetting`，值就是平台檢查作答時用的那幾個欄位；瀏覽器與平台對同一份案例得到相同的結果

### Requirement: 題目只有輸入與背景參考

`getAnnotationWorkspaceItem` SHALL 恰好有 `datasetItemId`、`fields`、`prefills`、`answer`、`cycleNo` 與 `roundNo`；`fields` 是設定裡用途為輸入或背景參考的欄位，每項恰好有 `name`、`role`、`format`、`text`、`turns`；`format` 是 `text`、`json`、`turns` 或 `raw_turns`，背景參考只有前兩種。`turns` 只在 `format` 是 `turns` 時有值，其他是 `null`。同一次執行的每一筆 MUST 是同樣的幾項、同樣的順序；設定記有欄位的宣告順序時依它排。`text` 是全文，不截斷。`prefills` 的內容見 `annotation-prefill`；`answer` 恰好有 `revision`、`status`、`savedAt`、`outputs`、`changeableAfterSubmission`、`lock`，見 `annotation-submission`；`cycleNo` 與 `roundNo` 和外框的定義相同，`cycleNo` 一定有值；沒有拿來預填的輸出欄位 MUST NOT 讀取。

來源：規格 04-02 §題目怎麼呈現 第 9、10 條、§對話串資料的整合預覽 第 18、22 條、Q30、Q62、Q64；規格 05-03 §誰讀得到什麼 第 5 條；`api-contract.md` §getAnnotationWorkspaceItem。

#### Scenario: 題目拿得到的

- **WHEN** 設定有輸入 `review`、背景參考 `restaurant`、輸出 `label`（有一筆沒有值）與沒有用途的 `source`，標記員讀自己的一筆
- **THEN** `fields` 恰有 `review`（`input`、`text`）與 `restaurant`（`evidence`、`json`）兩項，各有全文，`turns` 都是 `null`；`prefills` 是空陣列；`answer` 恰有六個欄位，`status` 是 `pending`、`savedAt`、`outputs` 與 `lock` 是 `null`、`revision` 有值

#### Scenario: 題目裡完全沒有的

- **WHEN** 承上，`label`、`source`、受保護的欄位與對話串裡設定沒有指到的子欄位，名稱與值都帶記號
- **THEN** 回應、標頭與紀錄檔都找不到記號，送往資料庫的參數沒有 `label`、`source` 與受保護欄位的名稱，也沒有「還有別的欄位」的標示
- **AND** `label` 每一筆都有值而拿來預填時，只有 `prefills` 有它的內容，仍沒有它的名稱

#### Scenario: 沒有值的欄位

- **WHEN** 三筆的 `restaurant` 分別是沒有這個鍵、`null`、空字串
- **THEN** 三筆的 `fields` 都是兩項、順序相同，`restaurant` 都是 `text` 空字串，看不出是哪一種

#### Scenario: 文字與數字照檔案的寫法

- **WHEN** 值分別是 `1.10`、`1e400`、5,000 位的整數、巢狀裡的 `4.10`、含換行的文字、單獨的代理字元
- **THEN** 數字和檔案的寫法一字不差；文字與換行原樣；代理字元換成 `U+FFFD`，讀取沒有失敗；兩種資料庫相同

#### Scenario: 欄位的順序

- **WHEN** 設定記的順序是 `"2"`、`"1"`、`review_text`、`ref`；另一份舊設定沒有記順序
- **THEN** 前者兩種資料庫都依記下的順序；後者每一筆的順序也都相同，讀取沒有失敗

#### Scenario: 說得出是哪一個回合

- **WHEN** 標記員依序在試標第 1 回合、退回草稿再發布後的第 1 回合、同一輪的第 2 回合、正式標記，與正式標記開始後再看試標時，各讀一次外框與同一筆題目
- **THEN** 外框與題目每一次都相同，依序是 1／1、2／1、2／2、2／`null`、2／2（`cycleNo`／`roundNo`）；和找到那一次執行是同一句讀出來的，查詢的句數不變
