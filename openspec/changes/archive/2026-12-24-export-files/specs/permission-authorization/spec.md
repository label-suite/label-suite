# Spec Delta

## MODIFIED Requirements

### Requirement: 任務範圍的操作要有生效中的任務成員身分

任務範圍的操作 SHALL 每次從資料讀呼叫者在該任務生效中的任務角色；只有任務未封存、成員狀態為啟用的成員資格算生效。不是成員、成員身分已停用、仍在邀請中或已移除，或任務已封存時，一個任務層的鍵都拿不到，回 `404 NOT_FOUND`，與任務不存在同一個回應。系統角色 MUST NOT 隱含任何任務角色。唯一的例外是下載匯出檔：任務已封存時，啟用中的專案負責人沒有匯出權限得到 `403`，有匯出權限而且那一筆看得到得到「已被撤銷」，見 `task-exports`；它 MUST NOT 放行任何人，其他操作與其他人不變。

來源：規格 06-02 §授權判斷的順序 第 2、5、6 條、§兩層授權模型 第 2 條；規格 03-01 §誰看得到哪些任務 第 5 條、規格 03-03 §匯出 第 48、49 條、Q106、Scenario S415；規格 03-01 §已確認決議 Q26；術語表 §封存；PRD §權限矩陣 表下第 2 條；security-agent-rules S3、S10；clarification Q1、Q3；task-layer-authz clarification D1、D3。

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

#### Scenario: 封存任務下載匯出檔的例外不放行

- **WHEN** 任務 A 已封存，成員資格仍為啟用的專案負責人在「匯出資料」開著與關掉時，與同一個任務啟用中的審核員，各下載任務 A 的一筆匯出檔
- **THEN** 專案負責人依序得到 `409`、`code` 為 `"TASK_EXPORT_REVOKED"`，與 `403`、`code` 為 `"PERMISSION_DENIED"`；審核員得到和不存在的任務相同的 `404`；三次都沒有拿到檔案
