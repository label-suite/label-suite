# Spec Delta

<!-- 「題目只有輸入與背景參考」以 #1317 的 delta 為底，另外兩條以主規格為底。#1317 歸檔後從主規格重新複製。 -->

## MODIFIED Requirements

### Requirement: 題目只有輸入與背景參考

`getAnnotationWorkspaceItem` SHALL 恰好有 `datasetItemId`、`fields`、`prefills` 與 `answer`；`fields` 是設定裡用途為輸入或背景參考的欄位，每項恰好有 `name`、`role`、`format`、`text`、`turns`；`format` 是 `text`、`json`、`turns` 或 `raw_turns`，背景參考只有前兩種。`turns` 只在 `format` 是 `turns` 時有值，其他是 `null`。同一次執行的每一筆 MUST 是同樣的幾項、同樣的順序；設定記有欄位的宣告順序時依它排。`text` 是全文，不截斷。`prefills` 的內容見 `annotation-prefill`；`answer` 恰好有 `revision`、`status`、`savedAt`、`outputs`、`changeableAfterSubmission`，見 `annotation-submission`；沒有拿來預填的輸出欄位 MUST NOT 讀取。

來源：規格 04-02 §題目怎麼呈現 第 9、10 條、§對話串資料的整合預覽 第 18、22 條、Q30、Q62、Q64；規格 05-03 §誰讀得到什麼 第 5 條；`api-contract.md` §getAnnotationWorkspaceItem。

#### Scenario: 題目拿得到的

- **WHEN** 設定有輸入 `review`、背景參考 `restaurant`、輸出 `label`（有一筆沒有值）與沒有用途的 `source`，標記員讀自己的一筆
- **THEN** `fields` 恰有 `review`（`input`、`text`）與 `restaurant`（`evidence`、`json`）兩項，各有全文，`turns` 都是 `null`；`prefills` 是空陣列；`answer` 恰有五個欄位，`status` 是 `pending`、`savedAt` 與 `outputs` 是 `null`、`revision` 有值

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

### Requirement: 對話串只顯示設定指到的子欄位

設定了對話串的欄位 SHALL 只給設定指到的子欄位，而且值是文字、數字或布林。清單裡至少有一則有文字（只有空白也算）時 SHALL 每個元素一則，沒有文字的也在；清單不空而一則文字都沒有時 SHALL 給空的 `turns`，和沒有值分得開。每則恰好有 `text`、`speaker`、`number`、`replyTo`：沒有文字是空字串，沒有發言者是 `null`，`number` 一定有，`replyTo` 只在回覆另一則時有值。子欄位的值是物件或清單、那一則不是物件，都和沒有值相同，MUST NOT 分辨。整欄是文字、數字或布林時照它的字串值顯示；是物件、空清單或沒有值時是空字串。左欄的摘要、則數與人數不變：清單裡沒有任何物件時和沒有值相同。都不因作用角色而不同。

來源：規格 04-02 §對話串資料的整合預覽 第 2、5、9、10、22 條、Q64、Q104、Q110；規格 04-01 §文本摘要怎麼來 第 27 條；`api-contract.md` §getAnnotationWorkspaceItem。

#### Scenario: 對話串只顯示指到的子欄位

- **WHEN** 設定指到文字、發言者與編號，沒有設定回覆對象，某一筆的三則依序是三個都有值（文字、文字、數字）、發言者的值是物件、不是物件的一個字串；另三筆的整欄分別是一個物件、巢狀的清單、只有字串的清單；當作沒有值的內容都帶記號
- **THEN** 第一筆是 `turns`，有三則：第一則的值都在，第二則的 `speaker` 是 `null`，第三則的 `text` 是空字串、`speaker` 是 `null`、`number` 是 `"3"`；三則的 `replyTo` 都是 `null`
- **AND** 另三筆的 `text` 都是空字串：物件的那一筆是 `text`、`turns` 是 `null`；兩種清單的 `format` 是 `turns`，`turns` 是空的清單
- **AND** 每一個回應與紀錄檔都找不到記號；另三筆的左欄和那一欄真的沒有值時相同

#### Scenario: 對話串的欄位整欄就是文字

- **WHEN** 設定了對話串的欄位，三筆的整欄分別是「想改訂位時間」、`1.10`、`true`
- **THEN** 題目的 `text` 與左欄的 `summary` 都是「想改訂位時間」、`1.10`、`true`，`format` 是 `text`，`turnCount` 與 `speakerCount` 是 `null`

### Requirement: 很大的內容仍然全文讀得到

一則一則給的對話串以外，不是文字的內容 SHALL 是 JSON 文字，平常縮排兩格；一筆所有這種欄位的縮排文字合計超過 2,097,152 位元組時，每一個都改成不縮排，內容仍是全文，MUST NOT 有換過格式的標示。讀取 MUST NOT 因為巢狀的層數失敗。

來源：規格 04-02 §題目怎麼呈現 第 9 條、Q30；`system-design.md` §值怎麼變成文字。

#### Scenario: 很大的內容不縮排但完整

- **WHEN** 一筆有兩個不是文字的欄位，縮排文字的合計分別是 2,097,152 與 2,097,153 位元組；後者另外對調兩個欄位的順序再讀一次
- **THEN** 前者兩欄都縮排；後者兩次的兩欄都不縮排，解析回來和原本的內容相同；回應沒有哪一種格式的標示

#### Scenario: 層數很多的內容讀得到

- **WHEN** 匯入一筆 1 MB、100 層的內容（匯入允許的上限），標記員讀它；產生文字的函式另外直接收到 5,000 與 9,000 層的內容
- **THEN** 三次都得到不縮排的全文，沒有失敗；讀取的回應不超過 5 MiB

#### Scenario: 兩萬則的對話串全部給

- **WHEN** 一筆 1 MiB、20,000 則，標記員讀它
- **THEN** 20,000 則都在、順序相同，回應不超過 5 MiB，沒有分頁或還有更多的標示
