# task-list Specification

## Purpose

任務列表 `/task-management/task-list` 與它的四個端點：誰進得來、看得到哪些任務，怎麼搜尋、篩選、分頁與前往任務詳情，怎麼把草稿任務移到封存，以及「檢視任務列表」「建立新任務」兩格被關掉時這一頁的行為。

## Requirements

### Requirement: 列表的範圍只由登入者的身分與有效成員資格決定

`GET /api/v1/tasks` SHALL 只回呼叫者看得到的任務：平台成員只含自己有效（`active`）參與的任務，系統管理員含全部，兩者都不含已封存的任務。成員資格被停用或移除就不算。網址與 API 上沒有任何參數能改變範圍；沒宣告的參數被忽略。系統管理員的畫面上沒有「我的任務／全平台任務」切換。

來源：規格 03-01 §誰看得到哪些任務 第 1～5、8、9 條、§卡控機制 第 1、2、18、21 列、§邊界情況「成員資格已經失效的人開這一頁」、Q10、Q18；PRD §權限矩陣「03 任務列表」；clarification D4。

#### Scenario: 平台成員只看到自己參與的任務

- **WHEN** 平台成員 A 在任務 T1 是有效的標記員、在 T2 是有效的審核員，平台上另有他沒有參與的 T3、T4，A 送出 `GET /api/v1/tasks`
- **THEN** 系統回覆 `200`，`data.items` 恰好是 T1 與 T2，`data.total` 是 `2`
- **AND** 回應 body 序列化後不含 T3、T4 的名稱或識別碼

#### Scenario: 系統管理員看到所有任務

- **WHEN** 平台上有未封存的 T1、T2、T3 與已封存的 T4，系統管理員在任何任務都沒有任務角色，送出 `GET /api/v1/tasks`
- **THEN** 系統回覆 `200`，`data.items` 恰好是 T1、T2、T3，`data.total` 是 `3`

#### Scenario: 系統管理員沒有檢視切換

- **WHEN** 系統管理員進入 `/task-management/task-list`，列表已載入
- **THEN** 畫面上沒有「我的任務」「全平台任務」或任何切換範圍的控制項

#### Scenario: 網址帶範圍參數不改變範圍

- **WHEN** 平台成員 A 只參與 T1、T2，他開 `/task-management/task-list?user=B&scope=all`，另以 API 直接送出 `GET /api/v1/tasks?userId=B&scope=all`
- **THEN** 列表只顯示 T1、T2；API 回覆 `200`，`data.items` 恰好是 T1、T2，不因那兩個參數回 `422`

#### Scenario: 成員資格失效後看不到那個任務

- **WHEN** 平台成員 A 原本是 T1 的標記員，那個成員資格已被移除；他另有一筆在 T2 被停用的成員資格，沒有其他任務；A 進入任務列表
- **THEN** 列表沒有 T1 也沒有 T2，表格內顯示「尚無任務」；`GET /api/v1/tasks` 的 `data.total` 是 `0`

#### Scenario: 封存後不再出現

- **WHEN** T1 已被移到封存，A 原本是 T1 的有效專案負責人，A 與系統管理員各自進入任務列表
- **THEN** 兩人的列表上都沒有 T1；兩人的 `GET /api/v1/tasks` 回應都不含 T1

### Requirement: 四個端點每一次呼叫都要過檢視任務列表那一格

`GET /api/v1/tasks`、`GET /api/v1/task-list-access`、`GET /api/v1/task-output-type-catalog` 與 `DELETE /api/v1/tasks/{taskId}` SHALL 在每一次呼叫都重新判定呼叫者系統角色的「檢視任務列表」（`task.list.view`）那一格；格缺列、關閉或矩陣版本列缺漏時回 `403 PERMISSION_DENIED`，不帶 `params`，系統管理員也不豁免，且先於參數驗證。沒有登入回 `401 AUTH_REQUIRED`。

來源：規格 03-01 §誰看得到哪些任務 第 6～8 條、§卡控機制「檢視任務列表那一格缺列或被關掉」「系統管理員在那一格被關掉之後要用全平台範圍」、Q20、Q23；規格 06-02 §授權判斷的順序 第 5 條；api-contract §共用契約、clarification P6。

#### Scenario: 那一格關掉時四個端點都被拒絕

- **WHEN** 權限設定把平台成員的 `task.list.view` 關掉，平台成員 A（T1 草稿的有效專案負責人）依序送出 `GET /api/v1/tasks`、`GET /api/v1/task-list-access`、`GET /api/v1/task-output-type-catalog` 與帶正確 CSRF 的 `DELETE /api/v1/tasks/{T1}`
- **THEN** 四次都回 `403`，`code` 是 `PERMISSION_DENIED`，`errors` 沒有 `params`
- **AND** T1 仍是草稿、未封存

#### Scenario: 那一格缺列時同樣被拒絕

- **WHEN** 矩陣上沒有平台成員 × `task.list.view` 那一列，平台成員送出 `GET /api/v1/tasks`
- **THEN** 系統回覆 `403 PERMISSION_DENIED`，回應不含任何任務

#### Scenario: 系統管理員的那一格關掉也被拒絕

- **WHEN** 權限設定把系統管理員（`super_admin`）的 `task.list.view` 關掉，系統管理員與 Seeder 管理員各送出 `GET /api/v1/tasks`
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，沒有取得任何任務

#### Scenario: 那一格關掉時無效參數也回 403

- **WHEN** 平台成員的 `task.list.view` 被關掉，平台成員送出 `GET /api/v1/tasks?limit=0&outputType=unknown` 與 `DELETE /api/v1/tasks/not-a-uuid`
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，不是 `422`

#### Scenario: 沒有登入時四個端點都回 401

- **WHEN** 沒有登入 cookie 的請求依序送到四個端點
- **THEN** 四次都回 `401`，`code` 是 `AUTH_REQUIRED`

#### Scenario: 格打開後下一個請求就通過

- **WHEN** 平台成員的 `task.list.view` 被關掉後又被打開，平台成員緊接著送出 `GET /api/v1/tasks`
- **THEN** 系統回覆 `200`，不需要重新登入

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

### Requirement: 已開著的任務列表頁籤在那一格關掉後換成無權限畫面

使用者切回會被切到的任務列表頁籤、點側欄切到它，或停在頁籤上繼續搜尋、篩選、換頁、改每頁筆數、重試或送出刪除時，若「檢視任務列表」那一格已缺列或關掉，畫面 SHALL 留在那個頁籤、不關閉頁籤、不回到儀表板，內容區換成無權限畫面；頁首、擋下說明、工具列、表格、分頁列與任何任務都 MUST NOT 顯示，送出的刪除 MUST NOT 封存任務。

來源：規格 03-01 §誰看得到哪些任務 第 10、11 條、§卡控機制、§邊界情況、Q27、Q33、Q35；規格 07-02 §權限或資料失效 第 1、5 條；規格 07-03 §無權限的畫面、§返回操作的去處 第 1 條；clarification D22。

#### Scenario: 切回失權的任務列表頁籤

- **WHEN** 平台成員開著一個沒有套用任何條件的任務列表頁籤，現在停在「儀表板」頁籤；之後他的 `task.list.view` 被關掉；一次他直接點那個任務列表頁籤，另一次他點側欄「任務管理」
- **THEN** 兩次都回到那個已開著的頁籤，沒有新開頁籤，網址不是 `/dashboard/dashboard`；頁籤沒有自動關閉
- **AND** 內容區只有標題「無法開啟任務列表」、說明「目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。」與「回儀表板」，畫面上沒有任何任務名稱、筆數、工具列或分頁列
- **AND** 點「回儀表板」後網址是 `/dashboard/dashboard`

#### Scenario: 之後切回帶條件的頁籤顯示無權限畫面

- **WHEN** 平台成員只開著一個網址為 `/task-management/task-list?status=draft` 的頁籤；他的 `task.list.view` 被關掉，他點側欄「任務管理」被帶回儀表板，接著點那個帶條件的頁籤
- **THEN** 切到那個頁籤，網址仍是 `/task-management/task-list?status=draft`；重查回來後內容區換成「無法開啟任務列表」的無權限畫面，看不到任何任務；頁籤沒有自動關閉

#### Scenario: 系統管理員的全平台範圍也要過那一格

- **WHEN** 系統管理員停在任務列表的頁籤上：前四次列表已載入、結果超過一頁，第四次另外已點某個草稿任務 T1 的「刪除」、確認視窗開著；第五次列表正顯示載入失敗與「重試」。之後他的 `task.list.view` 被關掉，他沒有切換頁籤，分別做：(1) 在搜尋框輸入一個關鍵字；(2) 改一個篩選器；(3) 點下一頁；(4) 在確認視窗點「刪除」；(5) 點「重試」
- **THEN** 五次都換成「無法開啟任務列表」的無權限畫面，不是載入失敗或空列表，第五次也不是再顯示一次載入失敗；畫面上沒有任何任務
- **AND** 第四次的確認視窗已關閉，T1 仍是草稿、未封存

#### Scenario: 英文介面的無權限畫面

- **WHEN** 介面是英文，平台成員已開著的任務列表頁籤在 `task.list.view` 被關掉後被切回
- **THEN** 內容區顯示標題 `Can't open the task list`、說明 `Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.` 與 `Back to Dashboard`

#### Scenario: 無權限畫面優先於資料集分析的說明

- **WHEN** 平台成員開著不帶條件的任務列表頁籤，停在「儀表板」頁籤；他的 `task.list.view` 被關掉後，他從側欄點「資料集分析」而被擋下、依規格 07-02 切到那個任務列表頁籤
- **THEN** 內容區是「無法開啟任務列表」的無權限畫面，畫面上沒有「資料集分析需要你在這個任務擔任專案負責人或審核員。」

#### Scenario: 那一格重新打開後切回恢復列表

- **WHEN** 平台成員的任務列表頁籤正顯示無權限畫面，他的 `task.list.view` 又被打開，他切到「儀表板」頁籤再切回
- **THEN** 內容區恢復成任務列表，網址上的查詢條件仍在

### Requirement: 列表回應只含允許的欄位且碰不到標準答案

`GET /api/v1/tasks` 成功時 SHALL 回 `200`、`Cache-Control: private, no-store`、`Vary: Accept-Language`，`data` 是分頁外層（`items`、`total`、`limit`、`offset`、`hasMore`、`totalPages`、`nextOffset`），每一列恰好是 `id`、`name`、`outputTypes`、`annotationStage`、`status`、`updatedAt`、`canDelete`、`canViewDetail`。各角色的欄位集合相同；回應 MUST NOT 含建立者、成員、封存人與時間、設定內容、標記結果、標準答案或測試集辨識資訊。

來源：規格 03-01 §任務列的欄位 補充條、§資料欄位、S68；`AGENTS.md` Hard Rule 6；api-contract §listTasks；clarification 第 10 面向。

#### Scenario: 列表的每一列恰好八個欄位

- **WHEN** 平台成員 A 是草稿任務 T1（名稱「情緒分類 2026 秋」、輸出類型依序 `single_label`、`free_text`）的有效專案負責人，送出 `GET /api/v1/tasks`
- **THEN** 系統回覆 `200`，`Cache-Control` 是 `private, no-store`，`Vary` 含 `Accept-Language`
- **AND** T1 那一列恰好是 `{"id": "<T1>", "name": "情緒分類 2026 秋", "outputTypes": ["single_label", "free_text"], "annotationStage": null, "status": "draft", "updatedAt": "<UTC 毫秒 Z 結尾>", "canDelete": true, "canViewDetail": true}`
- **AND** `data` 的鍵恰好是 `items`、`total`、`limit`、`offset`、`hasMore`、`totalPages`、`nextOffset`

#### Scenario: 這一頁看不到標記結果

- **WHEN** 平台成員 B 只是任務 T1 的有效標記員，T1 的設定與資料集版本含標準答案與測試集項目；B 送出 `GET /api/v1/tasks`，並在任務列表查看整頁與 T1 那一列
- **THEN** T1 那一列的鍵恰好是上述八個，`canDelete` 與 `canViewDetail` 都是 `false`
- **AND** 回應 body 序列化後不含 `answer`、`groundTruth`、`isTestItem`、`goldLabel`、`config`、`members`、`createdBy`、`archivedAt` 這些字串
- **AND** 畫面上只看得到名稱、輸出類型、標記階段、狀態與更新時間，沒有任何標記結果或標準答案

#### Scenario: 系統管理員與平台成員的欄位集合相同

- **WHEN** 系統管理員與平台成員 A 各自送出 `GET /api/v1/tasks`，兩人都看得到 T1
- **THEN** 兩份回應中 T1 那一列的鍵集合相同，都是八個

### Requirement: 每列以兩個布林描述呼叫者自己能不能刪除與看詳情

`canDelete` SHALL 為真當且僅當任務是草稿，而且呼叫者是系統管理員或該任務的有效專案負責人；它不看「刪除草稿任務」那一格。`canViewDetail` SHALL 為真當且僅當呼叫者在該任務有生效的任務角色，且至少一個角色的「檢視任務詳情」（`task.detail.view`）那一格開著、又在 PRD 上限內。讀成員身分或矩陣失敗時整個請求回錯誤外層，MUST NOT 回布林全為 `false` 的列表。

來源：規格 03-01 §刪除任務 第 1、2 條、§點任務進入任務詳情 第 3 條、§卡控機制「想靠看任務詳情或管理成員之類的其他權限取得刪除」、§邊界情況、Q6、Q15；PRD §權限矩陣「03 任務詳情」「03 刪除草稿任務」；規格 06-02 §五個已登錄、待啟用的鍵 第 3、4、9 條；clarification Q3、D3。

#### Scenario: 專案負責人與審核員的兩個布林

- **WHEN** 矩陣為初始狀態，平台成員 A 在草稿任務 T1 是有效專案負責人、在試標中任務 T2 是有效專案負責人、在草稿任務 T3 是有效審核員，A 送出 `GET /api/v1/tasks`
- **THEN** T1 是 `canDelete: true, canViewDetail: true`；T2 是 `canDelete: false, canViewDetail: true`；T3 是 `canDelete: false, canViewDetail: true`

#### Scenario: 標記員看不了詳情也不能刪

- **WHEN** 平台成員 B 只是草稿任務 T1 的有效標記員，系統管理員曾把標記員 × `task.detail.view` 存成開，B 送出 `GET /api/v1/tasks`
- **THEN** T1 是 `canDelete: false, canViewDetail: false`

#### Scenario: 沒有任務角色的系統管理員可以刪但看不了詳情

- **WHEN** 系統管理員在草稿任務 T1 與正式標記中任務 T2 都沒有任務角色，送出 `GET /api/v1/tasks`
- **THEN** T1 是 `canDelete: true, canViewDetail: false`；T2 是 `canDelete: false, canViewDetail: false`

#### Scenario: 檢視任務詳情那一格關掉時看不了詳情

- **WHEN** 權限設定把專案負責人 × `task.detail.view` 關掉，平台成員 A 只在 T1 是有效專案負責人，送出 `GET /api/v1/tasks`
- **THEN** 系統回覆 `200`，T1 仍在列表上，`canViewDetail` 是 `false`；整個列表沒有被拒絕

#### Scenario: 刪除不能由別的權限間接取得

- **WHEN** 平台成員 C 在草稿任務 T1 是有效審核員（看得了詳情），矩陣上「刪除草稿任務」那一格對審核員為開，C 進入任務列表
- **THEN** `GET /api/v1/tasks` 的 T1 是 `canDelete: false`；T1 那一列的操作欄不顯示「刪除」，只有「編輯」

#### Scenario: 讀矩陣失敗時列表回錯誤外層

- **WHEN** 平台成員送出 `GET /api/v1/tasks`，讀 `task.detail.view` 的格時資料庫連不上
- **THEN** 系統回覆 `500`，body 是錯誤外層：`success` 為 `false`、`code` 為 `INTERNAL_ERROR`、`data` 為 `null`，不含堆疊或內部識別碼
- **AND** 回應不是 `200`，也不是每一列 `canViewDetail` 都為 `false` 的列表

### Requirement: 任務列以六欄顯示且輸出類型逐項成為標籤

每一列 SHALL 依序顯示任務名稱、輸出類型、標記階段、狀態、更新時間、操作。輸出類型依任務設定的順序每一種一個唯讀標籤，標籤有看得見的名稱、在格內換行，整組讀作「輸出類型：〈名稱〉、〈名稱〉」。草稿的標記階段顯示「未建立清單」。更新時間只顯示到日（`YYYY-MM-DD`），依瀏覽器的時區換算。任務名稱只有一個，不隨介面語言改變。

來源：規格 03-01 §任務列的欄位 第 1～7 條、§資料欄位、§邊界情況「一個任務同時產出三種結果」「欄寬不夠放完所有標籤」、Q2、Q29、Q31、Q34。

#### Scenario: 輸出類型逐項顯示標籤

- **WHEN** 任務 T1 的輸出類型依序是 `entity_recognition`、`relation_identification`、`free_text`，介面是繁體中文
- **THEN** T1 的輸出類型欄依序顯示「實體辨識」「關係識別」「自由文字」三個標籤，沒有被合併成一個名字，也不是只顯示第一種

#### Scenario: 標籤在窄欄位換行

- **WHEN** T1 有三個輸出類型標籤，在寬度 390px 的視窗查看任務列表
- **THEN** 三個標籤在同一格內換行，每個標籤的文字完整、沒有重疊；`document.documentElement.scrollWidth` 不大於視窗寬度

#### Scenario: 標籤不只靠顏色表達

- **WHEN** 列表上有八種輸出類型各出現一次
- **THEN** 每個標籤都有可見的文字，內容是那個輸出類型的名稱

#### Scenario: 整組標籤可以當成清單讀出來

- **WHEN** T1 的輸出類型依序是 `entity_recognition`、`relation_identification`，介面是繁體中文
- **THEN** T1 的輸出類型那一格的可存取名稱是「輸出類型：實體辨識、關係識別」；英文介面是 `Output types: Entity Recognition, Relation Identification`

#### Scenario: 草稿任務的標記階段欄顯示未建立清單

- **WHEN** T1 是草稿、T2 是試標中、T3 是正式標記中，介面是繁體中文
- **THEN** 三列的標記階段欄依序是「未建立清單」「試標」「正式標記」；`GET /api/v1/tasks` 回的 `annotationStage` 依序是 `null`、`dry_run`、`official_run`

#### Scenario: 更新時間依瀏覽器時區只顯示到日

- **WHEN** T1 的 `updatedAt` 是 `2026-12-08T17:30:00.000Z`，瀏覽器時區是 `Asia/Taipei`，分別以繁體中文與英文查看
- **THEN** 兩種語言的更新時間欄都是 `2026-12-09`，沒有時分

#### Scenario: 切換語言後任務名稱不變

- **WHEN** T1 的名稱是「情緒分類 2026 秋」，使用者把介面從繁體中文切到英文
- **THEN** T1 的名稱欄仍是「情緒分類 2026 秋」，輸出類型標籤、標記階段與狀態徽章換成英文

### Requirement: 關鍵字逐欄比對名稱與三種分類欄位

`GET /api/v1/tasks` 的 `keyword` SHALL 去掉前後空白後不分大小寫、部分比對；任一欄命中即符合：任務名稱照存的值比對；狀態、標記階段（含草稿的「未建立清單」／`No List Yet`）、輸出類型各自比對內部的值與 `Accept-Language` 那一種語言的顯示文字。不跨欄接字，不比對更新時間、識別碼或另一種語言的顯示文字。只有空白等於沒有關鍵字；超過 200 字回 `422`。

來源：規格 03-01 §搜尋 第 1～6 條與補充條、§邊界情況「切換語言後再用新語言的字搜尋」「搜尋框裡只有空白」「關鍵字跨兩個欄位」、Q9、Q19、Q21、Q34；clarification D15、D16。

#### Scenario: 關鍵字部分符合

- **WHEN** 列表上有名稱為「情緒分類 2026 秋」與「Sentiment Round 3」的任務，以及名稱、分類欄位都不含這些字的 T3；使用者在搜尋框輸入「情緒」，之後改輸入 `SENTIMENT`
- **THEN** 第一次只顯示「情緒分類 2026 秋」；第二次只顯示「Sentiment Round 3」（不分大小寫）；兩次都沒有 T3

#### Scenario: 用畫面上的狀態文字搜尋

- **WHEN** 介面是繁體中文，T1、T2 的狀態是草稿，T3 是已完成且名稱不含「草稿」，使用者搜尋「草稿」
- **THEN** 結果含 T1、T2，不含 T3

#### Scenario: 切換語言後用新語言的字搜尋

- **WHEN** 使用者把介面切成英文，T1 的狀態是等待 IAA 確認，其他任務的名稱與分類欄位都不含 `awaiting`，他搜尋 `Awaiting`
- **THEN** 結果只有 T1；送出的 `GET /api/v1/tasks?keyword=Awaiting` 帶 `Accept-Language: en`

#### Scenario: 用未建立清單搜得到草稿任務

- **WHEN** 介面是繁體中文，T1 是草稿、T2 是試標中，名稱都不含「清單」，使用者搜尋「未建立清單」
- **THEN** 結果只有 T1

#### Scenario: 用狀態的內部值搜尋仍會命中

- **WHEN** 介面是繁體中文，T1 的狀態是等待 IAA 確認（內部的值 `waiting_iaa_confirmation`），其他任務的名稱與分類欄位都不含 `waiting`，使用者搜尋 `waiting_iaa`
- **THEN** 結果只有 T1；`GET /api/v1/tasks?keyword=waiting_iaa` 帶 `Accept-Language: zh-TW` 回覆的 `data.items` 恰好是 T1

#### Scenario: 用標記階段的內部值搜尋仍會命中

- **WHEN** 介面是繁體中文，T1 是已完成（狀態的內部的值 `completed`，標記階段的內部的值 `official_run`），T2 是試標中，名稱都不含 `official`，使用者搜尋 `official_run`
- **THEN** 結果只有 T1

#### Scenario: 用輸出類型的內部值搜尋仍會命中

- **WHEN** 介面是繁體中文，T1 的輸出類型含 `entity_recognition`，T2 只有 `single_label`，名稱都不含 `entity`，使用者搜尋 `entity_recog`
- **THEN** 結果只有 T1

#### Scenario: 搜尋只比對目前語言

- **WHEN** 介面是繁體中文，T1 的狀態是等待 IAA 確認（英文顯示文字 `Awaiting IAA Confirmation`，內部的值 `waiting_iaa_confirmation`）；`awaiting` 這個字不出現在任何任務名稱、任何分類欄位的中文顯示文字或任何內部的值裡；使用者搜尋 `Awaiting`
- **THEN** T1 不在結果裡；表格內顯示「找不到符合條件的任務」

#### Scenario: 搜尋不比對更新時間

- **WHEN** T1 的更新時間顯示為 `2026-12-09`，任務名稱與分類欄位都不含 `2026-12-09`，使用者搜尋 `2026-12-09`
- **THEN** T1 不在結果裡

#### Scenario: 搜尋不跨欄湊字

- **WHEN** T1 的名稱是「情緒分類」，輸出類型只有單一標籤，介面是繁體中文，使用者搜尋「情緒分類 單一標籤」
- **THEN** T1 不在結果裡

#### Scenario: 關鍵字太長時被拒絕

- **WHEN** 平台成員送出 `GET /api/v1/tasks`，`keyword` 去掉前後空白後是 201 個字
- **THEN** 系統回覆 `422 VALIDATION_FAILED`，`errors` 指出 `keyword`；畫面上的搜尋框最多只能輸入 200 個字

### Requirement: 三個篩選器依任務設定篩選

輸出類型、標記階段、狀態 SHALL 各是一顆單選的篩選按鈕：沒選時寫欄位名稱，選了寫那個值並多一顆只清掉它的 ×，沒有「全部…」的選項。選了就套用、收合並回到第一頁。輸出類型依名單順序列出名單上的每一種（目前 8 種），選一種時含該輸出類型的任務都符合，不論它還有哪些其他輸出類型；標記階段只有試標、正式標記；狀態有五個。條件之間取交集。API 收到不在名單的 `outputType`、不在列舉的 `annotationStage` 或 `status` 回 `422`。

來源：規格 03-01 §輸出類型篩選、§標記階段篩選、§狀態篩選、§邊界情況「一個任務同時產出三種結果」、§篩選按鈕 第 1～9 條、Q2、Q4、Q11、Q37；`AGENTS.md` Hard Rule 5；clarification D2。

#### Scenario: 選一種輸出類型

- **WHEN** T1 的輸出類型是 `single_label`、`entity_recognition`、`free_text`，T2 只有 `multi_label`，使用者在輸出類型篩選器選「實體辨識」
- **THEN** 結果含 T1、不含 T2；T1 那一列仍顯示三個標籤

#### Scenario: 複合任務出現在多個篩選結果

- **WHEN** T1 同時有 `single_label`、`entity_recognition`、`free_text`；使用者已用「單一標籤」與「實體辨識」各篩選過一次，兩次都看得到 T1，接著改選「自由文字」
- **THEN** 仍然看得到 T1，而且只出現一次

#### Scenario: 輸出類型篩選器的選項來自名單

- **WHEN** 介面是繁體中文，使用者展開輸出類型篩選器
- **THEN** 選項依序是「單一標籤」「多標籤」「單維度」「多維度」「序列標註」「實體辨識」「關係識別」「自由文字」

#### Scenario: 標記階段篩選只有兩個選項

- **WHEN** 使用者展開標記階段篩選器
- **THEN** 選項只有「試標」「正式標記」，沒有「全部標記階段」，也沒有「未建立清單」

#### Scenario: 狀態篩選列出五個狀態

- **WHEN** 使用者展開狀態篩選器
- **THEN** 選項依序是「草稿」「試標中」「等待 IAA 確認」「正式標記中」「已完成」

#### Scenario: 標記階段與狀態同時篩選取交集

- **WHEN** 使用者選標記階段「試標」與狀態「正式標記中」
- **THEN** 表格內顯示「找不到符合條件的任務」；`GET /api/v1/tasks?annotationStage=dry_run&status=official_run_in_progress` 回 `200`、`data.total` 是 `0`

#### Scenario: API 拒絕不在名單的篩選值

- **WHEN** 平台成員送出 `GET /api/v1/tasks?outputType=sentiment`，另一次送出 `GET /api/v1/tasks?annotationStage=no_list_yet`，第三次送出 `GET /api/v1/tasks?status=archived`
- **THEN** 三次都回 `422 VALIDATION_FAILED`，`errors` 分別指出 `outputType`、`annotationStage`、`status`

#### Scenario: 篩選按鈕沒選時顯示欄位名稱

- **WHEN** 使用者剛進入任務列表，沒有套用篩選；介面分別是中文與英文
- **THEN** 三顆篩選按鈕由左至右，中文是「輸出類型」「標記階段」「狀態」，英文是 `Output Types`、`Annotation Stage`、`Status`；都沒有 ×，畫面上沒有「全部輸出類型」「全部標記階段」「全部狀態」

#### Scenario: 選了就套用並顯示值

- **WHEN** 使用者在第三頁展開「狀態」的選單，點「試標中」
- **THEN** 選單收合，列表只剩試標中的任務並回到第一頁；按鈕顯示「試標中」與一顆 ×，焦點在這顆按鈕上

#### Scenario: 只清掉一個條件

- **WHEN** 使用者已套用關鍵字與三個篩選，按「狀態」那顆按鈕的 ×
- **THEN** 按鈕回到「狀態」，焦點在它上面；關鍵字與另外兩個篩選不變，列表回到第一頁

#### Scenario: 只用鍵盤操作篩選選單

- **WHEN** 「狀態」還沒選，選單以鍵盤展開，焦點在第一個選項「草稿」；使用者按下表的一個鍵
- **THEN** 結果如下表

| 鍵      | 選單 | 套用的條件 | 焦點             |
| :------ | :--- | :--------- | :--------------- |
| 向下鍵  | 開著 | 沒有       | 「試標中」       |
| `Enter` | 收合 | 「草稿」   | 「狀態」那顆按鈕 |
| `Esc`   | 收合 | 沒有       | 「狀態」那顆按鈕 |
| `Tab`   | 收合 | 沒有       | 離開選單         |

#### Scenario: 聽得到篩選按鈕的欄位與值

- **WHEN** 狀態選了試標中，標記階段沒選；使用者只聽文字，走過這兩顆按鈕與 ×
- **THEN** 中文依序是「標記階段」「狀態：試標中」「清除狀態篩選」，英文依序是 `Annotation Stage`、`Status: Dry Run in Progress`、`Clear Status filter`

#### Scenario: 輸出類型的名單還沒回來

- **WHEN** 使用者開 `/task-management/task-list?output_type=single_label`，名單要 2 秒才回來
- **THEN** 回來之前「輸出類型」那顆按鈕寫「輸出類型」、有 ×、按了不展開，畫面上沒有 `single_label` 這串字；回來之後寫「單一標籤」

### Requirement: 有條件時才出現清除篩選

關鍵字（去掉空白後）或任一個篩選器有值時，工具列 SHALL 顯示「清除篩選」；沒有任何條件時不顯示。排序與每頁筆數不是條件，不影響它。點「清除篩選」或空結果裡的「清除所有篩選」，關鍵字與三個篩選器都清空並回到第一頁，排序與每頁筆數不變。

來源：規格 03-01 §清除篩選 第 1～4 條、§表頭排序 第 5 條、§搜尋 第 5 條、§邊界情況「搜尋框裡只有空白」、Q30。

#### Scenario: 沒有條件時不顯示清除

- **WHEN** 使用者剛進入任務列表，沒有套用篩選，在搜尋框只打了三個空白
- **THEN** 工具列上沒有「清除篩選」，網址沒有 `keyword`，列表和沒有輸入關鍵字時相同

#### Scenario: 有條件時才出現清除

- **WHEN** 使用者剛進入任務列表，在搜尋框輸入「情緒」
- **THEN** 工具列上出現「清除篩選」

#### Scenario: 清除所有篩選

- **WHEN** 使用者已輸入關鍵字、選了三個篩選器，正在第二頁，點「清除篩選」
- **THEN** 搜尋框是空的，三顆篩選按鈕都回到欄位名稱，列表是第一頁的完整列表，網址只剩 `/task-management/task-list`，「清除篩選」消失

#### Scenario: 從空結果一鍵清除

- **WHEN** 畫面正顯示「找不到符合條件的任務」，使用者點表格內的「清除所有篩選」
- **THEN** 回到沒有任何條件的第一頁列表

#### Scenario: 清除篩選不改變排序

- **WHEN** 使用者已套用狀態篩選，並依任務名稱由大到小排序，點「清除篩選」
- **THEN** 篩選清掉，仍依任務名稱由大到小，網址是 `/task-management/task-list?sort=task_name.desc`；焦點在搜尋框

#### Scenario: 只換排序不算有條件

- **WHEN** 使用者以 `/task-management/task-list?sort=task_name.asc` 進入；分兩種：(1) 他看得到幾個任務；(2) 他沒有任何任務
- **THEN** (1) 依任務名稱由小到大，沒有「清除篩選」；(2) 顯示「尚無任務」，不是「找不到符合條件的任務」

### Requirement: 依更新時間由新到舊分頁

列表預設 SHALL 依更新時間由新到舊；使用者可以改依任務名稱或更新時間、兩個方向排序，其他欄不能排。先後照 `list-sorting`，和介面語言無關。排序值相同時依序看更新時間（新到舊）、任務名稱、輸出類型、標記階段、狀態、有沒有「刪除」，方向固定；看得到的內容全部相同才由任務識別碼決定。看不到的任務 MUST NOT 影響順序與總數。

每頁預設 20 筆，可改 50 或 100。分頁列顯示「共 N 筆 · 第 X / Y 頁」、每頁筆數、上一頁、以目前頁為中心最多五個頁碼與下一頁。換頁保留條件；改關鍵字、篩選、排序或每頁筆數回到第一頁；換頁、改條件與換排序時保留目前的列直到新結果回來。API 的 `offset` 大於等於 `total` 時回 `200` 與空 `items`；`sort` 不是 `task_name.asc`、`task_name.desc`、`updated_at.asc`、`updated_at.desc` 之一時回 `422`。

來源：規格 03-01 §排序與分頁 第 1～7 條、§表頭排序 第 1～9 條、§卡控機制「關鍵字或篩選改變」「每頁筆數改變」、§邊界情況「第二頁看到一半改了篩選」「結果只有一頁」、§空狀態與載入失敗 第 8 條、Q9、Q12、Q30、Q31、Q38、Q39；api-agent-rules A3；clarification D14。

#### Scenario: 預設依更新時間由新到舊

- **WHEN** T1、T2、T3 的更新時間依序是 2026-12-01、2026-12-09、2026-12-05，使用者進入任務列表
- **THEN** 列由上而下是 T2、T3、T1，更新時間欄依序是 `2026-12-09`、`2026-12-05`、`2026-12-01`

#### Scenario: 換頁保留篩選條件

- **WHEN** 使用者已選狀態「草稿」且結果有 30 筆，點下一頁
- **THEN** 第二頁回來之前表格仍是第一頁的 20 列，沒有換成骨架列；之後顯示第二頁的 10 列，狀態篩選仍是「草稿」，網址含 `status=draft&page=2`

#### Scenario: 套用篩選後回到第一頁

- **WHEN** 使用者正在第三頁，選了狀態「試標中」
- **THEN** 列表顯示第一頁且只有試標中的任務，網址沒有 `page`

#### Scenario: 改每頁筆數回到第一頁

- **WHEN** 使用者正在第三頁、每頁 20 筆，改成每頁 50 筆
- **THEN** 回到第一頁，一頁顯示至多 50 筆，每頁筆數顯示「50 筆/頁」，網址含 `limit=50` 而沒有 `page`

#### Scenario: 點頁碼直接跳頁

- **WHEN** 查詢結果共 90 筆、每頁 20 筆，使用者在第一頁點頁碼「3」
- **THEN** 顯示第三頁，篩選條件保留，分頁資訊是「共 90 筆 · 第 3 / 5 頁」；送出的請求是 `limit=20&offset=40`

#### Scenario: 第一頁的上一頁不能點

- **WHEN** 使用者在第一頁，結果超過一頁
- **THEN** 「上一頁」是停用的，「下一頁」可以點

#### Scenario: 最後一頁的下一頁不能點

- **WHEN** 使用者在最後一頁，結果超過一頁
- **THEN** 「下一頁」是停用的，「上一頁」可以點

#### Scenario: 只有一頁時兩邊都不能點

- **WHEN** 查詢結果有 7 筆、每頁 20 筆
- **THEN** 「上一頁」「下一頁」都是停用的，頁碼只有「1」

#### Scenario: 分頁外層的欄位

- **WHEN** 平台成員看得到 45 個任務，送出 `GET /api/v1/tasks?limit=20&offset=20`
- **THEN** `data` 是 `items` 20 筆、`total: 45`、`limit: 20`、`offset: 20`、`hasMore: true`、`totalPages: 3`、`nextOffset: 40`

#### Scenario: 偏移量超出時回空頁

- **WHEN** 平台成員看得到 5 個任務，送出 `GET /api/v1/tasks?limit=20&offset=40`
- **THEN** 系統回覆 `200`，`items` 是空陣列，`total: 5`，`hasMore: false`，`nextOffset: null`

#### Scenario: 每頁筆數超出範圍被拒絕

- **WHEN** 平台成員送出 `GET /api/v1/tasks?limit=101`，另一次送出 `GET /api/v1/tasks?offset=-1`
- **THEN** 兩次都回 `422 VALIDATION_FAILED`

#### Scenario: 點表頭換排序

- **WHEN** 使用者在第三頁，已套用關鍵字與一個篩選、每頁 50 筆，點下表的表頭一次
- **THEN** 順序如下表；四種都回到第一頁，關鍵字、篩選與每頁 50 筆不變，新的結果回來之前保留目前的列

| 目前的排序             | 點的表頭     | 之後             |
| :--------------------- | :----------- | :--------------- |
| 更新時間新到舊（預設） | 「任務名稱」 | 任務名稱由小到大 |
| 更新時間新到舊（預設） | 「更新時間」 | 更新時間舊到新   |
| 任務名稱由小到大       | 「任務名稱」 | 任務名稱由大到小 |
| 任務名稱由小到大       | 「更新時間」 | 更新時間新到舊   |

#### Scenario: 不能排序的欄位沒有箭頭

- **WHEN** 使用者查看任務列表的表頭
- **THEN** 只有「任務名稱」與「更新時間」有箭頭、可以點；輸出類型、標記階段、狀態與操作只有文字

#### Scenario: 任務名稱依數字、英文、筆劃排序

- **WHEN** 使用者看得到七個任務，名稱是「陳」「beta」「丁」「2026」「林」「Alpha」「王」，介面分別是中文與英文，點「任務名稱」表頭
- **THEN** 兩種語言的順序都是 2026、Alpha、beta、丁、王、林、陳；再點一次，順序正好相反

#### Scenario: 同名的任務換頁不重複也不漏掉

- **WHEN** 使用者看得到 25 個同名的任務，其他看得到的內容也完全相同，每頁 20 筆，依任務名稱排序；他從第一頁換到第二頁，資料沒有變
- **THEN** 第二頁是另外 5 個任務，沒有一個在第一頁出現過

#### Scenario: 排序值相同時依看得到的內容

- **WHEN** 兩個任務看得到的內容只有下表的一項不同，其他都相同；把兩者的識別碼先後對調再查一次
- **THEN** 兩次的先後相同，依下表；選的排序是另一個方向時，這幾項的方向也不變

| 只有哪一項不同 | 依哪一欄排序 | 在前面的                                       |
| :------------- | :----------- | :--------------------------------------------- |
| 更新時間       | 任務名稱     | 較新的                                         |
| 任務名稱       | 更新時間     | 較小的                                         |
| 輸出類型       | 兩欄都是     | 每次都是同一個，和介面語言無關                 |
| 標記階段、狀態 | 兩欄都是     | 試標先於正式標記，草稿最後；同階段依狀態的先後 |
| 有沒有「刪除」 | 兩欄都是     | 有「刪除」的                                   |
| 名稱的大小寫   | 兩欄都是     | 每次都是同一個                                 |

#### Scenario: 看不到的任務不影響排序與總數

- **WHEN** 平台成員參與三個任務，以四種 `sort` 各查一次；之後別人建立了他沒有參與的任務，名稱與更新時間排在他的任務之前、之間與之後，他再各查一次
- **THEN** 每一種 `sort` 前後兩次的 `items` 與 `total` 完全相同，`total` 是 `3`，回應裡沒有那些任務的名稱或識別碼

#### Scenario: 名單以外的排序被拒絕

- **WHEN** 平台成員分別送出 `GET /api/v1/tasks?sort=status.asc`、`?sort=task_name`、`?sort=TASK_NAME.ASC` 與 `?sort=`
- **THEN** 四次都回 `422 VALIDATION_FAILED`，`errors` 只有一項，`location` 是 `query`、`field` 是 `sort`

#### Scenario: 沒有權限時先回 403

- **WHEN** 「檢視任務列表」那一格關掉的平台成員送出 `GET /api/v1/tasks?sort=status.asc`；另一次沒有登入送出同一個請求
- **THEN** 分別回 `403 PERMISSION_DENIED` 與 `401 AUTH_REQUIRED`，都不說 `sort` 無效

#### Scenario: 標記員換排序也拿不到答案

- **WHEN** 任務有標準答案與測試集，標記員以四種 `sort` 各查一次 `GET /api/v1/tasks`
- **THEN** 每一列都只有 `id`、`name`、`outputTypes`、`annotationStage`、`status`、`updatedAt`、`canDelete`、`canViewDetail` 八個欄位，沒有標準答案、測試集標記或標記結果；只改了標準答案或測試集的範圍、看得到的內容都沒變時，順序也不變

#### Scenario: 手機用排序按鈕

- **WHEN** 使用者在手機，目前是預設排序，展開排序按鈕；介面分別是中文與英文
- **THEN** 按鈕中文是「更新時間：新到舊」，英文是 `Updated: newest first`；只聽文字時是「排序，更新時間：新到舊」與 `Sort, Updated: newest first`
- **AND** 選項由上而下，中文是「任務名稱：筆劃少到多」「任務名稱：筆劃多到少」「更新時間：新到舊」「更新時間：舊到新」，英文是 `Task Name: fewest strokes first`、`Task Name: most strokes first`、`Updated: newest first`、`Updated: oldest first`；目前那一個有打勾

#### Scenario: 手機選了排序就套用

- **WHEN** 使用者在手機的第二頁，排序按鈕已展開，點「任務名稱：筆劃少到多」
- **THEN** 選單收合，按鈕顯示「任務名稱：筆劃少到多」，列表依它排序並回到第一頁

#### Scenario: 聽得到目前的排序

- **WHEN** 目前依別的方式排序，使用者只聽文字，從排序的選單選下表的一種
- **THEN** 聽到下表那一句，只有一次；那一欄的表頭說出目前是由小到大還是由大到小，其他表頭不說

| 選的                 | 中文                         | English                                     |
| :------------------- | :--------------------------- | :------------------------------------------ |
| 任務名稱：筆劃少到多 | 已依任務名稱排序：筆劃少到多 | `Sorted by Task Name: fewest strokes first` |
| 任務名稱：筆劃多到少 | 已依任務名稱排序：筆劃多到少 | `Sorted by Task Name: most strokes first`   |
| 更新時間：新到舊     | 已依更新時間排序：新到舊     | `Sorted by Updated: newest first`           |
| 更新時間：舊到新     | 已依更新時間排序：舊到新     | `Sorted by Updated: oldest first`           |

### Requirement: 查詢條件寫進網址且不留瀏覽紀錄

關鍵字、三個篩選、排序、每頁筆數與頁次 SHALL 以 `keyword`、`output_type`、`run_stage`、`status`、`sort`、`limit`、`page` 寫進網址，預設值不寫；重新整理、分享或切回頁籤都還原。網址上的無效值忽略、改用預設，並以取代歷史紀錄的方式整理網址，頁面不報錯；網址帶進來的頁次超出結果時以第一頁載入。改條件、換排序與換頁都以取代的方式寫網址。

來源：規格 03-01 §查詢條件保留在網址 第 1～6 條、§表頭排序 第 6 條、§卡控機制「網址上的每頁筆數不在 20、50、100 之內」「網址上的頁次或篩選值無效」、Q13、Q30、Q38；規格 07-02 §切換頁籤與狀態還原 第 7 條；clarification D8、P1、D11。

#### Scenario: 重新整理還原查詢條件

- **WHEN** 使用者輸入關鍵字「情緒」並選了狀態「草稿」與輸出類型「單一標籤」，網址是 `/task-management/task-list?keyword=情緒&output_type=single_label&status=draft`（參數已編碼），他重新整理頁面
- **THEN** 搜尋框是「情緒」，兩顆篩選按鈕維持原值，結果與重新整理前相同

#### Scenario: 網址上的每頁筆數無效

- **WHEN** 使用者開 `/task-management/task-list?limit=30`
- **THEN** 以每頁 20 筆載入，網址以取代的方式變成 `/task-management/task-list`，頁面沒有錯誤訊息

#### Scenario: 網址上的篩選值無效

- **WHEN** 使用者開 `/task-management/task-list?status=archived&output_type=sentiment`
- **THEN** 狀態與輸出類型的按鈕都寫欄位名稱，網址變成 `/task-management/task-list`，送出的 `GET /api/v1/tasks` 不帶 `status` 與 `outputType`，頁面沒有錯誤訊息

#### Scenario: 網址上的頁次無效

- **WHEN** 結果只有 2 頁，使用者分別開 `/task-management/task-list?page=9` 與 `/task-management/task-list?page=abc`
- **THEN** 兩次都以第一頁載入，分頁資訊是「第 1 / 2 頁」，網址上沒有 `page`，頁面沒有錯誤訊息

#### Scenario: 篩選與換頁不留瀏覽紀錄

- **WHEN** 使用者從儀表板進入任務列表，先後選了兩個篩選、換了一次排序，又換到第二頁，接著按瀏覽器的上一頁
- **THEN** 仍在同一個任務列表頁籤，沒有退回前一個篩選條件、前一個排序或第一頁；網址保留最後的篩選、排序與頁次

#### Scenario: 上一頁只在同一個頁籤內移動（列表端）

- **WHEN** 使用者開著「儀表板」與一個任務列表頁籤，在任務列表頁籤裡改了篩選與頁次，接著按瀏覽器的上一頁
- **THEN** 作用中的頁籤沒有跳到別的頁籤，工作頁籤列的頁籤數不變

#### Scenario: 重新整理還原排序

- **WHEN** 使用者依任務名稱由大到小排序，網址是 `/task-management/task-list?sort=task_name.desc`，他重新整理頁面
- **THEN** 仍依任務名稱由大到小，網址不變

#### Scenario: 網址上的排序無效

- **WHEN** 使用者分別以 `?sort=owner.asc`（沒有這個欄位）、`?sort=status.asc`（不能排序）、`?sort=task_name.up`（方向不對）進入任務列表
- **THEN** 三種都依更新時間新到舊載入，網址以取代的方式變成 `/task-management/task-list`，送出的 `GET /api/v1/tasks` 都不帶 `sort`，頁面沒有錯誤訊息

### Requirement: 切換語言時整頁換字且保留條件

切換語言 SHALL 讓欄位標題、篩選按鈕與選項、排序的字、按鈕、空狀態與錯誤的文字、輸出類型標籤、各區的可存取名稱與瀏覽器標題都換成規格 03-01 Q31、§篩選按鈕 第 9 條與 §表頭排序 第 8、9 條的另一種寫法；已套用的關鍵字、篩選與排序保留，依新語言重新比對；目前頁超出新結果的頁數時停在新結果的最後一頁。

來源：規格 03-01 §語言切換 第 1、2 條、§邊界情況「切換語言時停在後面的頁次」、Q25、Q31、Q37、Q38；規格 07-01 §語言切換；clarification P1。

#### Scenario: 切換語言整頁即時更新

- **WHEN** 介面是繁體中文，使用者停在任務列表點側欄的語言切換
- **THEN** 欄位標題依序是 `Task Name`、`Output Types`、`Annotation Stage`、`Status`、`Updated`、`Actions`；主標題是 `Task List`、副標題是 `View and manage all annotation tasks`；三顆篩選按鈕是 `Output Types`、`Annotation Stage`、`Status`；手機的排序按鈕是 `Updated: newest first`
- **AND** 搜尋框的可存取名稱是 `Search by task name, output type, annotation stage or status`，工具列是 `Task search and filters`，表格是 `Task list`，兩顆箭頭是 `Previous page`、`Next page`
- **AND** 瀏覽器標題是「Label Suite — Task List」

#### Scenario: 切換語言不清掉篩選

- **WHEN** 使用者在第三頁，已輸入關鍵字 `草稿` 、選了輸出類型「單一標籤」並依任務名稱由小到大排序，切換到英文後新結果只有 2 頁
- **THEN** 搜尋框仍是 `草稿`，輸出類型的按鈕是 `Single Label`，仍依任務名稱由小到大；列表依英文重新比對，停在第 2 頁，分頁資訊是 `… · Page 2 / 2`，網址的 `page` 是 `2`、`sort` 是 `task_name.asc`

### Requirement: 點任務列或編輯依 canViewDetail 前往或停留

點任務列、任務名稱連結或「編輯」時，該列 `canViewDetail` 為真 SHALL 先在右下角顯示提示「前往任務詳情…」（約 5 秒自動消失）再前往 `/task-management/task-detail?task_id=<taskId>`，只帶任務識別碼；為假時停在本頁，顯示錯誤通知「無權限檢視任務詳情」（不自動消失），不跳頁、不送請求。按住 Ctrl、⌘ 或中鍵點連結時交給瀏覽器開新分頁、不顯示提示。

來源：規格 03-01 §點任務進入任務詳情 第 1～4 條與補充條、§卡控機制「使用者點的任務他看不了詳情」、§邊界情況、Q17、Q28；規格 07-02 §開啟頁籤與去重 第 5 條；clarification Q3、D7（到達端移交 #763）；位址依 `docs/prototype/navigation.mdx` §Outgoing。

#### Scenario: 點任務列進入任務詳情

- **WHEN** 平台成員 A 是 T1 的有效專案負責人（`canViewDetail: true`），他點 T1 那一列的空白處
- **THEN** 右下角先顯示提示「前往任務詳情…」，接著網址變成 `/task-management/task-detail?task_id=<T1>`；那則提示 5 秒後自動消失，不必手動關掉
- **AND** 那個網址只有 `task_id` 一個參數，不含輸出類型（本單驗位址；到達任務詳情移交 #763）

#### Scenario: 點編輯進入任務詳情

- **WHEN** 同上，A 點 T1 那一列的「編輯」
- **THEN** 網址變成 `/task-management/task-detail?task_id=<T1>`，與點那一列時相同（本單驗位址；到達移交 #763）

#### Scenario: 沒有權限時停在列表

- **WHEN** 系統管理員在 T1 沒有任務角色（`canViewDetail: false`），他點 T1 那一列；另一次，平台成員 B 只是 T2 的標記員，點 T2 的「編輯」
- **THEN** 兩次都停在 `/task-management/task-list`，網址與條件不變，右下角顯示錯誤通知「無權限檢視任務詳情」，它不自動消失、有關閉鈕
- **AND** 沒有顯示「前往任務詳情…」

#### Scenario: 從詳情被退回也要有說明

- **WHEN** 任務列表以帶一次性 router state `taskDetailDenied` 的導覽被開啟（任務詳情退回的那一端由 #763 實作）
- **THEN** 右下角顯示錯誤通知「無權限檢視任務詳情」，只出現一次；重新整理後不再出現，網址不含任何與退回相關的參數

#### Scenario: 修飾鍵點擊交給瀏覽器

- **WHEN** T1 的 `canViewDetail` 為真，使用者按住 Ctrl（macOS 為 ⌘）點 T1 的名稱連結，另一次用中鍵點「編輯」
- **THEN** 瀏覽器另開新分頁到 `/task-management/task-detail?task_id=<T1>`，目前頁面停在任務列表，沒有顯示「前往任務詳情…」，工作頁籤列沒有變化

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

### Requirement: 輸出類型名單由後端設定提供

`GET /api/v1/task-output-type-catalog` SHALL 回 `200`、`private, no-store`、`Vary: Accept-Language`，`data.outputTypes` 依設定的順序列出每一種輸出類型的 `key`、依 `Accept-Language` 的 `name` 與標籤分組 `group`，不含任何任務資料。名單、順序與名稱只來自後端設定；新增一種輸出類型不需要改程式。畫面上的輸出類型名稱只取自這份名單。

來源：規格 03-01 §輸出類型篩選 第 2 條與補充條、Q4、Q31、SC-013；`AGENTS.md` Hard Rule 5；clarification D2、P4；api-contract §getTaskOutputTypeCatalog。

#### Scenario: 中文名單

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 送出 `GET /api/v1/task-output-type-catalog`
- **THEN** 系統回覆 `200`，`data.outputTypes` 的 `key` 依序是 `single_label`、`multi_label`、`single_dimension`、`multi_dimension`、`sequence_tagging`、`entity_recognition`、`relation_identification`、`free_text`，`name` 依序是「單一標籤」「多標籤」「單維度」「多維度」「序列標註」「實體辨識」「關係識別」「自由文字」，每一筆恰好有 `key`、`name`、`group` 三個鍵

#### Scenario: 英文名單

- **WHEN** 平台成員以 `Accept-Language: en` 送出同一個請求
- **THEN** `name` 依序是 `Single Label`、`Multi-Label`、`Single Dimension`、`Multi-Dimension`、`Sequence Tagging`、`Entity Recognition`、`Relation Identification`、`Free Text`

#### Scenario: 名單隨設定改變而不改程式

- **WHEN** 測試以一份只有三種輸出類型、順序不同的設定啟動後端，送出 `GET /api/v1/task-output-type-catalog`
- **THEN** 回應恰好是那三種、依設定的順序；`GET /api/v1/tasks?outputType=<不在那份設定的 key>` 回 `422`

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

### Requirement: 刪除依固定順序回報被擋下的原因

`DELETE /api/v1/tasks/{taskId}` 通過「檢視任務列表」那一格後 SHALL 依序判定，前面的先成立就回：`taskId` 不是 UUID 回 `422`；任務不存在或已封存回 `404 NOT_FOUND`；非系統管理員且在該任務沒有任何有效角色回 `404 NOT_FOUND`（與不存在同一個回應）；非系統管理員且不是有效專案負責人回 `403 TASK_DELETE_FORBIDDEN`；不是草稿回 `409 TASK_NOT_DRAFT`。被擋下時任務完全不變，錯誤訊息不含任務名稱或角色。

來源：規格 03-01 §刪除任務 第 6、7 條、§卡控機制「任務不是草稿」「使用者不是該任務的專案負責人」、S61、S75、Q30；`openspec/config.yaml` rules.api-contract（看不到的資源回 404）；clarification D13、P6；api-contract §deleteTask 錯誤表。

#### Scenario: 不是專案負責人時被擋下

- **WHEN** 平台成員 C 是草稿任務 T1 的有效審核員，送出 `DELETE /api/v1/tasks/{T1}`
- **THEN** 系統回覆 `403`，`code` 是 `TASK_DELETE_FORBIDDEN`；T1 仍是未封存的草稿

#### Scenario: 失去專案負責人又不是草稿時先回無權限

- **WHEN** 平台成員 A 原本是草稿任務 T1 的專案負責人，現在只剩有效審核員角色，T1 也已被推進到試標中，A 送出 `DELETE /api/v1/tasks/{T1}`
- **THEN** 系統回覆 `403 TASK_DELETE_FORBIDDEN`，不是 `409`；T1 仍在試標中、未封存

#### Scenario: 沒有任何有效角色時回找不到

- **WHEN** 平台成員 A 在草稿任務 T1 的成員資格剛被移除，他送出 `DELETE /api/v1/tasks/{T1}`；另一次送出 `DELETE /api/v1/tasks/{一個不存在的 UUID}`
- **THEN** 兩次都回 `404`、`code` 是 `NOT_FOUND`，兩個回應的 `message` 相同；T1 未封存

#### Scenario: 已封存的任務再刪回找不到

- **WHEN** 系統管理員把 T1 移到封存後，再送一次 `DELETE /api/v1/tasks/{T1}`
- **THEN** 系統回覆 `404 NOT_FOUND`，T1 的封存人與封存時間不變

#### Scenario: 不是草稿時回狀態不允許

- **WHEN** 平台成員 A 是試標中任務 T2 的有效專案負責人，送出 `DELETE /api/v1/tasks/{T2}`；另一次系統管理員對正式標記中任務 T3 送出同樣的請求
- **THEN** 兩次都回 `409`，`code` 是 `TASK_NOT_DRAFT`；T2、T3 都未封存、狀態不變

#### Scenario: 任務識別碼格式錯誤

- **WHEN** 平台成員送出 `DELETE /api/v1/tasks/not-a-uuid`
- **THEN** 系統回覆 `422 VALIDATION_FAILED`

### Requirement: 刪除前要在頁面上的確認視窗指名任務

點「刪除」SHALL 開頁面上的確認視窗（`alertdialog`），標題「確認刪除任務」，內文「將「〈任務名稱〉」移到封存？移到封存後不會再出現在任務列表。」，按鈕「取消」「刪除」，焦點落在「取消」；不承諾可以復原。Esc 或「取消」關閉且任務不變；點視窗外面不關閉。送出後到結果回來之前「刪除」顯示載入中，「取消」「刪除」、Esc 都不能用，不會重複送出。只有 `canDelete` 為真的列有「刪除」，其他列不顯示它。

來源：規格 03-01 §刪除任務 第 3、5、9 條與補充條、§任務列的欄位 第 6 條、§卡控機制「使用者在確認視窗點取消」「刪除送出之後、結果回來之前」、Q7、Q22、Q30、Q31。

#### Scenario: 刪除要先確認

- **WHEN** 平台成員 A 是草稿任務 T1 的專案負責人，點 T1 那一列的「刪除」
- **THEN** 出現頁面上的確認視窗，標題「確認刪除任務」，內文指名 T1；這時還沒有送出 `DELETE`，T1 仍在列表上

#### Scenario: 確認視窗不承諾可以復原

- **WHEN** A 是草稿任務「情緒分類 2026 秋」的專案負責人，點那一列的「刪除」
- **THEN** 確認視窗的內文正好是「將「情緒分類 2026 秋」移到封存？移到封存後不會再出現在任務列表。」，沒有「可由管理端復原」或「復原」字樣；英文介面是 `Move "情緒分類 2026 秋" to archive? It will no longer appear in the task list.`

#### Scenario: 按 Esc 關閉確認視窗

- **WHEN** 確認視窗已顯示，使用者按 Esc
- **THEN** 視窗關閉，沒有送出 `DELETE`，任務完全不變，焦點回到那顆「刪除」

#### Scenario: 點視窗外不關閉確認視窗

- **WHEN** 確認視窗已顯示，使用者點遮罩
- **THEN** 視窗仍開著，沒有送出 `DELETE`

#### Scenario: 在確認視窗取消刪除

- **WHEN** 確認視窗已顯示，使用者點「取消」
- **THEN** 視窗關閉，任務仍在列表上且完全不變

#### Scenario: 刪除草稿任務

- **WHEN** A 是草稿任務 T1 的專案負責人，已點「刪除」，在確認視窗點「刪除」，回應延遲 2 秒才回 `204`
- **THEN** 回應回來之前「刪除」顯示載入中，「取消」「刪除」都是停用的，按 Esc 視窗也不關，連點兩次只送出一個 `DELETE`
- **AND** 回應回來後視窗關閉，T1 從列表消失，列表回到第一頁，右下角顯示成功通知「任務已移至封存」，3 秒後自動消失

#### Scenario: 系統管理員可以刪除草稿任務

- **WHEN** 系統管理員正在第二頁，點那一頁某個草稿任務的「刪除」並在確認視窗點「刪除」
- **THEN** 任務移到封存，列表回到第一頁，網址上沒有 `page`

#### Scenario: 不是草稿時沒有可用的刪除

- **WHEN** A 是試標中任務 T2 的專案負責人
- **THEN** T2 那一列的操作欄只有「編輯」，沒有「刪除」，也沒有停用的「刪除」

### Requirement: 刪除被擋下或失敗時關閉視窗並說明

確認後被擋下或失敗時，確認視窗 SHALL 關閉並在右下角顯示錯誤通知（不自動消失、可手動關閉）：`TASK_DELETE_FORBIDDEN` 與 `404 NOT_FOUND` 顯示「無權限刪除任務」，`TASK_NOT_DRAFT` 顯示「此任務狀態不允許刪除」，這三種接著重讀列表；逾時、連不上與 `5xx` 顯示「刪除未完成，任務仍在列表上，請重試」，不重讀，表格與分頁列照常。`403 PERMISSION_DENIED` 走無權限畫面，不是通知。

來源：規格 03-01 §刪除任務 第 6～8 條、§空狀態與載入失敗 第 5 條、§卡控機制「刪除送出之後平台沒有回應」、§邊界情況「刪除送出之後平台沒有回應」、Q8、Q28、Q31；clarification D19、D20、D29。

#### Scenario: 刪除前權限失效時先顯示無權限

- **WHEN** A 原本是草稿任務 T1 的專案負責人，已點 T1 的「刪除」、確認視窗開著；這期間 T1 被推進到試標中，A 只剩審核員角色；A 在確認視窗點「刪除」
- **THEN** 視窗關閉，右下角顯示「無權限刪除任務」，不是「此任務狀態不允許刪除」；T1 不變
- **AND** 列表重讀後 T1 那一列沒有「刪除」

#### Scenario: 不是草稿時刪除被擋下

- **WHEN** A 是草稿任務 T1 的專案負責人，已點「刪除」、確認視窗開著；這期間 T1 被推進到試標中；A 點「刪除」
- **THEN** 視窗關閉，右下角顯示「此任務狀態不允許刪除」；T1 仍在試標中，重讀後那一列沒有「刪除」

#### Scenario: 刪除遇到找不到時顯示無權限刪除

- **WHEN** A 是草稿任務 T1 的專案負責人，確認視窗開著時 T1 已被系統管理員移到封存，A 點「刪除」得到 `404 NOT_FOUND`，回應的 `message` 是 `CANARY-backend-message`
- **THEN** 視窗關閉，右下角顯示「無權限刪除任務」，畫面上沒有 `CANARY-backend-message`；重讀後 T1 不在列表上

#### Scenario: 刪除送出之後失敗

- **WHEN** A 在確認視窗點「刪除」，`DELETE` 回 `503`
- **THEN** 確認視窗已關閉，T1 仍在列表上，表格與分頁列照常顯示；右下角顯示「刪除未完成，任務仍在列表上，請重試」，60 秒後仍在，不是成功訊息也不是空狀態

#### Scenario: 手動關掉錯誤通知

- **WHEN** 右下角正顯示「刪除未完成，任務仍在列表上，請重試」，使用者點那則通知的關閉鈕
- **THEN** 通知立刻消失；T1 仍在列表上，沒有被移到封存

#### Scenario: 英文介面的刪除通知

- **WHEN** 介面是英文，刪除依序遇到 `TASK_DELETE_FORBIDDEN`、`TASK_NOT_DRAFT` 與 `503`
- **THEN** 通知依序是 `No permission to delete this task`、`This task can't be deleted in its current status`、`The task wasn't deleted and is still in the list. Try again.`

### Requirement: 第一次載入、空狀態與載入失敗都保留表頭

第一次載入時頁首、工具列與表頭照常顯示，表格內是骨架列，沒有分頁列。之後三種情況都保留表頭、不顯示分頁列：沒有條件且沒有任務顯示「尚無任務」；有任何條件而沒有結果顯示「找不到符合條件的任務」與「清除所有篩選」；列表或輸出類型名單讀不到時顯示「任務列表載入失敗」與「重試」，重試時一併重讀名單與列表。載入失敗 MUST NOT 顯示成空資料。

來源：規格 03-01 §空狀態與載入失敗 第 1～4、6、7 條、§卡控機制「列表載入失敗」、§邊界情況、Q14、Q30；clarification D21。

#### Scenario: 第一次載入顯示骨架列

- **WHEN** 使用者進入任務列表，`GET /api/v1/tasks` 的回應延遲 2 秒
- **THEN** 回應回來之前頁首、工具列與表頭照常顯示，表格內是骨架列，沒有分頁列，畫面上沒有「尚無任務」也沒有「任務列表載入失敗」

#### Scenario: 完全沒有任務

- **WHEN** 平台成員沒有參與任何任務；另一次，系統管理員進入時平台上沒有任何未封存的任務
- **THEN** 兩次都保留表頭，表格內顯示「尚無任務」，不是錯誤畫面

#### Scenario: 空狀態不顯示分頁列

- **WHEN** 畫面正顯示「尚無任務」
- **THEN** 表格下方沒有分頁列

#### Scenario: 篩選後沒有結果

- **WHEN** 使用者套用的條件沒有任何任務符合
- **THEN** 保留表頭，表格內顯示「找不到符合條件的任務」、「請調整搜尋條件或清除篩選，重新查詢。」與「清除所有篩選」，沒有分頁列

#### Scenario: 沒有任務卻帶條件進來

- **WHEN** 平台成員沒有參與任何任務，開 `/task-management/task-list?status=waiting_iaa_confirmation`
- **THEN** 保留表頭，表格內顯示「找不到符合條件的任務」與「清除所有篩選」，不是「尚無任務」；點清除之後顯示「尚無任務」

#### Scenario: 列表載入失敗

- **WHEN** 使用者進入任務列表，`GET /api/v1/tasks` 回 `503`
- **THEN** 保留表頭，表格內顯示「任務列表載入失敗」、「請重試或稍後再回到任務列表。」與「重試」，沒有分頁列，沒有「尚無任務」

#### Scenario: 載入失敗後重試

- **WHEN** 畫面正顯示載入失敗，使用者點「重試」，這次 `GET /api/v1/tasks` 延遲 2 秒後回 `200`
- **THEN** 回應回來之前「重試」顯示載入中且停用，錯誤列維持；之後顯示列表

#### Scenario: 重試時任務已被別人封存

- **WHEN** 畫面正顯示載入失敗，期間 T1 被系統管理員移到封存，使用者點「重試」
- **THEN** 重新載入後列表上沒有 T1

#### Scenario: 輸出類型名單讀不到時當成載入失敗

- **WHEN** `GET /api/v1/tasks` 會回 `200`，但 `GET /api/v1/task-output-type-catalog` 回 `503`
- **THEN** 表格內顯示「任務列表載入失敗」與「重試」，沒有只剩輸出類型 key 的列表，也沒有分頁列
- **AND** 點「重試」時兩個端點都重新請求，名單也回 `200` 後顯示列表

### Requirement: 通知出現在右下角且依類型決定停留時間

這一頁的通知 SHALL 出現在視窗右下角，寬度 767px 以下在下方主導覽之上、不被擋住；成功 3 秒、提示 5 秒自動消失，錯誤不自動消失，都有關閉鈕；新的一則取代舊的。

來源：規格 03-01 §頁面的內容 第 5 條與補充條、§邊界情況「窄螢幕上出現通知」、Q28；規格 06-02 §儲存成功與失敗的回饋 第 3 條。

#### Scenario: 桌機的通知位置

- **WHEN** 在寬度 1470px 的視窗刪除成功
- **THEN** 「任務已移至封存」出現在視窗右下角，右緣與下緣各距視窗一個 `--space-lg`

#### Scenario: 窄螢幕上出現通知

- **WHEN** 在寬度 390px 的視窗點一個看不了詳情的任務列
- **THEN** 「無權限檢視任務詳情」的下緣在下方主導覽的上緣之上，兩者不重疊

### Requirement: 各種寬度都能完整操作

任何寬度下 SHALL 做得到搜尋、三個篩選、換排序、換頁、點任務列與「新增任務」；表格保留六欄，放不下時在自己的容器內左右捲動，整頁不出現橫向捲軸，資訊不重疊；寬度 767px 以下，工具列的搜尋框單獨在最上面一行，三顆篩選、排序按鈕與「清除篩選」在它下面依寬度換行，「新增任務」單獨在最後一行；排序按鈕只在這個寬度出現。

來源：規格 03-01 §不同螢幕寬度的呈現 第 1～3 條、§表頭排序 第 7 條、§頁面的內容 第 5 條；ui-design §響應式與 a11y；clarification D7（S67 到達任務詳情移交 #763）。

#### Scenario: 手機能完整操作

- **WHEN** 使用者在寬度 390px 的視窗搜尋，逐一操作輸出類型、標記階段與狀態三顆篩選按鈕，用排序按鈕換一次排序，換到第二頁，接著點一個看得了詳情的任務列
- **THEN** 點之前搜尋框、三顆篩選按鈕、排序按鈕、分頁列與「新增任務」都在視窗內、沒有被下方主導覽遮住，資訊沒有重疊，`document.documentElement.scrollWidth` 不大於視窗寬度
- **AND** 「前往任務詳情…」的下緣在下方主導覽的上緣之上（本單驗列表端；到達任務詳情移交 #763）

#### Scenario: 排序按鈕只在手機出現

- **WHEN** 使用者把視窗分別調成 767px 與 768px 寬
- **THEN** 767px 看得到排序按鈕；768px 看不到，也不能用 `Tab` 走到

### Requirement: 任務列表是一種工作頁籤

任務列表 SHALL 宣告成頁籤種類 `taskList`：標題只有頁面名稱「任務列表」／`Task List`、沒有小標籤，圖示是任務管理導覽項的圖示，同一性是完整檢視狀態（路徑加上去掉預設值的查詢條件），不回報未儲存。頁籤內改條件與另一個已開的任務列表頁籤相同時，依規格 07-02 切到那個頁籤；搜尋輸入停頓 300 毫秒後才寫網址。

來源：規格 07-02 §開啟頁籤與去重 第 4 條與同一性規則、§頁籤的標題、Q9、Q20；規格 03-01 Q31；clarification D5。

#### Scenario: 英文介面的頁籤名稱

- **WHEN** 介面是英文，使用者開著任務列表頁籤
- **THEN** 那個頁籤的標題是 `Task List`，沒有小標籤

#### Scenario: 不同條件的任務列表是不同頁籤

- **WHEN** 使用者只開著一個不帶條件的任務列表頁籤，在裡面選了狀態「草稿」，接著點側欄「任務管理」
- **THEN** 新開一個網址為 `/task-management/task-list` 的頁籤並成為作用中；工作頁籤列有兩個標題都是「任務列表」的頁籤，原本那個的網址仍含 `status=draft`

#### Scenario: 改條件撞到已開的頁籤時切過去

- **WHEN** 使用者開著兩個任務列表頁籤：P 沒有條件、Q 的網址是 `/task-management/task-list?status=draft`；他停在 P 選了狀態「草稿」
- **THEN** 作用中的頁籤變成 Q，P 維持沒有條件的列表

#### Scenario: 搜尋輸入停頓後才寫網址

- **WHEN** 使用者在搜尋框以每字間隔 100 毫秒輸入「情緒分類」
- **THEN** 輸入期間網址不變；最後一個字輸入後 300 毫秒，網址變成含 `keyword` 的樣子

### Requirement: 新增任務採用主要行動的樣式

任務列表工具列的「新增任務」SHALL 以主要行動的樣式呈現，淺色與深色主題的靜態底色與文字色都與原型 `.btn-primary` 一致（hover 見 `button.md` E-1，不在此限）；列上的「編輯」MUST 維持次一層的樣式，不得與主要行動相同。按鈕的位置、尺寸、顯示條件與導向不變。

來源：issue #1040 草圖元素清單（維護者 2026-12-11 核定）、`design/system/components/button.md` §變體與新增的對照節、原型 `task-management/task-list.html:229`；規格 03-01／06-01 未規定顏色，不改其 Scenario。

#### Scenario: 新增任務是主要行動

- **WHEN** 平台成員有建立任務的權限，進入任務列表，以連結角色找到名為「新增任務」的元素並讀取它的 `data-variant`
- **THEN** `data-variant` 是 `cta`

#### Scenario: 列上編輯不是主要行動

- **WHEN** 同一位使用者在列表至少有一列的狀態下，以連結角色找到名為「編輯」的元素並讀取它的 `data-variant` 與 `data-size`
- **THEN** `data-variant` 是 `default`、`data-size` 是 `xs`，不是 `cta`

### Requirement: 等待期間失去資格的人封存不了草稿

封存草稿 SHALL 以寫入當下的角色與狀態判斷。平台成員的封存等待其他異動時失去專案負責人角色，MUST NOT 封存成功，回應 SHALL 和一開始就沒有那個角色時相同。系統管理員不看任務角色，不受影響。

來源：規格 03-01 §刪除任務 第 2、6、7 條、§卡控機制「使用者不是該任務的專案負責人」；PRD §權限矩陣「03 刪除草稿任務」。

#### Scenario: 等待時被移除的負責人

- **WHEN** 平台成員 A 封存草稿任務 T1 的請求等待另一個異動，那個異動移除了 A 在 T1 的唯一角色，PostgreSQL 與 SQLite 各試一次
- **THEN** 回 `404 NOT_FOUND`，T1 仍是未封存的草稿

#### Scenario: 等待時只剩審核員角色

- **WHEN** 承上，但 A 仍是 T1 的有效審核員
- **THEN** 回 `403 TASK_DELETE_FORBIDDEN`，T1 仍是未封存的草稿

#### Scenario: 等待時任務離開草稿

- **WHEN** A 的封存等待同一個任務的發布，發布先完成
- **THEN** 回 `409 TASK_NOT_DRAFT`，T1 是試標中、未封存

### Requirement: 退回過的草稿也能封存

封存 SHALL 只看任務現在是不是草稿；退回草稿而已有回合與作答的任務 SHALL 能封存，資料保留。

來源：PRD §權限矩陣「03 刪除草稿任務」；規格 03-01 §刪除任務；#1147 裁定。

#### Scenario: 封存有回合資料的草稿

- **WHEN** 任務跑過一個試標回合後退回草稿，專案負責人封存它
- **THEN** 回 `204`，任務不再出現在列表；回合、清單、指派與作答的列都還在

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

### Requirement: 改條件與換頁時字與焦點都留著

使用者在搜尋框打字時，系統 SHALL 在停頓 0.3 秒後套用，並讓打的字原樣留在搜尋框：套用之後又打的字 MUST NOT 被蓋掉，結尾的空白留著、但不寫進網址。改關鍵字、篩選、排序、每頁筆數或換頁時，焦點 SHALL 留在操作的控制項。換到第一頁或最後一頁而按下的按鈕停用時，焦點 SHALL 移到目前頁碼；其他換頁焦點留在按下的按鈕。清除篩選後焦點 SHALL 移到搜尋框。

原來沒有列（沒有符合的任務，或載入失敗）時，條件改變後 SHALL 換成載入中的骨架；只有新的結果真的回來才能說「尚無任務」或「找不到符合條件的任務」。

權限重查的結果與「從無權限的頁籤切回來」只對當時的條件有效；條件改變後 SHALL 依新的讀取決定畫面。

來源：規格 03-01 §業務流程「篩到要處理的那一筆」、§篩選按鈕 第 7 條、§清除篩選、§排序與分頁 第 4 條、§空狀態與載入失敗 第 8 條、§誰看得到哪些任務 第 11 條；list-page-stays-mounted clarification P1、P2、P6；規劃審閱（空的舊答案不當成新的答案）。

#### Scenario: 清除篩選時不先說尚無任務

- **WHEN** 使用者有任務，篩選後顯示「找不到符合條件的任務」；他按「清除篩選」，列表的回應要 2 秒才回來
- **THEN** 回來之前表格是骨架列，從頭到尾沒有出現「尚無任務」；之後顯示他的任務

#### Scenario: 沒有結果之後換關鍵字

- **WHEN** 畫面是「找不到符合條件的任務」，使用者改成另一個關鍵字，回應要 2 秒才回來
- **THEN** 回來之前是骨架列，不再寫「找不到符合條件的任務」

#### Scenario: 停頓之後接著打不掉字

- **WHEN** 使用者打「ab」停 0.3 秒，套用後立刻接著打「c」，列表的回應要 2 秒才回來
- **THEN** 搜尋框是「abc」，焦點在搜尋框；再停 0.3 秒後網址是 `keyword=abc`，最後顯示的是「abc」的結果

#### Scenario: 載入失敗之後換條件

- **WHEN** 列表原本有列，改條件後讀取回 `503`、顯示「任務列表載入失敗」；使用者再改狀態篩選，回應要 2 秒才回來
- **THEN** 回來之前是骨架列，沒有出現更早那一組條件的列；之後顯示新的結果

#### Scenario: 用鍵盤換到最後一頁

- **WHEN** 結果有兩頁，使用者在第一頁把焦點移到「下一頁」按 Enter
- **THEN** 顯示第二頁，「下一頁」停用，焦點在目前頁碼「2」，捲動位置沒有跳到最上面

#### Scenario: 清除篩選後的焦點

- **WHEN** 使用者套用關鍵字與狀態篩選後，用鍵盤按「清除篩選」；另一次在沒有結果時按表格內的「清除所有篩選」
- **THEN** 兩次搜尋框與篩選都清空，焦點在搜尋框

#### Scenario: 重查失敗後換條件

- **WHEN** 讀取列表被拒絕，重新確認權限時平台沒有回應、畫面顯示「任務列表載入失敗」；平台恢復後使用者改狀態篩選
- **THEN** 以新的條件讀取並顯示列表

#### Scenario: 重查仍可看之後換回原來的條件

- **WHEN** 重新確認後使用者仍可檢視任務列表，他換到另一個狀態篩選，再換回來
- **THEN** 每次換條件都重新讀取

#### Scenario: 切回之後讀取失敗再改篩選

- **WHEN** 任務列表頁籤停在無權限，權限已恢復；使用者切回時第一次讀取回 `503`，接著他改狀態篩選
- **THEN** 顯示讀取中的列與之後的結果，過程中沒有出現「無法開啟任務列表」

#### Scenario: 用鍵盤換排序後的焦點

- **WHEN** 使用者用鍵盤把焦點移到「任務名稱」表頭按 `Enter`，列表的回應要 2 秒才回來
- **THEN** 回來之前與之後焦點都在「任務名稱」表頭，目前的列在回來之前都留著
