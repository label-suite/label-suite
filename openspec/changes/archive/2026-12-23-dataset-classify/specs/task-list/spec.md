# Spec Delta

<!--
只改步驟名稱、行為沒有變的 Requirement（審查可以略過）：
- 新增任務的入口依建立新任務那一格顯示
-->

## MODIFIED Requirements

### Requirement: 新增任務的入口依建立新任務那一格顯示

整頁 SHALL 只有工具列最右端一個「新增任務」，連到 `/task-management/task-new`；呼叫者系統角色的「建立新任務」（`task.create`）那一格不允許時整頁都不顯示它，空狀態的說明只留第一句。`GET /api/v1/task-list-access` 回 `200`、`private, no-store`，`data` 恰好是 `{"canCreateTask": <布林>}`；那一格關掉是 `false`、不是拒絕。它獨立於列表，列表載入失敗時按鈕照實顯示。

來源：規格 03-01 §頁面的內容 第 2、7 條、§新增任務 第 1～3 條、§空狀態與載入失敗 第 9 條、§卡控機制「建立新任務那一格對使用者的角色不允許」、Q32；api-contract §getTaskListAccess；clarification D7；task-new-basics proposal（到達新增任務）；位址依 `docs/prototype/navigation.mdx`。

#### Scenario: 尚無任務時只有一顆新增

- **WHEN** 平台成員有建立任務的權限、沒有參與任何任務，進入任務列表
- **THEN** 畫面上的「新增任務」恰好一顆，在工具列最右端；表格內是「尚無任務」與「你目前沒有任何任務。建立第一個任務以開始標記工作流程。」，沒有第二顆「新增任務」

#### Scenario: 沒有建立任務權限時不顯示新增

- **WHEN** 權限設定把平台成員的 `task.create` 關掉，他沒有參與任何任務，進入任務列表
- **THEN** 整頁沒有「新增任務」；表格內顯示「尚無任務」與「你目前沒有任何任務。」，沒有「建立第一個任務以開始標記工作流程。」
- **AND** 工具列其餘控制項的位置與那一格開著時相同

#### Scenario: 點新增任務

- **WHEN** 使用者在寬度 390px 的視窗、有建立任務的權限，點「新增任務」
- **THEN** 網址變成 `/task-management/task-new`，畫面到達新增任務：顯示主標題「新增任務」與停在「基本資料」的五個步驟進度指示

#### Scenario: 新增任務入口的權限回報

- **WHEN** 矩陣為初始狀態，平台成員送出 `GET /api/v1/task-list-access`；之後權限設定把平台成員的 `task.create` 關掉，他再送一次
- **THEN** 兩次都回 `200`、`Cache-Control: private, no-store`；`data` 依序恰好是 `{"canCreateTask": true}` 與 `{"canCreateTask": false}`

#### Scenario: 列表載入失敗時新增任務照實顯示

- **WHEN** 平台成員有建立任務的權限，`GET /api/v1/tasks` 回 `503`，`GET /api/v1/task-list-access` 回 `200`
- **THEN** 表格內顯示「任務列表載入失敗」，工具列最右端仍有「新增任務」
