<!--
這個 capability 由 #1200 新增，要等它封存才在主規格裡。本檔只有 ADDED，不改它的任何 Requirement。
-->

## ADDED Requirements

### Requirement: 每一欄另外說出空清單的筆數

讀取任務已匯入的資料集時，每一欄 SHALL 另帶 `emptyListCount`：全部紀錄裡，值恰好是空清單 `[]` 的筆數。這幾筆 SHALL 仍算在 `missingCount` 裡，`presentCount`、`missingCount`、`types` 與 `missingRecords` 列出哪幾筆都不變，因為平台不知道使用者會把用途改成什麼。`missingRecords` 的每一筆 SHALL 另帶 `isEmptyList`，說出那一筆是不是空清單：移除其中一個檔案後，留下的檔案才算得出正確的筆數。平台與瀏覽器對同一份檔案 SHALL 算出相同的筆數。它們只是筆數與是非，MUST NOT 帶出任何值，不可公開的欄位 MUST NOT 出現。

來源：規格 03-02 §欄位預覽與欄位的用途 第 9、16 條、Q54；規格 03-03 §基本資料 第 4 條；本單 clarification Q11、Q13；api-contract §getTaskDataset。

#### Scenario: 空清單另外算一次

- **WHEN** 任務的資料集有 100 筆，`spans` 有 3 筆是 `[]`、1 筆是 `null`、1 筆沒有這個欄位，其他是有內容的清單；專案負責人在草稿呼叫 `GET /api/v1/tasks/{taskId}/task-dataset`
- **THEN** `spans` 的 `presentCount` 是 95、`missingCount` 是 5、`emptyListCount` 是 3；`missingRecords` 的 3 筆各自的 `isEmptyList` 和那一筆的值相符

#### Scenario: 移除一個檔案後重新算

- **WHEN** 資料集有兩個檔案，`spans` 在第一個檔案有 1 筆 `[]`，在第二個檔案有 1 筆 `null`，用途是輸出；專案負責人在編輯基本資料移除第二個檔案，另一次移除第一個檔案
- **THEN** 移除第二個檔案後覆蓋率是全部、沒有那一句說明；移除第一個檔案後說明寫 1 筆沒有值

#### Scenario: 只有空清單才算

- **WHEN** 某一欄各筆的值依序是 `[]`、`[ ]`（中間有空白）、`[[]]`、`{}`、空字串、`0` 與 `[null]`
- **THEN** 那一欄的 `emptyListCount` 是 2，`missingCount` 是 4

#### Scenario: 平台與瀏覽器算的相同

- **WHEN** 兩邊共用的案例檔，每一個檔案各由平台與瀏覽器算一次空清單的筆數
- **THEN** 每一個案例的結果都相同

#### Scenario: 任務詳情與新增任務顯示同樣的覆蓋率

- **WHEN** 同一份 100 筆的檔案，某一欄有 3 筆是空清單，其他有內容，用途是輸出；一次在新增任務的第一步看，一次建立任務後由專案負責人編輯基本資料時看；接著在任務詳情把它改成背景
- **THEN** 兩頁都顯示「100/100 筆有預標記」，沒有那一句說明；改成背景後顯示「3/100 筆缺值」
