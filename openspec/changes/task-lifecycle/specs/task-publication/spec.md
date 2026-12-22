# Spec Delta

## MODIFIED Requirements

### Requirement: 發布的請求與成功的回應

請求 SHALL 帶標頭 `Idempotency-Key`（UUID）與 body 的 `kind`（`dry_run` 或 `official_run`）、`cycleNo`、`latestRoundNo`、`revisionNotes`；一輪的第一次發布 `cycleNo` 是 `null`，其餘是目前這一輪的編號；形狀不對或多帶欄位回 `422 VALIDATION_FAILED`，超過 2 MiB 回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`。成功 SHALL 回 `201`、`Location` 指向這個任務的概覽、`Cache-Control: private, no-store`，`data` 恰有 `kind`、`cycleNo`、`roundNo`、`itemCount`、`annotatorsPerItem`、`publishedAt`。

來源：規格 03-03 §試標回合與修訂紀錄 第 3、6 條；api-agent-rules A1、A6。

#### Scenario: 發布成功的回應

- **WHEN** 資料集 100 筆、每回合抽樣 20 筆、最少標記者數 3，專案負責人發布 R1
- **THEN** 回 `201`，`data` 除 `publishedAt` 外是 `{ "kind": "dry_run", "cycleNo": 1, "roundNo": 1, "itemCount": 20, "annotatorsPerItem": 3 }`
- **AND** 之後開始正式標記時，`roundNo` 是 `null`、`itemCount` 是 80、`annotatorsPerItem` 是 1

#### Scenario: 請求的形狀不對

- **WHEN** 專案負責人分別不帶 `Idempotency-Key`、帶不是 UUID 的值、送 `kind: "pilot"`、少送 `latestRoundNo`、少送 `cycleNo`、多送一個 `extra`、送超過 2 MiB 的內容
- **THEN** 前六次是 `422 VALIDATION_FAILED`，最後一次是 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，都沒有寫入

### Requirement: 任務已經變動時不發布

任務的狀態不允許這種發布，`cycleNo` 不是目前這一輪，或 `latestRoundNo` 不是這一輪的最新回合時，SHALL 回 `409 TASK_PUBLICATION_STATE_CHANGED`，MUST NOT 寫入。發布、成員異動與設定儲存同時發生時 SHALL 依序生效，後到的看到先完成的結果。

來源：規格 03-03 §試標回合與修訂紀錄 第 7、24、25、40 條、§任務的五個狀態與轉換。

#### Scenario: 兩位負責人同時發布

- **WHEN** 兩位專案負責人看著同一個草稿，各以自己的 `Idempotency-Key` 同時發布 R1
- **THEN** 一個得到 `201`，另一個得到 `409 TASK_PUBLICATION_STATE_CHANGED`；只有一個 R1，沒有 R2

#### Scenario: 畫面上的回合已經過時

- **WHEN** 任務的最新回合是 R2、在等待 IAA 確認，專案負責人的畫面還停在 R1，以同一輪的 `cycleNo` 與 `latestRoundNo: 1` 發布
- **THEN** 回 `409 TASK_PUBLICATION_STATE_CHANGED`，沒有新的回合

#### Scenario: 狀態不允許發布

- **WHEN** 專案負責人對試標中、正式標記中與已完成的任務各發布一次試標，對草稿發布一次正式標記
- **THEN** 四次都是 `409 TASK_PUBLICATION_STATE_CHANGED`

#### Scenario: 停用標記員和發布同時發生

- **WHEN** 停用一位標記員和發布同時送出，分別讓停用先完成與發布先完成
- **THEN** 停用先完成時，他沒有任何指派，人數不足就回 `400`；發布先完成時，他還沒提交的指派退回未指派

#### Scenario: 儲存抽樣設定和發布同時發生

- **WHEN** 把抽樣筆數從 20 改成 30 的儲存和發布同時送出，分別讓儲存先完成與發布先完成
- **THEN** 儲存先完成時 R1 是 30 筆；發布先完成時 R1 是 20 筆，那次儲存回 `409 TASK_NOT_DRAFT`

#### Scenario: 停在前一輪的畫面不能發布

- **WHEN** 專案負責人的畫面停在第 1 輪的 R1，任務已經退回草稿、又做完第 2 輪的 R1，他以 `cycleNo: 1`、`latestRoundNo: 1` 與修訂紀錄發布下一個試標回合
- **THEN** 回 `409 TASK_PUBLICATION_STATE_CHANGED`，第 2 輪沒有 R2；畫面更新後通知「任務剛剛有變動，這次沒有發布。畫面已更新，請確認後再試一次。」

#### Scenario: 退回過的草稿發布第一個回合

- **WHEN** 任務退回草稿後，分別以 `cycleNo: null` 與 `cycleNo: 1` 發布第一個試標回合，`latestRoundNo` 都是 `null`
- **THEN** 前者是 `201`、`cycleNo` 為 2；後者是 `409`，沒有寫入

### Requirement: 重送得到原本的結果

以同一個 `Idempotency-Key` 與相同內容重送已成功的發布，SHALL 回 `200` 與原本的 `data`，MUST NOT 重新抽樣、多建指派或多寫紀錄；任務之後又往前走也一樣，沒有期限。`cycleNo` 是內容的一部分。同一個鍵帶不同內容 SHALL 回 `409 TASK_PUBLICATION_CONFLICT`。

來源：規格 03-03 §試標回合與修訂紀錄 第 39、40 條；Scenario 03-03-S223。

#### Scenario: 重送發布回傳原結果

- **WHEN** 專案負責人發布 R1 成功後，把同一個請求再送一次；任務到了等待 IAA 確認並發布 R2 之後，又送一次 R1 的請求
- **THEN** 兩次都是 `200`，`data` 和第一次完全相同；回合、清單、指派、狀態紀錄與任務的最近更新時間都沒有變

#### Scenario: 同一個鍵帶不同內容

- **WHEN** 發布 R2 成功後，以同一個鍵送出另一段前一輪發現摘要，另一次只換 `cycleNo`
- **THEN** 兩次都是 `409 TASK_PUBLICATION_CONFLICT`，保存的修訂紀錄沒有改變

#### Scenario: 同一個請求同時送達兩次

- **WHEN** 同一個 `Idempotency-Key` 與內容同時送達兩次
- **THEN** 一個 `201`、一個 `200`，`data` 相同，只有一個回合
