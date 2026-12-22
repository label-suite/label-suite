# dataset-lineage Specification

## Purpose

專案負責人從哪裡知道任務現在用的是哪一個資料集版本、它由哪幾個來源檔組成，以及這份資訊不說什麼。本期沒有畫面使用它。

## Requirements

### Requirement: 只有專案負責人讀得到來源與版本

`GET /api/v1/tasks/{taskId}/task-dataset-lineage` SHALL 只給「看資料匯入與版本」那一格開著的專案負責人，任何任務狀態都可以讀。有其他任務角色的人 SHALL 得到 `403`；沒有生效角色、任務不存在或已封存 SHALL 得到同樣的 `404`；未登入 `401`。

來源：規格 05-03 §誰讀得到什麼、§使用角色、Q14；PRD §權限矩陣「05 資料匯入與版本」；api-contract §getTaskDatasetLineage；05-03-S58。

#### Scenario: 來源資訊只有專案負責人讀得到

- **WHEN** 專案負責人、審核員、標記員、沒有任務角色的系統管理員各讀一次；另以有授權的背景計分工作與匯入程序讀取受限來源參照
- **THEN** 四個人依序是 `200`、`403`、`403`、`404`；只有專案負責人的回應有來源摘要碼、紀錄路徑與前處理版本
- **AND** 受限來源參照只有後兩者讀得到，專案負責人的回應裡沒有這個欄位；四個人的回應都沒有來源名稱與檔案大小

#### Scenario: 那一格被關掉

- **WHEN** 系統管理員關掉專案負責人的「看資料匯入與版本」，專案負責人讀取；同一個人再建立一個帶資料集的新任務
- **THEN** 讀取是 `403 PERMISSION_DENIED`；建立不受影響

#### Scenario: 未登入或找不到任務

- **WHEN** 未登入的人讀取；專案負責人分別以不存在的識別碼、不是 UUID 的字串與已封存任務的識別碼讀取
- **THEN** 前者是 `401 AUTH_REQUIRED`；後三者都是 `404 NOT_FOUND`，內容相同

### Requirement: 回應只有版本與來源的識別資訊

成功的回應 SHALL 帶 `Cache-Control: private, no-store`，`data` 恰有 `version`。`version` 恰有 `datasetId`、`versionId`、`versionNo`、`parentVersionNo`、`state`、`digest`、`createdAt`、`sealedAt`、`itemCount`、`sources`；`sources` 依來源順序，每項恰有 `ordinal`、`digest`、`recordPath`、`preprocessingVersion`、`itemCount`。兩種 `digest` 只認得這一個版本，MUST NOT 能用來判斷兩個任務的內容是否相同。來源檔的檔名與大小只有專案負責人在編輯草稿任務的基本資料時讀得到（05-03-S68，由 #1200 提供），本端點與本單的其他回應 MUST NOT 帶它們，對專案負責人也一樣。

來源：規格 05-03 §資料欄位、§誰讀得到什麼；api-contract §getTaskDatasetLineage。

#### Scenario: 帶兩個來源檔的任務

- **WHEN** 任務綁定第 1 版，第一個來源檔 98 筆、第二個零筆，專案負責人讀取
- **THEN** `version` 的 `versionNo` 是 1、`parentVersionNo` 是 `null`、`state` 是 `sealed`、`itemCount` 是 98；`sources` 有兩項，`ordinal` 是 1 與 2，`itemCount` 是 98 與 0；兩種 `digest` 都是 64 個十六進位字元
- **AND** 任何一層都沒有檔名、檔案大小、分類、受保護欄位的名稱或欄數、審查、證明文件、測試集或缺答案的筆數、建立者

#### Scenario: 沒有資料集的任務

- **WHEN** 專案負責人讀取由舊表單建立的任務
- **THEN** 回 `200`，`data` 是 `{"version": null}`

#### Scenario: 相同檔案的兩個任務

- **WHEN** 同一位專案負責人以相同的檔案建立兩個任務，各讀取兩次
- **THEN** 同一個任務兩次的 `digest` 相同，兩個任務之間都不同

#### Scenario: 檔名對專案負責人也不說

- **WHEN** 來源檔的檔名含一個記號，專案負責人建立任務（成功一次、被拒絕一次），再讀來源與版本資訊、任務詳情、概覽、任務設定，並發布一次
- **THEN** 每一個回應的內文與標頭都找不到這個記號，也沒有檔案的大小

### Requirement: 只回現在綁定的版本

回應 SHALL 只有任務現在綁定的那一個版本；舊版本的來源與摘要 MUST NOT 從任何端點讀到，只以 `parentVersionNo` 說出上一版的號碼。

來源：規格 05-03 §版本是完整快照，父版本只記錄版本來源；#1199 決定第 13 題。

#### Scenario: 換過版本之後看不到舊版本

- **WHEN** 任務由第 1 版改綁第 2 版，第 1 版的來源名稱含 `CANARY-OLD`，專案負責人讀取
- **THEN** `versionNo` 是 2、`parentVersionNo` 是 1，回應找不到 `CANARY-OLD` 與第 1 版的摘要
