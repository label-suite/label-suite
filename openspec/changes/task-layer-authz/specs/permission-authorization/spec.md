# Spec Delta

## ADDED Requirements

### Requirement: 判定套用 PRD 上限，上限外的任務層格一律當關

授權判斷任務層的格時，包括任務範圍操作的第 3 段與一批任務的回報，系統 SHALL 取矩陣存的值與 PRD §權限矩陣 上限的交集：上限外的格 MUST 一律當關，不論存的值；本 capability 其他 Requirement 所說的「格為開」都指這個交集。上限依規格 06-02 §固定格不能改 第 6 條逐格認定，任務層有 23 格在上限外；專案負責人 ×「以審核員身分審核」屬上限內。平台層同樣取交集：平台成員 × 五個系統管理類的鍵在上限外，本來就是固定關，結果不變。上限擋下的拒絕與格存成關時是同一個回應。

來源：PRD §權限矩陣 表下第 1 條；規格 06-02 §授權判斷的順序 第 3 條、§固定格不能改 第 6、7 條、§卡控機制、§已確認決議 Q40、Q41、06-02-S81；security-agent-rules S3；task-layer-authz clarification Q1、Q2。

#### Scenario: 存檔被改壞時授權仍把上限外的格當關

- **WHEN** 任務 T 只有標記員身分的人，在矩陣為初始狀態時呼叫需要 `task.detail.view` 的任務 T 範圍操作；之後矩陣把標記員 × `task.detail.view` 存成開，他再呼叫同一個操作，以及一個需要 `task.detail.view`、宣告會讀任務 T 標準答案的任務 T 範圍操作
- **THEN** 三次都回 `403`、`code` 為 `"PERMISSION_DENIED"`，後兩次的狀態、`code` 與 `message` 都和第一次相同；讀標準答案的那一次不是答案隔離的 `404`
- **AND** 三個回應的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼
- **AND** 同一個人呼叫需要 `annotation.annotate` 的任務 T 範圍操作成功

#### Scenario: 聯集不因上限外的格而放行

- **WHEN** 矩陣把標記員 × `task.detail.edit` 存成開、審核員那一格維持關，任務 T 同時是審核員與標記員的人呼叫需要 `task.detail.edit` 的任務 T 範圍操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 專案負責人的以審核員身分審核打開就生效

- **WHEN** 矩陣為初始狀態，任務 T 只有專案負責人身分的人呼叫需要 `annotation.review` 的任務 T 範圍操作；之後專案負責人 × `annotation.review` 的格在資料庫改為開，他再呼叫一次
- **THEN** 第一次回 `403`、`code` 為 `"PERMISSION_DENIED"`；第二次成功

### Requirement: 回報某個帳號在一批任務的任務層格開關

系統回報某個帳號在一批任務（至多 100 個）各自是否通過同一個任務層格時，SHALL 與任務範圍的授權用同一套規則與同一個有效成員認定，每個任務只回是或否：沒有生效成員身分、鍵認不得、待啟用或不是任務層、矩陣版本不存在、用到的格缺列，或取上限交集後全部為關，都為否；多角色取聯集，指定作用角色時只看那一個。回報 MUST NOT 讓請求被拒絕，也 MUST NOT 帶出原因、角色、鍵或矩陣版本；讀取次數不隨任務數增加。讀成員身分或矩陣失敗時 MUST NOT 回報為否。

來源：規格 03-01 §誰看得到哪些任務 第 5、6 條、§點任務進入任務詳情 第 3 條、§排序與分頁 第 2 條、§業務流程「進到任務列表」E1；規格 06-02 §授權判斷的順序 第 2、3、5 條、§一人多任務角色 第 1–7 條；security-agent-rules S3；task-layer-authz clarification D3、D4。

#### Scenario: 一頁任務各自回報看不看得了詳情

- **WHEN** 矩陣為初始狀態，某人是任務 A 的專案負責人、任務 B 的審核員、任務 C 的標記員，在任務 D 沒有成員資格；以 `task.detail.view` 回報他在 A、B、C、D 四個任務的開關
- **THEN** 結果恰好四項：A 為是、B 為是、C 為否、D 為否，每一項只有是或否，不帶原因、角色、鍵或矩陣版本

#### Scenario: 沒有生效成員身分的任務回報為否

- **WHEN** 以 `task.detail.view` 回報某人在下列任務的開關：任務 E 的專案負責人資格已停用、任務 F 的仍在邀請中、任務 G 的已移除、任務 H 的資格仍為啟用但任務 H 已封存；另以在任務 A 沒有任何成員資格的系統管理員回報任務 A
- **THEN** 每一項都為否，回報沒有失敗

#### Scenario: 任務層的格缺列或矩陣版本不存在時回報為否

- **WHEN** 專案負責人 × `task.detail.view` 那一列被刪除後，回報任務 A 的專案負責人在 A 的開關；之後矩陣版本那一列也被刪除，再回報任務 B 的審核員在 B 的開關
- **THEN** 兩次都為否

#### Scenario: 上限外的格被打開時回報為否

- **WHEN** 矩陣把標記員 × `task.detail.view` 存成開，以 `task.detail.view` 回報任務 C 只有標記員身分的人在 C 的開關
- **THEN** 結果為否

#### Scenario: 認不得、待啟用或錯層的鍵回報為否

- **WHEN** 任務 A 的專案負責人以待啟用的鍵 `task.delete`（矩陣中專案負責人那一格為開）、平台層的鍵 `task.list.view`、白名單外的鍵 `task.unknown.view` 各回報一次他在 A 的開關
- **THEN** 三次都為否，回報沒有失敗

#### Scenario: 回報時多角色取聯集，指定作用角色時只看那一個

- **WHEN** 某人在任務 B 同時是審核員與標記員，以 `task.detail.view` 回報他在 B 的開關三次：不指定作用角色、指定作用角色 `annotator`、指定他沒有的作用角色 `project_leader`
- **THEN** 依序為是、否、否

#### Scenario: 一頁任務只讀一次成員身分與一次矩陣

- **WHEN** 某人在 100 個任務都有生效的成員資格，以 `task.detail.view` 回報他在這 100 個任務的開關，再只回報其中 1 個
- **THEN** 兩次回報對資料庫發出的查詢次數相同，不隨任務數增加

#### Scenario: 一次超過 100 個任務時整個回報失敗

- **WHEN** 以 101 個任務回報同一個帳號在 `task.detail.view` 的開關
- **THEN** 回報本身失敗（屬呼叫端的程式錯誤），沒有得到任何一個任務的結果

#### Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否

- **WHEN** 回報一批任務時，讀成員身分的那一次因資料庫錯誤失敗；另一次回報時，成員身分讀到了，讀矩陣的那一次因資料庫錯誤失敗
- **THEN** 兩次回報本身都失敗，錯誤原樣往上傳，沒有得到任何一個任務為否的結果；用在端點時整個請求以 `5xx` 的錯誤外層失敗

## MODIFIED Requirements

### Requirement: 矩陣更新後下一次判斷就依新值

授權判斷 SHALL 每一次都讀當下的矩陣，矩陣的格被改過之後，下一次判斷 MUST 依新值，不沿用之前的結果。

來源：ADR-004 D6「第一版不快取」；security-agent-rules S3、S4；PRD §模組依賴「06 修改角色權限 → 03、04、05 依新權限擋下操作」；規格 06-02 §業務流程「改一次角色權限」；clarification P10。

#### Scenario: 關掉一格後下一次操作被拒

- **WHEN** 平台成員呼叫需要 `task.create` 的操作成功後，平台成員 × `task.create` 的格在資料庫改為關，他再呼叫一次
- **THEN** 第二次回 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 任務層的格關掉後下一次操作被拒

- **WHEN** 任務 T 的審核員呼叫需要 `task.detail.view` 的任務 T 範圍操作成功後，審核員 × `task.detail.view` 的格在資料庫改為關，他以同一組登入 cookie 再呼叫一次
- **THEN** 第二次回 `403`、`code` 為 `"PERMISSION_DENIED"`

### Requirement: 任務範圍的操作要有生效中的任務成員身分

任務範圍的操作 SHALL 每次從資料讀呼叫者在該任務生效中的任務角色；只有任務未封存、成員狀態為啟用的成員資格算生效。不是成員、成員身分已停用、仍在邀請中或已移除，或任務已封存時，一個任務層的鍵都拿不到，回 `404 NOT_FOUND`，與任務不存在同一個回應。系統角色 MUST NOT 隱含任何任務角色。

來源：規格 06-02 §授權判斷的順序 第 2、5、6 條、§兩層授權模型 第 2 條；規格 03-01 §誰看得到哪些任務 第 5 條、§已確認決議 Q26；術語表 §封存；PRD §權限矩陣 表下第 2 條；security-agent-rules S3、S10；clarification Q1、Q3；task-layer-authz clarification D1、D3。

#### Scenario: 失效的成員身分被拒絕

- **WHEN** 任務 T 的四位使用者——成員身分已停用的、仍在邀請中的、已移除的，以及從未是成員的——各呼叫需要 `task.detail.view` 的任務 T 範圍操作
- **THEN** 四次都回 `404`、`code` 為 `"NOT_FOUND"`，`message` 與呼叫一個不存在的任務時相同

#### Scenario: 系統管理員沒有任務角色時拿不到任務層的鍵

- **WHEN** 在任務 T 沒有任何成員身分的系統管理員呼叫需要 `task.detail.view` 的任務 T 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 換成另一個任務被拒絕

- **WHEN** 任務 T 的專案負責人把同一個操作的任務換成他不是成員的任務 U
- **THEN** 對任務 T 的呼叫成功，對任務 U 的呼叫回 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 任務識別碼格式不對時當成找不到

- **WHEN** 已登入的專案負責人以不是 UUID 的任務識別碼 `not-a-uuid` 呼叫需要 `task.detail.view` 的任務範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`，不是 `422`

#### Scenario: 已封存任務的成員一律當成找不到

- **WHEN** 任務 A 已封存，成員資格仍為啟用的專案負責人呼叫需要 `task.detail.view` 的任務 A 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`，`message` 與呼叫一個不存在的任務時相同

### Requirement: 標準答案不經任何角色放行

宣告會讀標準答案的操作，系統 SHALL 對任何登入的人都不放行：通過成員身分與矩陣格兩段的人，一律在附加條件這一段得到 `404 NOT_FOUND`，與資源不存在同一個回應；在前面某一段就被擋下的人，得到那一段自己的拒絕。沒有任何系統角色、任務角色或矩陣設定能讓它放行，任何一種回應都 MUST NOT 含標準答案或透露那裡有答案。

來源：PRD §不是角色的讀取對象；AGENTS.md Hard Rule 6；security-agent-rules S5、S6；規格 06-02 §授權判斷的順序 第 4 條；clarification Q1；task-layer-authz clarification Q1。

#### Scenario: 標準答案不經任何角色放行

- **WHEN** 矩陣為初始狀態，四位在任務 T 都有生效成員身分的呼叫者——同時是任務 T 專案負責人的系統管理員、專案負責人、審核員與標記員——各呼叫一個宣告會讀任務 T 標準答案的任務 T 範圍操作：前三位的操作需要 `task.detail.view`，標記員的需要 `annotation.annotate`（`task.detail.view` 在標記員的 PRD 上限外）；四位再各呼叫一個需要同一個鍵、但沒有宣告讀標準答案的任務 T 範圍操作
- **THEN** 後者四次都成功，表示四人都通過了成員身分與矩陣格兩段；前者四次都回 `404`、`code` 為 `"NOT_FOUND"`，`message` 與呼叫一個不存在的資源時相同，這個 `404` 來自答案隔離
- **AND** 前者四個回應 body 的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼

#### Scenario: 格為關的標記員讀標準答案得到 403，回應不含答案

- **WHEN** 矩陣為初始狀態（標記員 × `task.detail.view` 為關），任務 T 只有標記員身分的人呼叫一個需要 `task.detail.view`、宣告會讀任務 T 標準答案的任務 T 範圍操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`，在矩陣格那一段就被擋下
- **AND** 回應 body 的 `data` 為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣
