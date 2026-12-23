# Spec Delta

<!-- 「題目只有……」以 #778 的版本為底，「只差受保護內容……」以 #1279 的為底。 -->

## MODIFIED Requirements

### Requirement: 題目只有輸入與背景參考

`getAnnotationWorkspaceItem` SHALL 恰好有 `datasetItemId`、`fields`、`prefills` 與 `answer`；`fields` 是設定裡用途為輸入或背景參考的欄位，每項恰好有 `name`、`role`、`format`、`text`。同一次執行的每一筆 MUST 是同樣的幾項、同樣的順序；設定記有欄位的宣告順序時依它排。`text` 是全文，不截斷。`prefills` 的內容見 `annotation-prefill`；`answer` 恰好有 `revision`、`status`、`savedAt`、`outputs`、`changeableAfterSubmission`，見 `annotation-submission`；沒有拿來預填的輸出欄位 MUST NOT 讀取。

來源：規格 04-02 §題目怎麼呈現 第 9、10 條、§對話串資料的整合預覽 第 18、22 條、Q30、Q62、Q64；規格 05-03 §誰讀得到什麼 第 5 條；`api-contract.md` §getAnnotationWorkspaceItem。

#### Scenario: 題目拿得到的

- **WHEN** 設定有輸入 `review`、背景參考 `restaurant`、輸出 `label`（有一筆沒有值）與沒有用途的 `source`，標記員讀自己的一筆
- **THEN** `fields` 恰有 `review`（`input`、`text`）與 `restaurant`（`evidence`、`json`）兩項，各有全文；`prefills` 是空陣列；`answer` 恰有五個欄位，`status` 是 `pending`、`savedAt` 與 `outputs` 是 `null`、`revision` 有值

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

### Requirement: 只差受保護內容的樣本回應相同

標準答案、資料切分、是不是測試集題目、受保護欄位的名稱與值對任何角色都 MUST NOT 提供，也 MUST NOT 影響三個回應的內容、形狀、順序、筆數、標頭與錯誤，也 MUST NOT 以空值或記號說它存在。作答內容只有題目的 `answer` 可以有，而且只有他自己寫的那一份；別人的作答與工作、整個階段的筆數、審核與仲裁的狀態、歷程與耗時 MUST NOT 出現。

來源：`AGENTS.md` Hard Rule 6；#1317 clarification P5；規格 04-02 §這一頁讀得到什麼 第 5、7、8 條、Q66；規格 05-03 §標記員碰不到答案；04-02-S313、05-03-S22。

#### Scenario: 哪一個角色都看不出測試集

- **GIVEN** 任務的資料裡有一筆測試集題目；使用者分四種：(1) 標記員；(2) 審核員；(3) 處置例外的專案負責人；(4) 同時是專案負責人與標記員
- **WHEN** 開啟那一筆
- **THEN** 四種都一樣：他在工作區取得的所有內容（畫面、網址、訊息，以及沒有顯示出來的部分）都看不出它是測試集題目，也沒有遮蔽的記號
- **AND** 這三個端點對 (2)、(3) 是同一個 `404`；他們自己的畫面由 #1228、#1350 驗，本次驗 (1) 與 (4)

#### Scenario: 有沒有測試集的兩個任務讀起來逐字相同

- **WHEN** 甲同時是專案負責人與標記員，分到的資料有測試集題目；另有一個公開內容相同、沒有測試集的任務，兩邊在發布前固定同一顆種子，對應的樣本用同一組識別碼；以標記員讀三個端點的每一筆、每一頁、兩種語言，加 `404` 與 `422`
- **THEN** 兩邊的本文與標頭逐字相同，只先把任務代碼、`answer.revision`、時間與追蹤編號換成固定值；比對前 MUST NOT 排序
- **AND** 甲只剩標記員角色之後再讀一次，內容也逐字相同

#### Scenario: 同一個任務裡只差受保護內容的兩筆

- **WHEN** 兩筆的公開內容相同，只有一筆是測試集題目
- **THEN** 兩個題目回應除了 `datasetItemId` 與 `answer.revision` 逐字相同，還沒作答、已存草稿（內容相同）與已送出時都是；左欄兩列除了 `datasetItemId` 與 `position` 相同

#### Scenario: 比對真的抓得到差異

- **WHEN** 測試把回應改成只有測試集題目多一個鍵；另一次把列改成先依切分排
- **THEN** 上面兩個比對都失敗

#### Scenario: 標記員讀不到答案

- **WHEN** 版本含隱藏答案與切分，值與欄位名稱都帶記號；標記員讀三個端點，並觸發 `401`、`403`、`404`、`422`
- **THEN** 回應的本文、標頭與紀錄檔都找不到任何記號（寫入的回應見 `annotation-submission`）

#### Scenario: 全部端點的掃描涵蓋這三個

- **WHEN** 外洩掃描在發布之後，以受派的標記員呼叫三個端點
- **THEN** 三個都是 `200` 而且有內容，沒有任何記號；沒有為它們加例外

#### Scenario: 別人的作答不在任何讀取裡

- **WHEN** 同一筆另有兩位標記員存了草稿與送出，內容帶記號；標記員讀三個端點
- **THEN** 都找不到記號，也看不出有沒有別人作答過；外框與左欄沒有任何作答的內容，連自己的也沒有
