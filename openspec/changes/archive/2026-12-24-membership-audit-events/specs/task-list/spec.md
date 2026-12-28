## MODIFIED Requirements

### Requirement: 刪除把草稿任務移到封存

`DELETE /api/v1/tasks/{taskId}` SHALL 在呼叫者是系統管理員、或該任務的有效專案負責人，且任務是未封存的草稿時，把任務移到封存（記下封存的人與時間，資料保留），回 `204`、沒有 body；系統管理員不看他在該任務有沒有任務角色，也不看「刪除草稿任務」那一格。封存後任務不再出現在任何人的列表上。封存成立時 SHALL 在同一個交易寫一筆封存任務的稽核事件（操作者是送出刪除的人，時間與任務上記的封存時間相同，不含姓名與 Email）；取消、被擋下、沒有封存都 MUST NOT 寫事件。帶 access cookie 而 CSRF 驗證不過時回 `403 CSRF_FAILED`。

來源：規格 03-01 §刪除任務 第 1、2、4 條與補充條、§資料欄位「是否已封存」「封存的人與時間」、§卡控機制「系統管理員要刪除一個他沒有任務角色的草稿任務」、Q5、Q6、Q7、Q16；PRD §權限矩陣「03 刪除草稿任務」與矩陣之外的平台硬邊界；規格 03-01 §刪除任務 第 10、11 條、Q36；clarification D3、D17（D10「封存不寫稽核」已被 Q36 取代）。舊連結打開已封存任務的「找不到任務」畫面（03-01-S64）屬規格 03-03，整條移交 #763。

#### Scenario: 專案負責人把草稿任務移到封存

- **WHEN** 平台成員 A 是草稿任務 T1 的有效專案負責人，送出帶正確 CSRF 的 `DELETE /api/v1/tasks/{T1}`
- **THEN** 系統回覆 `204`、沒有 body；T1 的封存時間與封存人（A）已寫入，任務資料仍在
- **AND** 之後 A 與系統管理員的 `GET /api/v1/tasks` 都不含 T1

#### Scenario: 系統管理員刪除自己進不去的草稿任務

- **WHEN** 系統管理員在草稿任務 T1 沒有任何任務角色，已點 T1 那一列的「刪除」，在確認視窗點「刪除」
- **THEN** `DELETE /api/v1/tasks/{T1}` 回 `204`，T1 移到封存、從列表消失
- **AND** 他再讀列表時其他列的 `canViewDetail` 不變

#### Scenario: 刪除不受刪除草稿任務那一格影響

- **WHEN** 權限設定把專案負責人 × 「刪除草稿任務」那一格關掉，平台成員 A 是草稿任務 T1 的有效專案負責人，送出 `DELETE /api/v1/tasks/{T1}`
- **THEN** 系統回覆 `204`，T1 移到封存

#### Scenario: CSRF 不符時刪除被拒絕

- **WHEN** 平台成員 A 是草稿任務 T1 的有效專案負責人，送出沒有 `X-CSRF-Token` 的 `DELETE /api/v1/tasks/{T1}`
- **THEN** 系統回覆 `403 CSRF_FAILED`，T1 未封存

#### Scenario: 封存任務寫一筆稽核事件

- **WHEN** 草稿任務 T1 的確認視窗開著，操作的人分兩種各做一次：(1) T1 的專案負責人 A；(2) 在 T1 沒有任務角色的系統管理員 B；點「刪除」
- **THEN** 兩次 T1 都移到封存；從資料庫查核，各恰好多一筆 `task.archived`，`actor_user_id` 是點「刪除」的人（A 或 B），`actor_role` 分別是 `user` 與 `super_admin`，`task_id` 與 `target_id` 是 T1 的識別碼，`occurred_at` 等於 T1 的封存時間
- **AND** 事件的每一欄與請求期間的記錄都沒有任務名稱、姓名與 Email；`pii_values` 是空值

#### Scenario: 沒有封存就沒有稽核事件

- **WHEN** 草稿任務 T1 的確認視窗開著，分兩種：(1) 專案負責人點「取消」，不送出請求；(2) 視窗開著時 T1 已進入試標中，專案負責人點「刪除」得到 `409 TASK_NOT_DRAFT`
- **THEN** 兩種的 T1 都沒有封存；從資料庫查核，沒有多出 `task.archived`
- **AND** 非系統管理員且不是有效專案負責人的人刪除得到 `403 TASK_DELETE_FORBIDDEN`、對不存在或已封存的任務刪除得到 `404 NOT_FOUND`，這兩種也沒有多出事件

## ADDED Requirements

### Requirement: 封存的稽核事件寫不成時不封存

封存的稽核事件寫不進去（登錄或欄位檢查被拒、資料庫寫入或確認失敗）時，`DELETE /api/v1/tasks/{taskId}` SHALL 整筆不成立：任務 MUST NOT 有封存的人與時間、MUST NOT 有稽核事件、仍在列表上，回既有的 `500 INTERNAL_ERROR`（固定訊息，不含事件內容或內部識別碼），MUST NOT 轉成 `4xx`。畫面照既有的「送出之後失敗」處理：視窗關閉、任務仍在列表上、不重讀、顯示「刪除未完成，任務仍在列表上，請重試」（英文介面 `The task wasn't deleted and is still in the list. Try again.`）。

來源：規格 03-01 §刪除任務 第 8、10 條、§卡控機制「封存的稽核事件寫不成」；Scenario 03-01-S81；api-contract §deleteTask 與共同規則；clarification Q8。

#### Scenario: 稽核事件寫不成就不封存

- **WHEN** 草稿任務 T1 的確認視窗開著，專案負責人 A 點「刪除」，這一次稽核事件寫不進去：分兩種各做一次，(1) 事件被登錄拒絕；(2) 確認時資料庫失敗
- **THEN** 兩次 `DELETE /api/v1/tasks/{T1}` 都回 `500 INTERNAL_ERROR`；T1 沒有封存的人與時間、沒有 `task.archived`，`GET /api/v1/tasks` 仍含 T1
- **AND** 視窗關閉、T1 仍在列表上、列表不重讀，中文介面顯示「刪除未完成，任務仍在列表上，請重試」，英文介面顯示 `The task wasn't deleted and is still in the list. Try again.`

#### Scenario: 同時封存同一個任務只有一筆事件

- **WHEN** 兩位有權限的人同時對同一個草稿任務送出刪除
- **THEN** 一個回 `204`，另一個回 `404 NOT_FOUND`；從資料庫查核，恰好一筆 `task.archived`
