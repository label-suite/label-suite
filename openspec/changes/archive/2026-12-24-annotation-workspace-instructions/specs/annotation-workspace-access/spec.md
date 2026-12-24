# Spec Delta

<!-- 以主規格為底，#1279、#778 與 #1317 都已歸檔：#1317 多了 `answerRules` 與最後一個 Scenario，2026-12-24 照抄進來。 -->

## MODIFIED Requirements

### Requirement: 外框只有列出的欄位

`getAnnotationWorkspace` SHALL 恰好只有下列 Scenario 列出的欄位，筆數只算自己受派、沒有被排除的作業。帶來的那一筆不是自己的時，直接給自己的第一筆，MUST NOT 有換過了的旗標或原因。

來源：規格 04-02 §這一頁讀得到什麼、不得改什麼、§左欄 第 3、4 條、§網址一直指向目前這一筆 第 8 條、§右欄 第 8、11、12 條、Q56、Q57、Q59；`api-contract.md` §getAnnotationWorkspace（本 change、#778 與 #1279）。

#### Scenario: 外框拿得到的

- **WHEN** 標記員讀試標第 2 回合，自己有 10 筆、送出 4 筆；整個回合 30 筆、資料集 200 筆
- **THEN** 恰好有 `taskName`、`outputTypes`（每項恰為 `key`、`name`、`group`、`preview`、`showsPreviewTitle`、`rendersInput`、`rendersEvidence`、`entitySource`、`allowsBypass`、`fields`、`settings`、`answerRules`）、`itemNames`、`itemCount` 10、`submittedCount` 4、`guidelineText`、`currentItem`（恰為 `datasetItemId`、`position`）、`guidelineId`、`guidelineFiles`（每項恰為 `index`、`fileName`、`mediaType`）、`guidelineConfirmationRequired`

#### Scenario: 外框裡完全沒有的

- **WHEN** 承上，審核員那一組的說明、別的指引版本、標記員那一組檔案的大小、上傳時間與存放的位置、別人的確認、抽樣設定、一致性門檻、設定檔檔名、設定裡沒登錄、不收與已淘汰的鍵、實體來源的紀錄、宣告的預填欄位、欄位的用途與大分類、別人的姓名與進度都帶記號
- **THEN** 回應、標頭與紀錄檔都找不到記號，沒有 30 與 200，也沒有「另有一組說明」「有新版」的欄位

#### Scenario: 帶來的那一筆不能用

- **WHEN** 帶來的那一筆分別是不存在、別人的、上一個回合的、格式不對，另一次沒有帶
- **THEN** 五次都是 `200` 而且相同：`currentItem` 是自己的第一筆、`position` 1

#### Scenario: 一筆都沒有

- **WHEN** 標記員沒有分到任何一筆；另兩次任務退回草稿、正式標記還沒開始
- **THEN** 三次都是 `itemCount` 0、`submittedCount` 0、`guidelineText` 空字串、`currentItem` `null`、`guidelineId` `null`、`guidelineFiles` 空的、`guidelineConfirmationRequired` `false`

#### Scenario: 每一種輸出類型只給登錄的設定

- **WHEN** 凍結的順序是單選、單一維度；單選的設定另有沒登錄的鍵；另一次任務有序列標註，舊的設定把允許無法判定關掉
- **THEN** `outputTypes` 照這個順序；`settings` 的鍵都在 `fields` 裡；`itemNames` 是空陣列，配對任務時是兩個名稱、空的照給空字串；序列標註的 `allowsBypass` 是 `true`

#### Scenario: 設定不完整時的外框

- **WHEN** 兩種輸出類型裡有一種缺少必要的設定
- **THEN** 回應是 `200`、`outputTypes` 是空陣列，其他欄位照常，沒有缺什麼的說明；題目照給，`prefills` 是空陣列

#### Scenario: 瀏覽器用登錄的欄位判斷作答

- **WHEN** 輸出類型清單多一種虛構的輸出類型，它有兩個標籤欄位、兩個數字欄位與兩個開關，登錄的都不是第一個
- **THEN** 外框的 `answerRules` 恰有 `maxPaths`、`positionsRequired`、`overlapSetting`、`labelSetting`、`lengthSetting`、`selectionSetting`，值就是平台檢查作答時用的那幾個欄位；瀏覽器與平台對同一份案例得到相同的結果
