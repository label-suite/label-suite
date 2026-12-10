# Spec Delta

## MODIFIED Requirements

### Requirement: 頂層分組依規格章節排序且健康檢查放最後

系統 SHALL 讓頂層 `tags` 陣列依各模組對應的規格章節排序，`health` 一律放最後；完整順序為 `account`（01）、`dashboard`（02）、`task`（03、04）、`dataset`（05）、`admin`（06）、`health`，尚未存在的模組不出現。陣列順序即 API 文件的分組顯示順序；匯出時 MUST 保留宣告順序，不因鍵名排序而改變。

來源：api-agent-rules A1；issue #765 §預期調整第 2 項（宣告順序即顯示順序）；clarification Q2、P1；ADR-003 D14（模組名）；task-list clarification D23（Scenario 補上已存在的 `dashboard`、`admin` 與本次的 `task`）。

#### Scenario: 頂層分組依規格章節排序

- **WHEN** 執行匯出指令後讀取 `backend/openapi.json` 的頂層 `tags`
- **THEN** 各筆 `name` 依序為 `account`、`dashboard`、`task`、`admin`、`health`
- **AND** `GET /api/v1/tasks`、`GET /api/v1/task-list-access`、`GET /api/v1/task-output-type-catalog` 與 `DELETE /api/v1/tasks/{taskId}` 四個操作的 `tags` 都恰好是 `["task"]`
