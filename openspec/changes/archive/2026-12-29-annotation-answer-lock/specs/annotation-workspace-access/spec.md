# Spec Delta

## MODIFIED Requirements

### Requirement: 題目只有輸入與背景參考

`getAnnotationWorkspaceItem` SHALL 恰好有 `datasetItemId`、`fields`、`prefills` 與 `answer`；`fields` 是設定裡用途為輸入或背景參考的欄位，每項恰好有 `name`、`role`、`format`、`text`、`turns`；`format` 是 `text`、`json`、`turns` 或 `raw_turns`，背景參考只有前兩種。`turns` 只在 `format` 是 `turns` 時有值，其他是 `null`。同一次執行的每一筆 MUST 是同樣的幾項、同樣的順序；設定記有欄位的宣告順序時依它排。`text` 是全文，不截斷。`prefills` 的內容見 `annotation-prefill`；`answer` 恰好有 `revision`、`status`、`savedAt`、`outputs`、`changeableAfterSubmission`、`lock`，見 `annotation-submission`；沒有拿來預填的輸出欄位 MUST NOT 讀取。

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
