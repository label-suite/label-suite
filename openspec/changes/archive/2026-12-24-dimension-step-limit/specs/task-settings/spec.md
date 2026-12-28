<!--
本檔只有 ADDED，不改 #1200 改過的任何 Requirement。
-->

## ADDED Requirements

### Requirement: 設定分頁的無法判定固定開啟

任務詳情設定分頁的標記設定，序列標註、實體辨識與關係識別的「允許無法判定 (Bypass)」SHALL 與新增任務相同：編輯狀態看得到開關、是開啟的、不能操作，下方有同一句說明。「套用」的內容把它關掉時 SHALL 照樣套用其他設定、維持開啟、把文字區的內容改寫成開啟，並顯示同一句提示；之後「儲存」MUST NOT 因此被擋。

來源：規格 03-03 §標記設定 第 31 條、§卡控機制、S391、S392、Q101；規格 03-02 §無法判定（Bypass） 第 10、11 條。

#### Scenario: 03-03-S391 設定分頁的無法判定不能關

- **WHEN** 任務是草稿，輸出類型是實體辨識，專案負責人在「標記設定」的編輯狀態操作實體辨識的「允許無法判定 (Bypass)」開關；介面語言分中文與英文
- **THEN** 開關看得到、是開啟的、關不掉；下方那一句中文是 `這種輸出類型一律允許無法判定：文字裡可能沒有東西可標，標記員要有辦法送出。`，英文是 `Always allowed for this output type: a text may have nothing to mark, and annotators still need a way to submit.`

#### Scenario: 03-03-S392 套用的設定檔關掉也維持開啟

- **WHEN** 同上，設定檔文字區的內容把實體辨識的「允許無法判定」關掉，按「套用」；介面語言分中文與英文
- **THEN** 套用成功，實體辨識維持開啟，文字區的內容也變成開啟；提示中文是 `「實體辨識」的「允許無法判定 (Bypass)」固定開啟，設定內容裡的關閉沒有套用。`，英文是 `"Unable to determine (Bypass)" is always allowed for Entity Recognition, so the setting that turns it off was not applied.`；「儲存」可以按

#### Scenario: 設定分頁的其他類型照樣可以關掉

- **WHEN** 草稿任務的輸出類型是單一標籤，專案負責人在編輯狀態關掉「允許無法判定 (Bypass)」並按「儲存」
- **THEN** 儲存成功，重新讀取時單一標籤仍是關閉；沒有那一句說明或提示

### Requirement: 存著的關閉讀成開啟且儲存時存成開啟

以前存下來的設定把固定開啟的輸出類型關掉時，讀取任務設定與每一個儲存端點的回應 SHALL 都是開啟，草稿與已離開草稿的任務相同；讀取 MUST NOT 改動資料庫裡的內容。儲存標記設定時送來 `false` SHALL 存成 `true`、不報錯。只差在這一個值時 MUST NOT 算成設定有改變，也 MUST NOT 多一個設定版本。其他輸出類型的關閉 SHALL 照原樣讀寫。

來源：規格 03-03 §標記設定 第 31 條、S393、Q101；規格 03-02 §無法判定（Bypass） 第 12 條、§邊界情況；本單 clarification Q10；api-contract §寫入與讀取的值。

#### Scenario: 03-03-S393 舊草稿存著的關閉當成開啟

- **WHEN** 草稿任務的輸出類型是序列標註，以前存下來的設定是不允許無法判定，專案負責人進入「標記設定」的編輯狀態；介面語言分中文與英文
- **THEN** 開關是開啟的；標記預覽有勾選項，中文是 `無法判定 (Bypass)`，英文是 `Unable to determine (Bypass)`；沒有錯誤訊息

#### Scenario: 已發布的任務也讀成開啟

- **WHEN** 已發布的任務以前存著序列標註的 `allow_bypass` 是 `false`、單一標籤的也是 `false`，專案負責人與審核員各讀一次任務設定
- **THEN** 兩次的 `data.config` 裡序列標註都是 `true`、單一標籤都是 `false`；資料庫裡存著的內容沒有改變

#### Scenario: 儲存時送關閉也存成開啟

- **WHEN** 專案負責人儲存草稿任務的標記設定，實體辨識的 `allow_bypass` 送 `false`，並改了一個標籤名稱
- **THEN** 回 `200`，回應與存下來的設定都是新的標籤名稱、`allow_bypass` 是 `true`

#### Scenario: 儲存時型別不對照樣拒絕

- **WHEN** 專案負責人儲存草稿任務的標記設定，實體辨識的 `allow_bypass` 送 `null`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一筆 `code` 是 `wrong_type`，已存的設定不變

#### Scenario: 只差在這個值時不多設定版本

- **WHEN** 草稿任務以前存著序列標註的 `allow_bypass` 是 `false`，專案負責人先只改任務名稱並儲存基本資料，再不改任何內容、照讀到的設定儲存標記設定
- **THEN** 兩次都回 `200`，任務名稱是新的，設定版本仍是原本那一個

#### Scenario: 已離開草稿的任務不能藉儲存改動

- **WHEN** 專案負責人對已發布的任務儲存標記設定，序列標註的 `allow_bypass` 送 `false`
- **THEN** 回 `409 TASK_NOT_DRAFT`，存著的內容不變

#### Scenario: 沒有權限的人讀不到也存不了

- **WHEN** 未登入的人、只有標記員身分的人與看不到這個任務的人，各讀一次任務設定、各儲存一次標記設定
- **THEN** 兩種請求都分別回 `401`、`403`、`404`；回應沒有任何設定內容，存著的設定不變
