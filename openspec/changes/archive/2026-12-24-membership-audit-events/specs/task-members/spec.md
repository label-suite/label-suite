## MODIFIED Requirements

### Requirement: 加入成員只收審核員或標記員且不重複

`POST /api/v1/tasks/{taskId}/task-memberships` SHALL 以 `userId` 與 `taskRole`（只收 `reviewer`、`annotator`；`project_leader` 與其他值 `422`）加入一列狀態為啟用的成員資格，回 `201` 與那一列（形狀同成員清單的一列）；同一個 Email、同一個角色還沒接受的邀請在同一個動作裡結清。帳號不存在、已刪除或停用 SHALL 回 `409 TASK_MEMBER_ACCOUNT_UNAVAILABLE`；他已在這個任務持有這個角色（未移除）SHALL 回 `409 TASK_MEMBER_DUPLICATE`；兩者都 MUST NOT 寫入。加入會讓任務的 `revision` 前進。新增了成員資格那一列時 SHALL 在同一個交易寫一筆 `member.added`（見「成員異動各寫一筆稽核事件」）；被拒絕的加入與結清邀請 MUST NOT 另寫事件。

來源：規格 03-03 §成員管理 第 5–8 條、§邊界情況「搜尋一個已經是本任務審核員的人、這次要加成標記員」；Scenario 03-03-S164、S165；api-contract §createTaskMembership；規格 03-03 §成員異動的稽核；clarification Q6。

#### Scenario: 加入後成員清單更新

- **WHEN** 專案負責人以陳小明的 `userId` 與 `taskRole: "annotator"` 加入成員
- **THEN** 回 `201`，`data` 是 `kind: "membership"`、`taskRole: "annotator"`、`status: "active"` 的一列
- **AND** 再讀成員管理，清單有陳小明的標記員那一列

#### Scenario: 已持有同一角色時重複

- **WHEN** 陳小明已是本任務的標記員，專案負責人再以同樣的 `userId` 與 `annotator` 加入
- **THEN** 回 `409 TASK_MEMBER_DUPLICATE`，清單沒有多一列

#### Scenario: 停用的帳號加不進來

- **WHEN** 專案負責人以一個停用帳號的 `userId` 加入，再以不存在的 `userId` 加入
- **THEN** 兩次都回 `409 TASK_MEMBER_ACCOUNT_UNAVAILABLE`，錯誤回應裡沒有那個 `userId`

#### Scenario: 不能以加入成員加第二位專案負責人

- **WHEN** 專案負責人以 `taskRole: "project_leader"` 加入成員
- **THEN** 回 `422`，`errors` 沒有送出的值

#### Scenario: 加入時結清同角色的邀請

- **WHEN** `ming@example.com` 有一筆標記員的邀請中列，專案負責人以搜尋加入陳小明（`ming@example.com`）為標記員
- **THEN** 成員清單只有陳小明的標記員成員列，那一筆邀請中的列不見了

#### Scenario: 加入讓設定的版本前進

- **WHEN** 專案負責人讀到任務設定的 `revision` 之後加入一位審核員，再以那個 `revision` 儲存抽樣設定
- **THEN** 儲存回 `409 TASK_SETTINGS_CONFLICT`

### Requirement: 停用、啟用與移除只作用在被選的那一列

改成員狀態 SHALL 把那一列改成 `active` 或 `disabled`，回 `200` 與那一列，目標與現況相同時不寫入；移除成員 SHALL 把那一列標成已移除、回 `204` 無 body，之後它不在成員清單。兩者 MUST 只作用在那一列，他在同一任務的其他角色不變，任務角色 MUST NOT 改變。`membershipId` 不是 UUID、不在這個任務或已移除時回 `404 NOT_FOUND`；`status` 不合回 `422`。成員異動會讓任務的 `revision` 前進。狀態真的改變時 SHALL 在同一個交易寫一筆 `member.deactivated`、`member.activated` 或 `member.removed`（見「成員異動各寫一筆稽核事件」）；目標狀態與現況相同、`404`、`409`、`422` 都 MUST NOT 寫事件。

來源：規格 03-03 §成員管理 第 19–24 條、§移除與停用的後果 第 1–4 條；Scenario 03-03-S175、S183、S325；api-contract §updateTaskMembershipStatus、§deleteTaskMembership；規格 03-03 §成員異動的稽核；clarification Q6。

#### Scenario: 停用只作用在那一列

- **WHEN** 某人同時是本任務的審核員與標記員，專案負責人停用他的標記員那一列
- **THEN** 回 `200`，`data.status` 是 `disabled`；再讀成員管理，他的審核員那一列仍是 `active`

#### Scenario: 移除只作用在被選的角色

- **WHEN** 某人同時是本任務的審核員與標記員，專案負責人移除他的標記員那一列
- **THEN** 回 `204` 沒有 body；成員清單只剩他的審核員那一列，狀態與移除前相同

#### Scenario: 重新啟用

- **WHEN** 專案負責人把已停用的標記員改回 `active`
- **THEN** 回 `200`，`data.status` 是 `active`，`data.taskRole` 仍是 `annotator`

#### Scenario: 已移除的列再移除一次

- **WHEN** 專案負責人移除一列之後，以同一個 `membershipId` 再移除一次、再改它的狀態
- **THEN** 兩次都回 `404 NOT_FOUND`

#### Scenario: 不合法的目標狀態

- **WHEN** 專案負責人以 `status: "removed"` 呼叫改成員狀態
- **THEN** 回 `422`，那一列的狀態沒變

## ADDED Requirements

### Requirement: 成員異動各寫一筆稽核事件

成員真的成立加入、停用、啟用、移除時，系統 SHALL 在同一個交易、同一個時間點寫恰好一筆事件到平台共用的稽核事件：`member.added`（搜尋加入與受邀者接受共用）、`member.deactivated`、`member.activated`、`member.removed`。事件 SHALL 記操作者與其系統角色、時間、任務、對象的成員資格識別碼與描述欄的 `user_id`、`task_role`；操作者是呼叫的專案負責人。系統退回作業、移出名冊與結清邀請 MUST NOT 另寫事件。

來源：規格 03-03 §成員異動的稽核 第 1 至 6 條、Q105；Scenario 03-03-S410；規格 06-02 §稽核事件與保存期限 第 4 條；api-contract §事件內容；clarification Q1 至 Q6。接受邀請的那一種在 `task-invitations`。

#### Scenario: 成員異動各寫一筆稽核事件

- **WHEN** 任務 T 的專案負責人是陳小華，各做一個操作：(1) 陳小華用搜尋把王小明加為標記員；(3) 停用王小明的標記員；(4) 重新啟用；(5) 移除
- **THEN** 從資料庫查核，每個操作恰好多一筆，動作依序是 `member.added`、`member.deactivated`、`member.activated`、`member.removed`；`actor_user_id` 是陳小華、`actor_role` 是 `user`，`task_id` 是 T，`target_type` 是 `task_membership`，`target_id` 是王小明那一列成員資格的識別碼，`details` 恰為 `{"user_id": <王小明的識別碼>, "task_role": "annotator"}`
- **AND** 事件的 `occurred_at` 與那一次異動寫下的時間相同；`pii_values` 是空值，事件的每一欄與請求期間的記錄都沒有「王小明」或他的 Email；回應的欄位與本單之前相同

#### Scenario: 同一個人有兩個角色時只寫被異動的那一個

- **WHEN** 王小明在任務 T 同時是審核員與標記員，專案負責人停用他的標記員那一列
- **THEN** 恰好多一筆 `member.deactivated`，`details.task_role` 是 `annotator`，`target_id` 是標記員那一列的識別碼；審核員那一列沒有事件

#### Scenario: 搜尋加入同時結清邀請仍是一筆

- **WHEN** `ming@example.com` 有一筆標記員的邀請中列，專案負責人以搜尋把這個 Email 的帳號加為標記員
- **THEN** 恰好多一筆 `member.added`；邀請被結清沒有另外的事件

#### Scenario: 停用與移除退回作業不另寫事件

- **WHEN** 標記員王小明有 2 筆還沒提交的作業，專案負責人停用他並確認，之後移除他並確認
- **THEN** 兩次共多兩筆事件（`member.deactivated`、`member.removed`），沒有任何事件記作業被退回或其筆數

#### Scenario: 建立任務帶進來的專案負責人不寫事件

- **WHEN** 使用者建立任務，建立流程把他加為該任務的專案負責人
- **THEN** 沒有 `member.added`

### Requirement: 成員事件不含個資與作業內容

成員異動的事件 MUST NOT 含姓名、Email、停用或移除的理由、邀請連結與權杖、被退回作業的內容或筆數，也 MUST NOT 有標準答案或任何作業欄位；描述欄只有 `user_id`（被異動的帳號識別碼）與 `task_role`（`project_leader`、`reviewer`、`annotator` 其一）。

來源：規格 03-03 §成員異動的稽核 第 5、6 條；規格 06-02 §稽核事件與保存期限 第 4 條；Hard Rule 6；clarification Q3、Q4。

#### Scenario: 事件沒有姓名與 Email

- **WHEN** 以帶有可辨識姓名與 Email 的帳號做完加入、停用、啟用、移除與接受邀請
- **THEN** 五筆事件的每一欄（含 `payload_summary`、`pii_values`、`target_id`）與請求期間的記錄都找不到那個姓名與 Email；`pii_values` 都是空值。五個端點的回應欄位集合與本單之前相同（加入、停用、啟用的回應本來就帶那一列成員自己的姓名與 Email，契約不變），回應不另帶事件

### Requirement: 不算成員異動的事不寫稽核事件

下列情況 SHALL NOT 寫成員異動的稽核事件：寄出邀請；移除一筆還沒接受的邀請；在停用或移除的確認視窗按取消；繞過畫面對已經停用的成員再停用一次、對已啟用的再啟用、對已移除的再移除（`404`）；最後一位專案負責人被擋下（`409 TASK_LAST_LEADER`）。邀請的重寄與滿 7 天過期同樣不寫，但這兩種由 #1312 補驗。

來源：規格 03-03 §成員異動的稽核 第 4 條；Scenario 03-03-S411（本單只驗 (1)、(4)、(5)、(6)，(2) 重寄與 (3) 過期由 #1312 補驗）；clarification P2。

#### Scenario: 不算成員異動的事不寫稽核事件

- **WHEN** 分四種各做一個操作：(1) 專案負責人寄出邀請；(4) 專案負責人移除一筆還沒接受的邀請；(5) 專案負責人按「停用」後在確認視窗取消；(6) 繞過畫面，對已經停用的成員再停用一次
- **THEN** 從資料庫查核，四種都沒有多出成員異動的稽核事件；(6) 回 `200` 與那一列、狀態仍是 `disabled`

#### Scenario: 其他不成立的異動也沒有事件

- **WHEN** 專案負責人對已啟用的成員再啟用一次、對已移除的列再移除一次、對任務唯一的專案負責人停用與移除各一次
- **THEN** 分別回 `200`、`404 NOT_FOUND`、`409 TASK_LAST_LEADER`、`409 TASK_LAST_LEADER`，沒有多出任何事件

### Requirement: 稽核事件寫不成時成員不變

成員異動的稽核事件寫不進去（登錄或欄位檢查被拒、資料庫寫入或確認失敗）時，加入、停用、啟用、移除與接受邀請 SHALL 整筆不成立：成員資格的狀態、被退回的作業、被結清的邀請與審核名冊都與請求前相同，沒有稽核事件，回既有的 `500 INTERNAL_ERROR`（通用訊息，中英文介面都不含事件內容、姓名或 Email），MUST NOT 轉成 `4xx`。畫面維持原狀，顯示「操作失敗，請稍後再試。」（英文介面 `The action failed. Please try again later.`），焦點回到按下的按鈕，不重讀清單；用搜尋加入失敗仍顯示「加入失敗，請稍後再試。」。

來源：規格 03-03 §成員異動的稽核 第 3 條、§卡控機制；Scenario 03-03-S412；api-contract §共同規則；clarification Q8。

#### Scenario: 稽核事件寫不成時成員不變

- **WHEN** 標記員王小明是「啟用」，有 2 筆還沒提交的作業；這一次稽核事件寫不進去，分兩種：(1) 事件被登錄拒絕；(2) 確認時資料庫失敗；專案負責人停用他並確認
- **THEN** 兩種都回 `500 INTERNAL_ERROR`；他仍是 `active`，2 筆作業仍指派給他、草稿沒有作廢，沒有稽核事件
- **AND** 中文介面顯示「操作失敗，請稍後再試。」，英文介面顯示 `The action failed. Please try again later.`；對話關閉、焦點回到按下的按鈕、清單不重讀、他仍在清單上

#### Scenario: 其他四種動作寫不成也整筆不成立

- **WHEN** 對加入、啟用、移除與接受邀請，各以事件寫不進去的方式送出一次
- **THEN** 各回 `500 INTERNAL_ERROR`；加入與接受邀請沒有新的成員資格、邀請仍是邀請中，啟用的成員仍是 `disabled`，移除的成員仍在清單、被退回的作業與審核名冊不變，都沒有事件
- **AND** 移除失敗時畫面顯示「操作失敗，請稍後再試。」，用搜尋加入失敗時顯示「加入失敗，請稍後再試。」

#### Scenario: 同時停用同一個人只有一筆事件

- **WHEN** 兩位專案負責人同時停用同一位啟用中的成員
- **THEN** 兩個都回 `200`、他是 `disabled`；從資料庫查核，恰好一筆 `member.deactivated`

#### Scenario: 同時停用與移除同一個人

- **WHEN** 專案負責人 A 停用、專案負責人 B 同時移除同一位成員
- **THEN** 事件序列與最後的狀態一致：先停用後移除得兩筆（`member.deactivated`、`member.removed`），先移除則停用得 `404 NOT_FOUND` 且只有 `member.removed` 一筆

### Requirement: 成員異動的稽核沒有畫面

成員異動與封存的稽核事件 SHALL NOT 出現在任何畫面或回應：使用者管理的異動紀錄、角色設定的操作紀錄、任務詳情、成員管理清單與抽樣設定的隔離變更都 MUST NOT 讀到這些事件；本期只供資料庫查核。既有的隔離變更紀錄 SHALL 仍只在隔離已改變時寫、只供資料庫查核；草稿期改其他設定 MUST NOT 寫任何事件。

來源：規格 03-03 §成員異動的稽核 第 7 條、§資料隔離 第 13 條、§設定分頁的區塊導覽與編輯 第 25 條、Q107、Q108；規格 06-01 §異動紀錄；Scenario 03-03-S413、S414、S259（既有行為，只驗證不改）；system-design §讀取端不會讀到新事件。

#### Scenario: 成員異動的稽核沒有畫面

- **WHEN** 王小明被加入任務 T 又被停用，另有一個任務被封存，三筆事件都已寫下；(1) 專案負責人讀任務詳情、成員管理清單與抽樣設定；(2) 系統管理員讀王小明的使用者異動紀錄與角色設定的操作紀錄
- **THEN** 兩種的回應都不含這些事件：動作名稱（`member.added`、`member.deactivated`、`task.archived`）與成員資格識別碼都找不到，筆數與事件寫下之前相同

#### Scenario: 草稿期改設定不留紀錄

- **WHEN** 草稿任務的最少標記者數是 3、資料隔離是開的，專案負責人在抽樣設定把最少標記者數改成 2 並儲存
- **THEN** 儲存成功；從資料庫查核，`audit_events` 沒有任何新列，也沒有隔離變更紀錄

#### Scenario: 隔離變動各寫一筆紀錄

- **WHEN** 專案負責人在草稿任務先關掉資料隔離並在二次確認選確認、儲存，再重新開啟並儲存，然後查看「抽樣設定」
- **THEN** 從資料庫查核，兩次各恰好多一筆 `task.isolation_changed`，各記下操作者、時間、變更前後的值與原因碼（行為與本單之前相同）
- **AND** 讀取抽樣設定回的 `isolationLastChange` 只有最後一次（`before` 是 `false`、`after` 是 `true`）；整份回應沒有歷次紀錄，也沒有先前關掉的那一次（`before` 是 `true`、`after` 是 `false`）
