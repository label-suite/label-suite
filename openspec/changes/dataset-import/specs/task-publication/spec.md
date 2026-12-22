# Spec Delta

## ADDED Requirements

### Requirement: 缺答案的位置只告訴按下發布的專案負責人

測試集缺答案而擋下發布時，`400` 的 `errors` 在 `dataset_not_ready` 之後 SHALL 有恰好一項總數，再依來源順序與行序列出至多 50 筆的位置。按下發布的人在這個任務也是標記員時 SHALL 只有總數。MUST NOT 寫出欄位、值或檔名，也 MUST NOT 寫進任何紀錄或出現在概覽。

來源：規格 05-03 §誰讀得到什麼 第 6 條、§卡控機制、Q21；api-contract §createTaskPublication；`AGENTS.md` Hard Rule 6；05-03-S60、S61。

#### Scenario: 缺答案時告訴負責人是哪幾筆

- **WHEN** 第一個檔案有 40 筆、第三個檔案有 20 筆測試沒有答案，專案負責人不是標記員，他發布試標
- **THEN** 回 `400 TASK_PUBLICATION_INVALID`，`errors` 依序是 `dataset_not_ready`、`field` 為 `dataset.missingAnswerTotal.60` 的 `missing_answer_total`，再來 50 項 `missing_answer`：第一個檔案的 40 筆，接著第三個檔案的前 10 筆
- **AND** 回應沒有欄位名稱、值與檔名；應用程式的紀錄、追蹤與稽核都沒有這些位置，也沒有總數

#### Scenario: 兼任標記員的負責人只看到總數

- **WHEN** 同一個任務，按下發布的專案負責人在這個任務也是啟用中的標記員
- **THEN** `errors` 只有 `dataset_not_ready` 與總數 60 兩項，沒有任何位置

#### Scenario: 審核員與標記員拿不到位置

- **WHEN** 同一個任務，審核員與標記員各呼叫發布，審核員再讀概覽
- **THEN** 前兩次是 `403`，沒有位置與總數；概覽沒有任何關於缺答案的內容

## MODIFIED Requirements

### Requirement: 沒過的條件一次列完

`400 TASK_PUBLICATION_INVALID` 的 `errors` SHALL 一次列出修訂紀錄與全部沒過的條件。條件類的 `field` 是空字串，`errors` 與 `message` MUST NOT 帶人數、筆數、姓名或任何一筆資料的識別；唯一的例外是測試集缺答案的位置與總數，見「缺答案的位置只告訴按下發布的專案負責人」。

來源：規格 03-03 §試標回合與修訂紀錄 第 23、35 條；規格 05-03 §誰讀得到什麼 第 6 條；`AGENTS.md` Hard Rule 6。

#### Scenario: 同時缺修訂紀錄、標記員與資料池

- **WHEN** 等待 IAA 確認的任務資料池不足、標記員不足，專案負責人不填修訂紀錄就發布 R2
- **THEN** `errors` 恰有四項：`revisionNotes.priorRoundFindings` 與 `revisionNotes.guidelineChangeSummary` 的 `note_required`、`annotators_short`、`official_pool_short`

### Requirement: 發布的回應與日誌不透露樣本與修訂紀錄

發布的任何回應、紀錄與日誌 MUST NOT 含抽中的樣本識別碼、抽樣種子、清單摘要、被指派的人、修訂紀錄的文字，或任何可以看出哪些樣本屬於測試集的內容；唯一的例外是測試集缺答案而被擋下時，給專案負責人的那一個回應。

來源：`AGENTS.md` Hard Rule 6、9；規格 03-03 §試標回合與修訂紀錄 第 42–44 條；規格 05-03 §誰讀得到什麼 第 6 條；security-agent-rules S9。

#### Scenario: 每一種發布回應都找不到樣本與修訂紀錄

- **WHEN** 兼任標記員的專案負責人以含 `CANARY-note` 的修訂紀錄，依序得到 `201`、`200`、`400` 與 `409`
- **THEN** 四個回應的內文、標頭與這段期間的日誌都找不到 `CANARY-note`、任何樣本識別碼、種子或清單摘要

#### Scenario: 標記員讀得到的地方沒有發布的內容

- **WHEN** 任務發布 R1 之後，被指派的標記員讀取任務列表、儀表板、任務詳情、概覽與任務設定
- **THEN** 任務列表與儀表板的欄位集合和發布前相同；後三者是 `403`；所有回應都找不到樣本識別碼、種子與修訂紀錄的文字
