# Spec Delta

## MODIFIED Requirements

### Requirement: 新的輸出類型不改計算流程就能算

要算哪些輸出類型 SHALL 取自這個回合所屬發布週期凍結的任務設定，依設定的順序計算每一種有自動指標的；登記為沒有自動指標的 SHALL 不列入，結果裡沒有它，也 MUST NOT 因此算失敗。由哪個算法計算 SHALL 由設定資料決定；排入、重試與狀態推進 MUST NOT 依輸出類型分支。

來源：`AGENTS.md` Hard Rule 5；ADR-006 D1、D2；規格 05-02 §IAA 閘門的語意；clarification 待決 8 的結論；規格 05-02 §自由文字：永久沒有自動指標 第 1 條。

#### Scenario: 平台名單以外的輸出類型也能算完

- **WHEN** 替身打開，回合的設定有一種平台名單上沒有的輸出類型 `probe_output`
- **THEN** 回合是算完，結果恰好一筆、輸出類型為 `probe_output`

#### Scenario: 計算使用週期凍結的設定

- **WHEN** 回合發布之後任務的目前設定換成另一組輸出類型，再計算這個回合
- **THEN** 結果的輸出類型與順序等於發布週期記下的那一版設定，不是任務目前的設定

#### Scenario: 沒有自動指標的輸出類型不列入計算

- **WHEN** 替身關著，回合的設定依序有單一標籤、自由文字、多標籤，三種都有人作答，計算這個回合
- **THEN** 回合是算完，結果恰好兩筆，依序是單一標籤、多標籤；專案負責人讀概覽時，自由文字的 `status` 是 `not_measured`、`value` 與 `std` 是 `null`

#### Scenario: 只有自由文字的回合也是算完

- **WHEN** 替身關著，回合的設定只有自由文字，計算這個回合
- **THEN** 回合是算完，結果沒有任何一筆，算法識別是 `none`；可以開始正式標記

#### Scenario: 名單多一種輸出類型時只改登錄資料

- **WHEN** 服務以多一種 `probe_output` 的登錄內容啟動，它有指標、作答是一組標籤，並指名單一標籤用的那個算法，計算一個只有它的回合
- **THEN** 回合是算完，數值等於同樣作答的單一標籤

### Requirement: 沒有可用的算法時記為算失敗

替身沒有打開，而回合有任一種輸出類型登記了自動指標卻沒有可用的算法，或不在平台名單上時，回合 SHALL 記為算失敗，失敗代碼 `calculator_unavailable`，MUST NOT 自動重試，MUST NOT 改用替身或留下結果。

來源：Issue #767 §驗收條件 第 1 項；clarification Q1；issue #1419 system-design §誰指名算法。

#### Scenario: 沒有可用的算法時記為算失敗

- **WHEN** 不設 `IAA_STAND_IN_ENABLED`，分別計算兩個回合：一個的設定有登記了指標卻沒有指名算法的輸出類型，一個有平台名單上沒有的輸出類型
- **THEN** 兩個回合都是算失敗，工作的失敗代碼為 `calculator_unavailable`，沒有結果，也沒有排入任何重試

### Requirement: 真佇列與行程內執行的結果相同

背景工作經佇列執行，或在後端行程內執行（`CELERY_TASK_ALWAYS_EAGER=true`）時，計算的最後狀態與結果 SHALL 相同；SQLite 與 PostgreSQL 上的行為 SHALL 相同。行程內執行時，送出回報之前計算 SHALL 已結束。

來源：ADR-003 D7、D8；testing-agent-rules T4；clarification §交給後續產出；issue #1419 規劃審閱。

#### Scenario: 經真的佇列算完

- **WHEN** 在真的 Redis 上送出計算，由真的 worker 從 `scoring` 佇列取走執行
- **THEN** 工作是完成、回合是算完、結果存在

#### Scenario: 真正的算法經真的佇列算完

- **WHEN** 替身關著，回合有單一標籤與自由文字，三位標記員已提交作答，單一標籤的主指標已知是 `0.5625`；在真的 Redis 上送出計算，由真的 worker 從 `scoring` 佇列取走執行
- **THEN** 工作是完成、回合是算完，結果只有單一標籤一筆，數值是 `0.5625`、`std` 是 `0.57735026919`，算法識別不是 `stand-in/1`

#### Scenario: 行程內執行時送出後就有結果

- **WHEN** 以 `CELERY_TASK_ALWAYS_EAGER=true` 與打開的替身，在 SQLite 上排入、確認並送出
- **THEN** 送出回報「已排入」時回合已是算完，沒有連線佇列服務

### Requirement: 過期的嘗試不覆蓋目前狀態

一份工作結束後（完成或失敗），同一份工作較晚才回來的結果或失敗 MUST NOT 改變工作、回合或結果。同一則訊息送達兩次時，一個回合最後 MUST 至多一份結果，而且一份工作同一時間 MUST NOT 由兩個背景工作計算：正在算的工作只在兩種時候換手，一是它自己的自動重試，二是上一次開始已滿 300 秒的硬上限，原本的背景工作一定不在了。被換手的那一次 MUST NOT 寫下結果。

來源：ADR-003 D10；backend-agent-rules B9；system-analysis §計算行為要守住的規則 第 2、3 條；#1419 的 Codex 審查。

#### Scenario: 過期的嘗試不覆蓋目前狀態

- **WHEN** 第一份工作計算中被每日收尾記為算失敗，回合已重新排入第二份，第一份才算出數值
- **THEN** 第一份仍是失敗、`overdue`；回合仍是待算、沒有結果；第二份照常算完並留下它自己的結果

#### Scenario: 同一則訊息送達兩次

- **WHEN** 一份已完成的工作的訊息再送達一次
- **THEN** 沒有重新計算，結果與計算完成時間不變

#### Scenario: 同一則訊息同時送達兩個背景工作

- **WHEN** 一個背景工作剛開始計算，同一則訊息又送達另一個背景工作
- **THEN** 第二個當成過期的嘗試結束，沒有計算；工作仍是「正在算」，開始時間不變

#### Scenario: 背景工作中斷之後訊息再送達

- **WHEN** 背景工作在計算途中中斷，同一則訊息分別在它開始後 299 秒與 300 秒再送達
- **THEN** 299 秒時不重新計算，300 秒時重新計算並留下一份結果；訊息沒有再送達時，由每日收尾記為算失敗，之後可以重新排入

## ADDED Requirements

### Requirement: 替身算過的回合換成真正的結果

替身關著時，每日工作 `requeue_stand_in_iaa_rounds` SHALL 找出由替身算完的回合重新排入：回合回到待算、舊的結果移除、多一份新工作，三件事同時成立，工作的觸發成員沿用前一份。由舊到新一次最多 100 個回合，背景工作在後端行程內執行時一次 1 個，其餘留給下一次。其他算法的結果與沒有算完的回合 MUST NOT 被改動，任務狀態不變。替身打開時 MUST NOT 做任何事。

來源：issue #1419 §實作事項 第 2 項；`iaa-calculation-interface` clarification 待決 7；system-analysis 待決 12；backend-agent-rules B9、B13。

#### Scenario: 替身算過的回合重新排入

- **WHEN** 一個任務有兩個由替身算完的回合與一個由真正的算法算完的回合，替身關著，執行每日工作，再讓背景計算做完；之後再執行一次每日工作
- **THEN** 前兩個回合先是待算、沒有結果、各多一份工作，算完後結果是真正的數值，沒有 `stand-in/1`；第三個回合與它的結果從頭到尾不變；第二次沒有再排入任何回合
- **AND** 任務狀態不變；重算期間概覽的 `iaaStatus` 是計算中，不能開始正式標記，算完之後恢復

#### Scenario: 替身還開著時不重新排入

- **WHEN** 替身打開，執行每日工作
- **THEN** 沒有任何回合、結果或工作被改動

#### Scenario: 一次的上限與行程內執行

- **WHEN** 有 101 個由替身算完的回合，經佇列執行每日工作一次；另一次在後端行程內執行，有 2 個
- **THEN** 經佇列時最舊的 100 個重新排入，紀錄是 `iaaRecompute queued=100 complete=false`；行程內時只有最舊的 1 個重算完，再執行一次後兩個都算完，紀錄是 `complete=true`

#### Scenario: 重新排入時送不進佇列

- **WHEN** 有三個由替身算完的回合，佇列服務連不上，執行每日工作
- **THEN** 第一個回合與它的新工作是算失敗、失敗代碼 `queue_unavailable`，沒有結果；另外兩個仍是算完、保留替身的結果，沒有新工作

#### Scenario: 重新排入登記為每日工作

- **WHEN** 列出已登記的每日工作
- **THEN** 清單包含 `requeue_stand_in_iaa_rounds`，它在雜務佇列（`default`）執行、不帶參數、不保存執行結果
- **AND** 以 `python -m app.scripts.run_daily_jobs --job requeue_stand_in_iaa_rounds` 可以立即觸發
