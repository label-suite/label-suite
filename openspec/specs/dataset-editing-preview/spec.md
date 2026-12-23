# dataset-editing-preview Specification

## Purpose

編輯草稿任務時，已經匯入的資料讀得到什麼、讀不到什麼。只給專案負責人設定任務要用的可公開部分，不是重看原始檔的管道。

## Requirements

### Requirement: 只有專案負責人在草稿讀得到已匯入的內容

`getTaskDataset` 與 `getTaskLabelPreview` SHALL 只給「編輯任務設定」與「看資料匯入與版本」兩格都開著的專案負責人，而且任務是草稿；依這個順序判定。有其他任務角色的人 SHALL 得到 `403`；沒有生效角色、任務不存在或已封存 SHALL 得到同樣的 `404`；不是草稿 SHALL 是 `409`。回應 SHALL 帶 `Cache-Control: private, no-store`。

來源：規格 05-03 §誰讀得到什麼、§匯入前的預覽只屬於匯入前、Q26；PRD §權限矩陣「05 資料匯入與版本」；api-contract §誰、在什麼狀態、得到什麼；05-03-S68。

#### Scenario: 每一種角色讀已匯入的內容

- **WHEN** 草稿任務有帶記號的資料集；專案負責人、審核員、標記員、同時是審核員與標記員的人、沒有任務角色的系統管理員、邀請中的成員與未登入的人，各呼叫兩個端點一次
- **THEN** 依序是 `200`、`403`、`403`、`403`、`404`、`404`、`401`；只有第一個的回應有資料，其他的本文與標頭都沒有檔名、欄位名稱或記號

#### Scenario: 離開草稿後讀不到

- **WHEN** 任務分別在試標中、等待 IAA 確認、正式標記中與已完成，專案負責人呼叫兩個端點
- **THEN** 都是 `409 TASK_NOT_DRAFT`，沒有資料；審核員呼叫仍是 `403`

#### Scenario: 只關掉編輯任務設定那一格

- **WHEN** 系統管理員只關掉專案負責人的「編輯任務設定」，草稿任務的檔名與內容帶記號，他直接呼叫兩個端點；另一次任務已離開草稿
- **THEN** 都是 `403 PERMISSION_DENIED`，不是 `200` 或 `409`；本文與標頭沒有檔名、檔案大小、任何一筆紀錄或欄位名稱

#### Scenario: 檢視資料集的那一格被關掉

- **WHEN** 系統管理員關掉專案負責人的「看資料匯入與版本」，他呼叫兩個端點並讀取任務設定
- **THEN** 兩個端點都是 `403`；任務設定是 `200`，仍有 `totalItemCount`

### Requirement: 檔名與大小只在編輯基本資料時給

來源檔的檔名與大小 SHALL 只出現在 `getTaskDataset` 的回應；其他任何端點 MUST NOT 回它們。畫面 SHALL 只在專案負責人按下「基本資料」的「編輯」時讀取。

來源：規格 05-03 §誰讀得到什麼 第二張表、Q26；規格 03-03 §基本資料 第 2、7 條；clarification P1、P2；05-03-S68。

#### Scenario: 檔名與大小只有負責人編輯時讀得到

- **WHEN** 草稿任務有一個檔名含 `CANARY-FILE` 的檔案；(1) 專案負責人進入基本資料的編輯；(2) 他停在檢視狀態，再進入標記設定的編輯；(3) 審核員查看設定分頁；(4) 標記員與沒有任務角色的人使用看得到的頁面
- **THEN** (1) 看得到檔名與大小；(2) 到 (4) 的畫面與瀏覽器收到的所有回應都找不到 `CANARY-FILE` 與檔案大小

#### Scenario: 沒有其他端點回檔名

- **WHEN** 專案負責人對契約裡 `getTaskDataset` 以外的每一個操作各呼叫一次，含來源與版本資訊
- **THEN** 回應都找不到 `CANARY-FILE`，也沒有來源檔的大小

### Requirement: 只列每個檔案都可公開的欄位

`getTaskDataset` 的 `columns` SHALL 恰是每一個有紀錄的檔案都可公開的欄位，依第一個有紀錄的檔案的順序。其他欄位的名稱、欄數與值 MUST NOT 出現，回應與畫面也 MUST NOT 說有沒有少列。分類、審查、證明文件、切分與缺答案的筆數 MUST NOT 出現。

來源：規格 05-03 §公開的部分只放允許清單裡的欄位、§誰讀得到什麼；#1200 決定第 1、2 題；api-contract §getTaskDataset 欄位遮蔽；05-03-S68。

#### Scenario: 受保護的欄位不在回應裡

- **WHEN** 兩個檔案都有 `id`、`text`、`label`、`split`、`member`；`label`、`split`、`member` 分別是三種受保護，名稱與值都帶記號
- **THEN** `columns` 恰有 `id` 與 `text`；`records` 的內容只有這兩個鍵；整個回應找不到三個名稱與任何記號，也沒有欄數或「還有幾欄」

#### Scenario: 一個檔案公開而另一個受保護

- **WHEN** `note` 在第一個檔案可公開、在第二個檔案受保護
- **THEN** `columns`、`records` 與 `threadShapes` 都沒有 `note`，第一個檔案的值也沒有

#### Scenario: 受保護的 id 不當缺值的指路

- **WHEN** `channel` 在第 42 筆缺值，`id` 分別是可公開、受保護
- **THEN** `missingRecords` 的 `recordId` 前者是那一筆的 `id`，後者是 `null`；兩次都有 `sourceOrdinal` 與 `rowNo` 42

#### Scenario: 沒有任何欄位可公開

- **WHEN** 已匯入的檔案每一欄都受保護
- **THEN** 回 `200`，`columns` 與 `records` 的內容是空的，沒有說明原因

### Requirement: 只給前三筆而且不能翻頁

`records` SHALL 至多是整個資料集最前面的 3 筆，內容是保留原本寫法的 JSON 文字。端點 MUST NOT 有任何讀到第 4 筆的方法，MUST NOT 提供原始檔或舊版本。

來源：#1200 決定第 1 題；規格 05-03 §匯入前的預覽只屬於匯入前 第 3 條；規格 03-03 §基本資料 第 4、13 條。

#### Scenario: 帶參數也只有前三筆

- **WHEN** 資料集有 5 筆，第 4 筆含 `CANARY-ROW4`；專案負責人分別不帶參數、帶 `?page=2`、`?limit=100` 與 `Range` 標頭呼叫
- **THEN** 四次的 `data` 完全相同，恰有 3 筆，找不到 `CANARY-ROW4`

#### Scenario: 數字保留原本的寫法

- **WHEN** 第一筆的 `price` 是 `1.10`、`serial` 是 `12345678901234567890`
- **THEN** `content` 裡是 `1.10` 與 `12345678901234567890`

#### Scenario: 看不到舊版本

- **WHEN** 任務已由第 1 版換到第 2 版，第 1 版的檔名與內容都帶記號
- **THEN** 回應的 `versionNo` 是 2，找不到第 1 版的記號

### Requirement: 型別與缺值看全部紀錄

每一欄的型別、有值與缺值的筆數 SHALL 由平台看全部紀錄算出，規則和瀏覽器讀檔時相同；缺值的紀錄至多列前 3 筆。

來源：規格 03-02 §欄位預覽與欄位的用途 第 3、7–9 條；規格 03-03 §基本資料 第 4 條；api-contract §getTaskDataset。

#### Scenario: 和瀏覽器算的相同

- **WHEN** 兩邊共用的案例檔，每一個檔案各由平台與瀏覽器算一次型別、缺值與對話串形狀
- **THEN** 每一個案例的結果都相同，含名稱叫 `constructor` 的欄位與子欄位

#### Scenario: 缺值不在前三筆也算得到

- **WHEN** 1,198 筆裡只有第 900 筆的 `channel` 是空字串
- **THEN** `channel` 的 `presentCount` 是 1,197、`missingCount` 是 1，`missingRecords` 是第 900 筆

### Requirement: 對話串的形狀沒有值

`threadShapes` SHALL 至多涵蓋最前面 20 筆，只有可公開欄位的名稱、子欄位的名稱與四個是非值；MUST NOT 有任何發言的內容。

來源：規格 03-02 §對話串欄位 第 1–8 條；規格 03-03 §基本資料 第 10、11 條；#1200 決定第 1 題。

#### Scenario: 偵測得到但讀不到內容

- **WHEN** 第 5 筆的 `turns` 第一則文字是 `CANARY-TURN`，專案負責人讀取
- **THEN** 第 5 筆的形狀有 `turns` 的子欄位 `text`、`speaker` 與是非值；回應找不到 `CANARY-TURN`

### Requirement: 標記預覽只拿到第一筆的輸入與背景

`getTaskLabelPreview` SHALL 只回整個資料集的第 1 筆，而且只有存著的用途是輸入或背景的欄位；用途是輸出、沒有用途與受保護的欄位，名稱與值都 MUST NOT 在回應裡。MUST NOT 有檔名、大小、筆數或版本號。沒有資料集時 `record` SHALL 是 `null`。

來源：規格 03-03 §標記設定 第 15–17 條、§卡控機制；`AGENTS.md` Hard Rule 6；api-contract §getTaskLabelPreview；03-03-S115。

#### Scenario: 預覽不取 Output 欄位

- **WHEN** `text` 是輸入、`channel` 是背景、`draft` 是輸出、`note` 沒有用途、`label` 受保護，五欄的名稱與值各帶記號
- **THEN** `inputColumns` 是 `text`、`evidenceColumns` 是 `channel`，`content` 只有這兩欄；整個回應找不到 `draft`、`note`、`label` 的名稱與記號

#### Scenario: 項目對的順序照來源檔

- **WHEN** 項目對任務的輸入是 `premise` 與 `hypothesis`，來源檔裡 `hypothesis` 在前
- **THEN** `inputColumns` 是 `["hypothesis", "premise"]`

#### Scenario: 沒有資料集的草稿

- **WHEN** 專案負責人對沒有資料集的草稿呼叫兩個端點
- **THEN** 都是 `200`，`dataset` 與 `record` 分別是 `null`

### Requirement: 兼任標記員的負責人拿到的內容相同

同時是專案負責人與標記員的人，從兩個端點拿到的內容 SHALL 和只是專案負責人時完全相同；MUST NOT 因為兼任而多出或少掉欄位。

來源：規格 05-03 §標記員碰不到答案；clarification Q1；api-contract §誰、在什麼狀態、得到什麼。

#### Scenario: 兼任前後相同

- **WHEN** 同一位專案負責人讀取兩個端點，加上標記員身分後再讀一次
- **THEN** 兩次的 `data` 完全相同，都沒有答案、切分、受保護欄位的名稱、測試集或缺答案的筆數

### Requirement: 已匯入的內容不留在瀏覽器

離開編輯後，瀏覽器 MUST NOT 保留這兩個回應；它們與檔名 MUST NOT 寫進瀏覽器的任何儲存空間、網址、瀏覽器標題或主控台。

來源：規格 05-03 §標記員碰不到答案 第 3、4 條、§匯入前的預覽只屬於匯入前 第 2 條；api-contract §getTaskDataset「給畫面的規則」。

#### Scenario: 離開編輯就丟掉

- **WHEN** 專案負責人進入編輯、看到已匯入的內容後按「取消」；另一次儲存成功；另一次切到別的分頁並放棄變更
- **THEN** 三次之後，查詢的暫存、瀏覽器的儲存空間與網址都找不到檔名與紀錄的值；再按「編輯」會重新讀取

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
