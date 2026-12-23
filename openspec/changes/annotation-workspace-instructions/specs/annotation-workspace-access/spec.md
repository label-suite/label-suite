# Spec Delta

## MODIFIED Requirements

### Requirement: 外框只有列出的欄位

`getAnnotationWorkspace` SHALL 恰好只有下列 Scenario 列出的欄位，筆數只算自己受派、沒有被排除的作業。帶來的那一筆不是自己的時，直接給自己的第一筆，MUST NOT 有換過了的旗標或原因。

來源：規格 04-02 §這一頁讀得到什麼、不得改什麼、§左欄 第 3、4 條、§網址一直指向目前這一筆 第 8 條、§右欄 第 8、11、12 條、Q56、Q57、Q59；`api-contract.md` §getAnnotationWorkspace。

#### Scenario: 外框拿得到的

- **WHEN** 標記員讀試標第 2 回合，自己有 10 筆、送出 4 筆；整個回合 30 筆、資料集 200 筆
- **THEN** 恰好有 `taskName`、`outputTypes`（每項恰為 `key`、`name`、`group`）、`itemCount` 10、`submittedCount` 4、`guidelineText`、`currentItem`（恰為 `datasetItemId`、`position`）、`guidelineId`、`guidelineFiles`（每項恰為 `index`、`fileName`、`mediaType`）、`guidelineConfirmationRequired`

#### Scenario: 外框裡完全沒有的

- **WHEN** 承上，審核員那一組的說明、別的指引版本、標記員那一組檔案的大小、上傳時間與存放的位置、別人的確認、抽樣設定、一致性門檻、設定檔檔名、設定裡沒登錄的鍵、別人的姓名與進度都帶記號
- **THEN** 回應、標頭與紀錄檔都找不到記號，沒有 30 與 200，也沒有「另有一組說明」「有新版」的欄位

#### Scenario: 帶來的那一筆不能用

- **WHEN** 帶來的那一筆分別是不存在、別人的、上一個回合的、格式不對，另一次沒有帶
- **THEN** 五次都是 `200` 而且相同：`currentItem` 是自己的第一筆、`position` 1

#### Scenario: 一筆都沒有

- **WHEN** 標記員沒有分到任何一筆；另兩次任務退回草稿、正式標記還沒開始
- **THEN** 三次都是 `itemCount` 0、`submittedCount` 0、`guidelineText` 空字串、`currentItem` `null`、`guidelineId` `null`、`guidelineFiles` 空的、`guidelineConfirmationRequired` `false`
