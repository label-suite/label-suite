# Spec Delta

## MODIFIED Requirements

### Requirement: 沒有會被切到的任務列表頁籤時那一格關掉就帶回儀表板

「檢視任務列表」那一格缺列或關掉、使用者沒有依規格 07-02 會被切到的任務列表頁籤時，從側欄、網址或其他頁面進入 SHALL 以取代歷史紀錄的方式回到 `/dashboard/dashboard`，頁首下方顯示一次「無權限檢視任務列表」（`No permission to view the task list`），這次新開的頁籤不留下；過程中 MUST NOT 顯示任何任務。只開著帶查詢條件的任務列表頁籤也算沒有。

來源：規格 03-01 §誰看得到哪些任務 第 7 條、§卡控機制、Q23、Q27、Q35；規格 07-02 §開啟頁籤與去重；規格 07-03 §返回操作的去處 第 3 條、07-03-S10；規格 03-02 §卡控機制 第 1 列；clarification Q2、D6；task-new-basics proposal（從新增任務被帶回的那一半）。

#### Scenario: 那一格關掉就進不來

- **WHEN** 權限設定把平台成員的 `task.list.view` 關掉，平台成員沒有開著任何任務列表頁籤，停在 `/dashboard/dashboard` 點側欄「任務管理」；另一次，系統管理員的那一格被關掉，他在網址列直接開 `/task-management/task-list`
- **THEN** 兩人都停在 `/dashboard/dashboard`，頁首之後、版面內容之前顯示一次「無權限檢視任務列表」
- **AND** 從點下去到回到儀表板，畫面上沒有出現任何任務名稱或筆數；工作頁籤列沒有任務列表頁籤
- **AND** 重新整理儀表板後那句說明不再出現，網址沒有 query string

#### Scenario: 那一格缺列也進不來

- **WHEN** 矩陣上沒有平台成員 × `task.list.view` 那一列，平台成員沒有開著任務列表頁籤，點側欄「任務管理」
- **THEN** 回到 `/dashboard/dashboard`，頁首下方顯示「無權限檢視任務列表」，沒有取得任何任務

#### Scenario: 英文介面被帶回儀表板的說明

- **WHEN** 介面是英文，平台成員的 `task.list.view` 被關掉，他點側欄 `Task Management`
- **THEN** 回到 `/dashboard/dashboard`，頁首下方顯示 `No permission to view the task list`

#### Scenario: 只開著帶條件的頁籤時點側欄被帶回儀表板

- **WHEN** 平台成員只開著一個網址為 `/task-management/task-list?status=draft` 的任務列表頁籤，現在停在「儀表板」頁籤；之後他的 `task.list.view` 被關掉，他點側欄「任務管理」
- **THEN** 他停在 `/dashboard/dashboard`，頁首下方顯示「無權限檢視任務列表」
- **AND** 工作頁籤列的頁籤數與點之前相同，那個帶 `status=draft` 的頁籤還在，沒有留下不帶條件的任務列表頁籤

#### Scenario: 資料集分析被擋下又失去檢視任務列表時只顯示一句

- **WHEN** 沒有任務角色的平台成員的 `task.list.view` 被關掉，沒有開著任務列表頁籤，他從側欄點「資料集分析」
- **THEN** 他停在 `/dashboard/dashboard`，頁首下方只顯示「無權限檢視任務列表」一則說明，沒有「資料集分析需要你在這個任務擔任專案負責人或審核員。」，也沒有顯示無權限或找不到的畫面

#### Scenario: 邊界：被權限矩陣帶回的那一頁也擋下他

- **WHEN** 平台成員的 `task.create` 與 `task.list.view` 都被關掉，他沒有開著任務列表頁籤，在網址列直接開 `/task-management/task-new`
- **THEN** 他停在 `/dashboard/dashboard`，頁首下方只顯示「無權限檢視任務列表」一則說明，沒有「無權限建立任務」，也沒有顯示無權限或找不到的畫面
- **AND** 工作頁籤列沒有新增任務頁籤，也沒有任務列表頁籤；過程中沒有顯示精靈的進度指示或表單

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
- **THEN** 網址變成 `/task-management/task-new`，畫面到達新增任務：顯示主標題「新增任務」與停在「基本資料」的四步進度指示

#### Scenario: 新增任務入口的權限回報

- **WHEN** 矩陣為初始狀態，平台成員送出 `GET /api/v1/task-list-access`；之後權限設定把平台成員的 `task.create` 關掉，他再送一次
- **THEN** 兩次都回 `200`、`Cache-Control: private, no-store`；`data` 依序恰好是 `{"canCreateTask": true}` 與 `{"canCreateTask": false}`

#### Scenario: 列表載入失敗時新增任務照實顯示

- **WHEN** 平台成員有建立任務的權限，`GET /api/v1/tasks` 回 `503`，`GET /api/v1/task-list-access` 回 `200`
- **THEN** 表格內顯示「任務列表載入失敗」，工具列最右端仍有「新增任務」
