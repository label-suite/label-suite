# task-members Specification

## Purpose

專案負責人在任務詳情的成員管理分頁加入、停用、啟用與移除審核員與標記員，並看到成員清單與審核指派；規範成員管理端點的授權、成員生命週期與停用或移除後的後果，讓任務建立之後有地方管理誰能參與這個任務。

## Requirements

### Requirement: 成員管理端點只給管理任務成員那一格

成員管理的八個端點 SHALL 依序檢查登入（`401 AUTH_REQUIRED`）、任務成員身分（沒有生效角色、任務不存在或已封存、編號不是 UUID 一律同一個 `404 NOT_FOUND`）、「管理任務成員與任務角色」那一格（不通過 `403 PERMISSION_DENIED`）。授權不通過時 MUST NOT 讀取或驗證 body 與其他路徑參數；寫入的 CSRF 驗證不過回 `403 CSRF_FAILED`。未封存的任務在任何狀態都能異動成員。成功回應帶 `Cache-Control: private, no-store`。

來源：規格 03-03 §誰進得來 第 2、6 條、§卡控機制「審核員繞過畫面去改成員資料」；Scenario 03-03-S77、S159；security-agent-rules S3；api-contract §共用契約；clarification Q6。

#### Scenario: 審核員改不到成員資料

- **WHEN** 在任務 T 只有審核員角色的人帶合法的 CSRF 與內容，依序呼叫加入成員、把某位標記員停用、移除某位標記員與寄出邀請
- **THEN** 四次都回 `403 PERMISSION_DENIED`、`data` 為 `null`
- **AND** 之後專案負責人讀取成員管理，成員清單的列數、每一列的狀態與邀請中的列都和呼叫前相同

#### Scenario: 審核員進不了成員管理

- **WHEN** 在任務 T 只有審核員角色的人進入任務詳情，再讀取成員管理端點
- **THEN** 分頁列沒有「成員管理」；讀取成員管理端點回 `403 PERMISSION_DENIED`

#### Scenario: 管理成員那一格被關掉的專案負責人被擋

- **WHEN** 系統管理員把專案負責人的「管理任務成員與任務角色」那一格關掉，專案負責人讀取成員管理並呼叫加入成員
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，成員沒有改變

#### Scenario: 沒有生效角色的人與不存在的任務得到同一個找不到

- **WHEN** 分別以沒有任務角色的系統管理員、在任務 T 已停用的專案負責人讀取 T 的成員管理，另以專案負責人讀取不存在的任務、已封存的任務與 `not-a-uuid`
- **THEN** 都回 `404 NOT_FOUND`，五份回應本文除 `traceId` 與 `timestamp` 外相同

#### Scenario: 沒有登入時讀取成員管理

- **WHEN** 沒有登入的人讀取成員管理
- **THEN** 回 `401 AUTH_REQUIRED`

#### Scenario: 沒有權限的人送壞掉的內容仍只得到無權限

- **WHEN** 審核員對加入成員送出不是 JSON 的 body，再以 `membershipId` 為 `abc` 呼叫改成員狀態
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，不是 `422` 或 `404`

#### Scenario: 任務離開草稿之後仍能異動成員

- **WHEN** 任務的狀態是正式標記中，專案負責人以搜尋到的帳號加入一位標記員
- **THEN** 回 `201`，成員清單多一列狀態為啟用的標記員

#### Scenario: 沒有帶 CSRF 的寫入被擋

- **WHEN** 專案負責人帶著登入 cookie、沒有帶 `X-CSRF-Token` 呼叫加入成員與接受邀請
- **THEN** 兩次都回 `403 CSRF_FAILED`，成員沒有改變

#### Scenario: 成員寫入的內容太大

- **WHEN** 專案負責人對加入成員送出超過 2 MiB 的 body
- **THEN** 回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，錯誤外層是 JSON，成員沒有改變

### Requirement: 失效的成員身分在任務層操作被拒絕

成員資格被停用或移除之後，那個人對那個任務的任何任務層請求 SHALL 在任務成員身分那一步得到 `404 NOT_FOUND`，與任務不存在同一個回應；他在同一個任務仍啟用的其他角色照常生效。

來源：規格 06-02 §授權判斷的順序；Scenario 06-02-S43；規格 03-03 §邊界情況「專案負責人被移出這個任務之後重新整理」「任務存在、但這個人的權限被撤銷」；clarification Q10。

#### Scenario: 失效的成員身分被拒絕

- **WHEN** 任務 T 的審核員 R 被專案負責人停用，R 接著讀取 T 的任務詳情與任務設定；另一位審核員 Q 被移除後讀取 T 的任務設定
- **THEN** 三次都回 `404 NOT_FOUND`，回應本文除 `traceId` 與 `timestamp` 外與讀取不存在的任務相同

#### Scenario: 停用一個角色不影響另一個角色

- **WHEN** 某人在任務 T 同時是審核員與標記員，專案負責人停用他的標記員那一列，他接著讀取 T 的任務設定
- **THEN** 回 `200`

### Requirement: 標記員從成員管理端點取不到任何成員資料或答案

只有標記員角色的人呼叫成員管理的八個端點時 SHALL 一律在檢查格那一步得到 `403 PERMISSION_DENIED`，回應 `data` 為 `null`，MUST NOT 含任務名稱、成員姓名、Email、帳號識別碼、角色或權限鍵；矩陣把標記員那一格存成開也一樣。成員管理的成功回應 MUST NOT 含任何標記內容、資料集內容或標準答案。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣「03 任務詳情」標記員 `—`；api-contract 各端點 §測試集答案隔離；clarification §交給後續產出「Hard Rule 6 的負向 Scenario」。

#### Scenario: 標記員在八個端點都被擋在格那一步

- **WHEN** 任務 T 的任務名稱含 `GOLD-CANARY-6610`、專案負責人的姓名是 `NAME-CANARY`，只有標記員角色的人帶合法的 CSRF 與內容依序呼叫八個成員管理端點
- **THEN** 八次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，八份回應本文都找不到 `GOLD-CANARY-6610`、`NAME-CANARY`、任何 Email、`annotator` 或 `task.members.manage`
- **AND** 成員清單與邀請都沒有改變

#### Scenario: 矩陣把標記員那一格存成開仍被擋

- **WHEN** 角色設定的存檔把標記員的「管理任務成員與任務角色」存成開，只有標記員角色的人讀取成員管理
- **THEN** 回 `403 PERMISSION_DENIED`

#### Scenario: 成員管理的回應不含答案或資料內容

- **WHEN** 任務的審核員說明文字含 `GOLD-CANARY-6610`，專案負責人讀取成員管理、搜尋平台成員、試算停用的影響
- **THEN** 三份回應本文都找不到 `GOLD-CANARY-6610`，也沒有任何資料列的值

### Requirement: 讀取成員管理一次回成員清單、審核指派與邀請可用與否

讀取成員管理 SHALL 回 `200`，`data` 恰有 `members`（`items`、`total`、`limit`、`offset`、`hasMore`）、`reviewAssignments`、`invitationAvailable`、`searchMinLength`（2）、`searchLimit`（20）。`members.items` 合併未移除的成員資格與還沒接受的邀請，每列的欄位見 Scenario「成員清單的欄位與排序」；專案負責人在前、其餘依加入時間與識別碼。`status` SHALL 是 `active`、`disabled`、`invited` 或 `invitation_expired`；後兩者是還沒接受的邀請，以最近一次寄出有沒有滿 7 天分辨，由平台讀取的那一刻決定，兩種都計入 `total`。`limit` 1 到 100、`offset` 至少 0，範圍外回 `422`。

來源：規格 03-03 §成員管理 第 12–18、28 條；Scenario 03-03-S168、S172、S324、03-02-S199；api-contract §getTaskMemberOverview；clarification Q11；規格 03-03 §邀請的期限與重寄 第 1 條；Scenario 03-03-S403。

#### Scenario: 成員清單的欄位與排序

- **WHEN** 任務有專案負責人 L（建立者）、之後加入的審核員 R 與一筆以標記員身分寄出、還沒接受的邀請，L 讀取成員管理
- **THEN** 回 `200`，每一列的鍵恰為 `kind`、`id`、`name`、`deletedCode`、`email`、`taskRole`、`status`、`reviewLoad`、`joinedAt`、`lastActivityAt`、`lastActiveLeader`；`members.items` 依序是 L、R、邀請那一列；L 那一列 `kind` 是 `membership`、`taskRole` 是 `project_leader`、`status` 是 `active`、`reviewLoad` 是 `null`、`lastActiveLeader` 是 `true`
- **AND** R 那一列的 `reviewLoad` 是 `{ "assigned": 0, "pending": 0, "completed": 0 }`；邀請那一列 `kind` 是 `invitation`、`name` 是 `null`、`email` 是受邀的 Email、`status` 是 `invited`、`joinedAt` 是寄出邀請的時間
- **AND** 每一列的 `lastActivityAt` 都是 `null`，回應標頭帶 `Cache-Control: private, no-store`

#### Scenario: 建立成功後成為專案負責人

- **WHEN** 平台成員完成新增任務的五個步驟並建立成功，接著在那個任務的成員管理查看清單
- **THEN** 清單恰有一列：建立者、任務角色「專案負責人」、狀態「啟用」

#### Scenario: 已刪除的帳號只回短碼

- **WHEN** 審核員 R 的帳號已刪除，專案負責人讀取成員管理
- **THEN** R 那一列是 `"name": null`、`"email": null`、`deletedCode` 是 6 字元短碼，沒有帳號識別碼

#### Scenario: 每頁筆數超出範圍

- **WHEN** 專案負責人以 `limit=0`、`limit=101`、`offset=-1` 各讀一次成員管理
- **THEN** 三次都回 `422`，`errors` 沒有送出的值

#### Scenario: 頁次超出時照實回總數

- **WHEN** 任務有 3 位成員，專案負責人以 `limit=20&offset=40` 讀取成員管理
- **THEN** 回 `200`，`members.items` 是空陣列、`members.total` 是 3

#### Scenario: 已過期的邀請仍在清單與總筆數裡

- **WHEN** 清單有 4 位成員與一筆 8 天前寄出、沒有重寄的邀請，專案負責人以 `limit=2` 逐頁讀完
- **THEN** 每一頁的 `members.total` 都是 5，五列各出現一次；邀請那一列的 `status` 是 `invitation_expired`、`joinedAt` 是第一次寄出的時間、`name` 是 `null`，沒有到期時間，也沒有說那個 Email 有沒有帳號

### Requirement: 成員清單的頁碼記在網址的 mm_page 與 mm_limit

成員管理 SHALL 把成員清單的頁次與每頁筆數記在網址的 `mm_page` 與 `mm_limit`（每頁 20、50、100，預設 20；第 1 頁與 20 筆不寫），換頁與換每頁筆數以取代歷史紀錄的方式寫入，換每頁筆數時回第 1 頁。無效的 `mm_page`、`mm_limit` SHALL 以取代的方式拿掉；清單回來後頁次超過總頁數時 SHALL 以取代的方式拿掉 `mm_page` 並顯示第一頁，MUST NOT 顯示空白或錯誤。搜尋關鍵字、選的角色與邀請的 Email MUST NOT 進網址。

來源：規格 03-03 §網址與畫面狀態同步 第 4–9 條與警示框、§邊界情況「審核員把帶著成員管理與頁碼的網址貼給專案負責人」；Scenario 03-03-S55、S71；ui-design §網址狀態；task-detail-overview clarification Q17（#763 移交）。

#### Scenario: 審核員的網址給專案負責人看得到

- **WHEN** 任務有 25 位成員，專案負責人打開 `/task-management/task-detail?task_id=T&tab=member-management&mm_page=2`
- **THEN** 停在成員管理，成員清單顯示第 21 到 25 位，分頁列寫「第 2 / 2 頁」，網址仍帶 `mm_page=2`

#### Scenario: 無效的頁碼安靜退回

- **WHEN** 任務有 3 位成員，專案負責人打開帶 `tab=member-management&mm_page=9` 的網址
- **THEN** 清單顯示第一頁的 3 位成員，網址不再帶 `mm_page`，畫面沒有空白清單或錯誤；按一次上一頁不會回到帶 `mm_page=9` 的網址

#### Scenario: 每頁筆數不是允許的值

- **WHEN** 專案負責人打開帶 `tab=member-management&mm_limit=30` 的網址
- **THEN** 清單以每頁 20 筆顯示，網址不再帶 `mm_limit`

#### Scenario: 搜尋與邀請不進網址

- **WHEN** 專案負責人在搜尋框輸入 `ming@example.com`、在邀請欄輸入 `new@example.com`，再換到第 2 頁
- **THEN** 網址的參數只有 `task_id`、`tab`、`mm_page`，找不到 `ming`、`new@example.com` 或 `@`

### Requirement: 搜尋平台成員只回啟用中帳號且有筆數上限

`GET /api/v1/tasks/{taskId}/task-member-search` SHALL 以 `keyword` 比對姓名或 Email 的部分字串（不分大小寫），只回啟用中、未刪除的帳號，排除已在這個任務持有 `taskRole` 那個角色的人，依姓名、識別碼排序，至多 20 筆，超過時 MUST NOT 提示或帶 `truncated`。`keyword` 去頭尾空白後少於 2 個字時 SHALL 回空清單、不查詢。每筆恰有 `userId`、`name`、`email`、`activeTaskCount`（啟用中、未封存、未完成的不同任務數）。參數不合回 `422`。

來源：規格 03-03 §成員管理 第 2–6 條、§卡控機制、§邊界情況；Scenario 03-03-S162、S164、S346；api-contract §getTaskMemberSearch；clarification Q7。

#### Scenario: 搜尋可用三種條件

- **WHEN** 平台上有啟用中的帳號「陳小明」`ming@example.com`，專案負責人分別以 `ming@example.com`（帳號）、`小明`（姓名）、`MING@EXAMPLE`（Email 的部分）搜尋審核員
- **THEN** 三次的 `items` 都含陳小明那一筆，帶 `userId`、`name`、`email` 與 `activeTaskCount`

#### Scenario: 同一人可被加成第二個角色

- **WHEN** 陳小明已是本任務的審核員，專案負責人以 `小明` 搜尋 `taskRole=annotator`，再以 `taskRole=reviewer` 搜尋
- **THEN** 第一次的結果有陳小明；第二次沒有

#### Scenario: 關鍵字太短不搜尋

- **WHEN** 專案負責人以 `keyword=明` 與 `keyword=%20明%20` 各搜尋一次
- **THEN** 兩次都回 `200`、`items` 是空陣列

#### Scenario: 停用或刪除的帳號不出現

- **WHEN** 平台上有姓名含「小明」的停用帳號與已刪除帳號，專案負責人以 `小明` 搜尋
- **THEN** 結果裡沒有那兩個帳號

#### Scenario: 超過上限只回 20 筆

- **WHEN** 平台上有 25 個姓名含「測試」的啟用中帳號，專案負責人以 `測試` 搜尋
- **THEN** `items` 恰有 20 筆，`data` 沒有 `truncated` 或總數的欄位

#### Scenario: 目前已在任務數量只算進行中的任務

- **WHEN** 陳小明在任務 A（正式標記中）啟用、任務 B（已完成）啟用、任務 C（已封存）啟用、任務 D 已停用，專案負責人在任務 E 搜尋他
- **THEN** 他那一筆的 `activeTaskCount` 是 1

#### Scenario: 搜尋參數不合

- **WHEN** 專案負責人分別不帶 `keyword`、以 101 個字的 `keyword`、以 `taskRole=project_leader` 搜尋
- **THEN** 三次都回 `422`

### Requirement: 搜尋平台成員的畫面

搜尋區 SHALL 有搜尋框與角色選單（審核員、標記員）；剛開啟與關鍵字未滿 2 個字時，結果表只有一列「請輸入至少 2 個字」，MUST NOT 送出搜尋。滿 2 個字後停手才送出，搜尋中三列骨架；結果表表頭依序是帳號、姓名、電子郵件、目前已在任務數量、操作；沒有結果寫「找不到符合的成員。可以改用電子郵件邀請。」；失敗寫「搜尋失敗，請重試。」與「重試」。角色改變時以新角色重新搜尋。

來源：規格 03-03 §成員管理 第 2–6 條、§卡控機制「還沒輸入搜尋關鍵字」、§邊界情況「搜尋框還空著」；Scenario 03-03-S160、S163、S346；ui-design §畫面狀態「搜尋結果表」、§文案「成員管理」；clarification Q7。

#### Scenario: 搜尋前不顯示任何成員

- **WHEN** 專案負責人剛開啟成員管理
- **THEN** 搜尋結果區只有「請輸入至少 2 個字」一列，沒有任何平台成員的姓名或 Email，也沒有送出搜尋的請求

#### Scenario: 關鍵字太短不搜尋

- **WHEN** 專案負責人在搜尋框只輸入 1 個字
- **THEN** 沒有送出搜尋的請求，結果區仍是「請輸入至少 2 個字」，一筆平台成員資料都不顯示

#### Scenario: 搜尋結果欄位

- **WHEN** 專案負責人輸入 `小明` 並得到結果
- **THEN** 結果表表頭依序是帳號、姓名、電子郵件、目前已在任務數量、操作，每列的操作是「加入任務」

#### Scenario: 搜尋沒有結果

- **WHEN** 專案負責人輸入一個比對不到任何帳號的關鍵字
- **THEN** 結果區一列「找不到符合的成員。可以改用電子郵件邀請。」

#### Scenario: 搜尋失敗可以重試

- **WHEN** 搜尋回 `500`，專案負責人按「重試」，下一次搜尋成功
- **THEN** 第一次顯示「搜尋失敗，請重試。」與「重試」；按下後顯示結果

### Requirement: 加入成員只收審核員或標記員且不重複

`POST /api/v1/tasks/{taskId}/task-memberships` SHALL 以 `userId` 與 `taskRole`（只收 `reviewer`、`annotator`；`project_leader` 與其他值 `422`）加入一列狀態為啟用的成員資格，回 `201` 與那一列（形狀同成員清單的一列）；同一個 Email、同一個角色還沒接受的邀請在同一個動作裡結清。帳號不存在、已刪除或停用 SHALL 回 `409 TASK_MEMBER_ACCOUNT_UNAVAILABLE`；他已在這個任務持有這個角色（未移除）SHALL 回 `409 TASK_MEMBER_DUPLICATE`；兩者都 MUST NOT 寫入。加入會讓任務的 `revision` 前進。新增了成員資格那一列時 SHALL 在同一個交易寫一筆 `member.added`（見「成員異動各寫一筆稽核事件」）；被拒絕的加入與結清邀請 MUST NOT 另寫事件。任務離開草稿之後加入的審核員 SHALL 在同一個動作裡排進審核員名冊並接手沒有人接手的審核，規則見 `review-assignment`；任務是草稿時不排。排進名冊與接手 MUST NOT 另寫事件。

來源：規格 03-03 §成員管理 第 5–8 條、§邊界情況「搜尋一個已經是本任務審核員的人、這次要加成標記員」；Scenario 03-03-S164、S165；api-contract §createTaskMembership；規格 03-03 §成員異動的稽核；clarification Q6。本次修改來源：規格 03-03 §審核設定 第 17 條；issue #1327。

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

#### Scenario: 草稿時加入審核員不排進名冊

- **WHEN** 專案負責人在草稿任務與正在試標的任務各加入一位審核員，再讀審核名冊人選
- **THEN** 草稿任務那一位的 `selected` 是 `false`；試標任務那一位的 `selected` 是 `true`、`arbiter` 是 `false`，排在最後

### Requirement: 從搜尋結果加入成員的畫面

按搜尋結果的「加入任務」SHALL 以角色選單選的角色加入那一位；送出中那一顆顯示載入中。成功後通知「成員設定已更新」，搜尋結果重讀（他從這個角色的候選消失），成員清單多一列。失敗時通知「加入失敗，請稍後再試。」；收到 `409 TASK_MEMBER_DUPLICATE` 時通知「他已經是這個任務的{角色}，清單已更新。」並重讀。

來源：規格 03-03 §成員管理 第 5–8 條；Scenario 03-03-S164、S165；ui-design §成員操作的狀態「加入」；clarification Q11。

#### Scenario: 加入後從候選消失

- **WHEN** 陳小明是本任務的審核員，專案負責人把角色選成標記員、搜尋 `小明`，按陳小明那一列的「加入任務」
- **THEN** 陳小明在加入前出現在結果裡；加入後顯示「成員設定已更新」，結果裡不再有他，成員清單多一列陳小明、任務角色「標記員」、狀態「啟用」

#### Scenario: 別人先加了

- **WHEN** 專案負責人按「加入任務」時平台回 `409 TASK_MEMBER_DUPLICATE`
- **THEN** 顯示「他已經是這個任務的標記員，清單已更新。」，搜尋結果與成員清單重讀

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

### Requirement: 最後一位啟用中的專案負責人不能停用或移除

任務只剩一位啟用中的專案負責人時，那一列的「移除」與「停用」SHALL 看得到但不可用（`aria-disabled`），下方一行「最後一位專案負責人不能停用或移除」並以 `aria-describedby` 綁到兩顆按鈕；繞過畫面停用或移除那一列 SHALL 回 `409 TASK_LAST_LEADER` 且不寫入。

來源：規格 03-03 §成員管理 第 24 條、§卡控機制「停用或移除最後一位啟用中的專案負責人」；Scenario 03-03-S343；api-contract §updateTaskMembershipStatus、§deleteTaskMembership；ui-design §成員操作的狀態「最後一位啟用中的專案負責人」。

#### Scenario: 最後一位專案負責人不能停用或移除

- **WHEN** 任務只有一位啟用中的專案負責人，他在成員清單查看自己那一列的操作
- **THEN** 「移除」與「停用」都看得到、`aria-disabled="true"`，下方寫「最後一位專案負責人不能停用或移除」，兩顆按鈕的 `aria-describedby` 指向那一行；按下去不開確認視窗

#### Scenario: 繞過畫面停用最後一位專案負責人

- **WHEN** 專案負責人直接呼叫停用與移除自己那一列
- **THEN** 兩次都回 `409 TASK_LAST_LEADER`，`Accept-Language: zh-TW` 時 `message` 是「最後一位專案負責人不能停用或移除。」，他那一列仍是啟用

### Requirement: 停用與移除前先試算影響並二次確認

按「停用」或「移除」SHALL 先讀試算（`openAnnotations`、`pendingReviews`、`annotatorShortfall`、`reviewerShortfall`，只讀不寫），再開二次確認視窗：`role="alertdialog"`、開啟時焦點在「取消」、點遮罩不關、`Esc` 等同取消，取消後焦點回到觸發的按鈕。確認之前 MUST NOT 改變任何資料；確認後通知「成員設定已更新」並重讀清單。試算失敗時不開視窗，通知「沒辦法確認這個操作的影響，請稍後再試。」。

來源：規格 03-03 §成員管理 第 19、20 條、§卡控機制「停用或移除任何成員」；Scenario 03-03-S178；ui-design §成員操作的狀態、W5；clarification Q11。

#### Scenario: 確認視窗點遮罩不關

- **WHEN** 停用的確認視窗開著，專案負責人點視窗外的遮罩
- **THEN** 視窗仍開著，成員狀態沒變；按 `Esc` 後視窗關閉，狀態沒變

#### Scenario: 確認後才生效

- **WHEN** 專案負責人在「停用林小華（標記員）？」按確認
- **THEN** 通知「成員設定已更新」，清單裡林小華那一列是「停用」，操作欄換成「移除」與「啟用」

#### Scenario: 試算失敗不開視窗

- **WHEN** 專案負責人按「停用」，試算回 `500`
- **THEN** 沒有開確認視窗，通知「沒辦法確認這個操作的影響，請稍後再試。」，狀態沒變

#### Scenario: 試算本身不寫入

- **WHEN** 專案負責人對同一列連續讀三次試算
- **THEN** 三次的 `data` 相同，任務的 `revision` 與那一列的狀態都沒變

### Requirement: 確認視窗的內文依角色、動作與試算結果

確認視窗的標題是「停用{姓名}（{角色}）？」或「移除{姓名}（{角色}）？」，內文依角色與動作選 ui-design 的四種字面；未完成筆數是 0 時 SHALL 省略「{n} 筆…」那一句；移除審核員而待審是 0 時 SHALL 另起一句「他會移出審核設定的名單。」；`annotatorShortfall` 為真時加註啟用中標記員不足、之後發布會被擋；`reviewerShortfall` 為真時加註沒有人能收新的審核工作。警告不擋操作。

來源：規格 03-03 §移除與停用的後果 第 5–8 條、§卡控機制「停用之後啟用中的標記員少於最少標記者數」、§邊界情況「任務只有一位標記員、把他停用」；Scenario 03-03-S178、S182；核准畫面 7；clarification Q5。

#### Scenario: 停用或移除成員都要確認

- **WHEN** 清單裡有一位沒有未完成作業的標記員「林小華」，專案負責人分兩次各做一個操作：(1) 按「停用」；(2) 按「移除」，兩次都在視窗按「取消」
- **THEN** 兩次都先出現確認視窗，標題分別是「停用林小華（標記員）？」與「移除林小華（標記員）？」，內文沒有「筆還沒送出的作業」那一句
- **AND** 取消後焦點回到原本按的按鈕，他的狀態仍是啟用，成員清單沒有變

#### Scenario: 人數不足時停用要加註警告

- **WHEN** 任務的最少標記者數是 3、目前剛好 3 位啟用中的標記員，專案負責人按其中一位的「停用」
- **THEN** 試算回 `annotatorShortfall: true`，確認視窗加註「停用後啟用中的標記員少於 3 位，之後發布會被擋下。」，視窗仍可確認

#### Scenario: 移除沒有待審的審核員另起一句名單的後果

- **WHEN** 審核員「林美華」沒有待審，專案負責人按她的「移除」
- **THEN** 確認視窗內文有「他會移出審核設定的名單。」，沒有「筆待審會退回」那一句

### Requirement: 停用或移除審核員會移出名冊而重新啟用恢復

停用審核員時，他 SHALL 從有效的審核員名冊與仲裁者名冊移出（存著的勾選保留）；重新啟用時 SHALL 直接生效、不經二次確認，恢復停用前的審核員與仲裁者勾選。移除審核員時，他的名冊勾選 SHALL 一併刪除，之後再加入是新的一列、不恢復以前的勾選；任務離開草稿之後加入的照「加入成員只收審核員或標記員且不重複」排進名冊。停用或移除之後沒有任何可以分派的審核員（在名冊上、不是仲裁者、成員狀態與平台帳號都啟用中）時，確認視窗 SHALL 先警告；操作本身不擋。他待審的單位 SHALL 在同一個動作裡交給別人，見 `review-assignment`。

來源：規格 03-03 §審核設定 第 16 條、§移除與停用的後果 第 3、4、7 條、§成員管理 第 25 條；Scenario 03-03-S326、S344、S345（S326 待審與已完成的完整情境由 #1229 驗）；api-contract §updateTaskMembershipStatus、§deleteTaskMembership、§getTaskMembershipImpact；clarification Q1、Q6、§移出本次的驗收標準。本次修改來源：規格 03-03 §已確認決議 Q109、Q112；`annotation-review-assignment` clarification Q4。

#### Scenario: 停用審核員會移出名冊

- **WHEN** 審核員名冊有 R1（非仲裁者）與 R2（仲裁者），任務已離開草稿，R1 有 2 個待審單位，專案負責人按 R1 的「停用」
- **THEN** 試算回 `reviewerShortfall: true`，確認視窗警告「停用後沒有人能收新的審核工作，之後發布會被擋下。」
- **AND** 確認後讀任務設定，`review.reviewerCount` 是 1、`review.arbiterCount` 是 1；讀審核名冊人選，`eligibleReviewers` 沒有 R1；成員管理的未指派審核筆數多 2

#### Scenario: 重新啟用審核員會恢復勾選

- **WHEN** 停用的審核員分三種：(1) 承上，R1 不是仲裁者，那 2 個單位還沒有人接手；(2) 他不是仲裁者，那 2 個已經交給另一位；(3) 他是仲裁者；專案負責人按他的「啟用」
- **THEN** 三種都沒有出現確認視窗就生效，(1) 他的待審是 2、未指派是 0；(2) 他的待審是 0，另一位的沒有變；(3) 仲裁者的勾選恢復，待審是 0
- **AND** 以 (1) 為例，通知「成員設定已更新」；讀任務設定 `review.reviewerCount` 是 2；讀審核名冊人選，R1 的 `selected` 是 `true`、`arbiter` 與停用前相同

#### Scenario: 移除有待審的審核員

- **WHEN** 草稿任務的審核員名冊有 R1、R2，專案負責人移除 R1，再以搜尋把同一個帳號重新加成審核員
- **THEN** 移除後 `review.reviewerCount` 是 1；重新加入後 R1 出現在審核名冊人選，`selected` 是 `false`

#### Scenario: 平台帳號停用的人不算能接手的人

- **WHEN** 名冊有 R1、R2 兩位不是仲裁者的審核員，R2 的平台帳號被停用、任務裡仍是啟用，專案負責人按 R1 的「停用」
- **THEN** 試算回 `reviewerShortfall: true`，確認視窗出現同一句警告，沒有提到 R2 的帳號

#### Scenario: 自己的帳號已停用又沒有別人時仍要警告

- **WHEN** 名冊只有 R1 一位審核員，任務裡是啟用、平台帳號已被停用，專案負責人按 R1 的「停用」；另一次名冊還有 R3 可以分派
- **THEN** 第一次試算回 `reviewerShortfall: true`，第二次是 `false`

### Requirement: 停用與移除在同一個動作裡交給作業與審核的後續處理

停用或移除成員時，系統 SHALL 在同一個動作裡交給作業與審核的後續處理；後續處理失敗時整個停用或移除 MUST NOT 生效。停用或移除**標記員**那一列時，只看未關閉的發布週期：已提交的作業 SHALL 全部保留（名額仍指派給他）；還沒提交的名額 SHALL 改為未指派，他的草稿 SHALL 在同一個動作裡作廢並保留原作者；標記員讀目前作答時，作廢的草稿 MUST NOT 被接手的人或前任讀到。停用或移除**審核員**那一列時，他待審的審核單位 SHALL 依 `review-assignment` 交給別人；專案負責人那一列沒有後續處理。重新啟用標記員 MUST NOT 取回任何作業；重新啟用審核員只接手沒有人接手的。成員清單的審核負荷、審核指派與確認視窗的作業數 SHALL 讀同一個數字來源：`openAnnotations` 是這一列在未關閉週期裡受派、還沒提交的名額數；待審是歸他、還沒有人送出審核的單位數，已完成是他送出過審核的單位數，未指派是沒有人接手的待審單位數，都 SHALL 只算任務目前指著的那一輪（上次退回草稿之後的全部回合），任務完成之後仍在；待仲裁與待處置在 #1350、#1259 之前是 0；「已指派」恆等於待審加已完成。

來源：規格 03-03 §移除與停用的後果 表與第 1–5、7 條、§未指派的標記作業 第 13 條、§成員管理 第 16、28 條；Scenario 03-03-S174、S179、S180、S181；維護者 2026-12-17 裁定；clarification Q6、Q7、Q8、Q10；Hard Rule 6。本次修改來源：規格 03-03 §已確認決議 Q113；`annotation-review-assignment` clarification Q5。

#### Scenario: 停用標記員保留已提交、退回未提交

- **WHEN** 標記員 A 在任務未關閉的發布週期裡受派三個名額：名額 1 有已提交的紀錄，名額 2 有他存過的草稿，名額 3 沒有任何紀錄；專案負責人停用 A 並確認
- **THEN** 回 `200`，A 那一列的 `status` 是 `disabled`
- **AND** 系統在同一個動作裡把「這一列成員資格已停用」交給作業的後續處理恰好一次
- **AND** 名額 1 仍指派給 A，它的紀錄仍是已提交，提交時間不變
- **AND** 名額 2、名額 3 都沒有受派者（未指派）；名額 2 那份草稿轉為已作廢，作者仍是 A，作廢時間是這次停用的時間
- **AND** 讀成員管理時 A 那一列是停用，啟用中的標記員裡沒有 A；之後讀 A 那一列的試算，`openAnnotations` 是 `0`

#### Scenario: 移除標記員的作業後果與停用相同

- **WHEN** 標記員 A 的名額與紀錄同上一條的三個名額，專案負責人移除 A 那一列並確認
- **THEN** 回 `204`，A 那一列成員資格不再生效
- **AND** 名額 1 仍指派給 A、紀錄仍是已提交；名額 2、名額 3 沒有受派者；名額 2 的草稿轉為已作廢，作者仍是 A

#### Scenario: 接手的人看不到前任的草稿

- **WHEN** 標記員 A 在名額 2 存過草稿，A 被停用後名額 2 退回未指派，再把名額 2 改指派給標記員 B，讀名額 2 目前的作答
- **THEN** 以 B 的成員資格讀，得到「沒有紀錄」，B 從空白開始；以 A 的成員資格讀，也得到「沒有紀錄」
- **AND** B 為名額 2 寫入自己的第一份草稿成功，是一份作者為 B 的新紀錄；A 那份已作廢的草稿仍在、作者仍是 A、內容不變
- **AND** 之後以 B 讀名額 2，只得到 B 自己那一份，內容裡沒有 A 寫的任何作答

#### Scenario: 標記員讀目前作答只回他本人受派的那一份

- **WHEN** 名額 4 指派給標記員 A，A 存了草稿；以同一任務標記員 B 的成員資格讀名額 4 的標記員目前作答
- **THEN** 得到「沒有紀錄」，B 讀不到 A 的作答
- **AND** 以 A 的成員資格讀，得到 A 那份草稿

#### Scenario: 重新啟用不會自動取回作業

- **WHEN** 標記員 A 被停用、名額 2 與名額 3 已退回未指派、名額 2 的草稿已作廢之後，專案負責人重新啟用 A
- **THEN** 回 `200`，A 那一列的 `status` 是 `active`
- **AND** 系統沒有呼叫任何作業的後續處理
- **AND** 名額 2、名額 3 仍沒有受派者；名額 2 那份草稿仍是已作廢；名額 1 仍指派給 A、紀錄仍是已提交
- **AND** 讀 A 那一列的試算，`openAnnotations` 是 `0`

#### Scenario: 已關閉週期的作業不受停用影響

- **WHEN** 標記員 A 在一個已關閉的發布週期裡受派名額 5 並存過草稿，另在未關閉的週期裡受派名額 6（沒有紀錄）；專案負責人停用 A
- **THEN** 名額 5 仍指派給 A，那份草稿仍是草稿；名額 6 沒有受派者
- **AND** 停用前讀 A 那一列的試算，`openAnnotations` 是 `1`（不計名額 5）

#### Scenario: 停用審核員那一列不動他的標記作業

- **WHEN** 使用者 U 在同一個任務同時有審核員與標記員兩列成員資格，標記員那一列在未關閉週期受派一個名額並存過草稿；專案負責人停用 U 的審核員那一列
- **THEN** 回 `200`，審核員那一列是 `disabled`，標記員那一列仍是 `active`
- **AND** 那個名額仍指派給 U 的標記員那一列，那份草稿仍是草稿；讀標記員那一列的試算，`openAnnotations` 是 `1`

#### Scenario: 停用與同一個名額的提交同時發生時已提交的名額保留

- **WHEN** 在 PostgreSQL 上，另一個交易已鎖住標記員 A 受派的名額 2 並寫入一份已提交的紀錄、尚未提交交易，專案負責人此時停用 A，接著那個交易提交
- **THEN** 停用回 `200`；名額 2 仍指派給 A，那份紀錄是已提交；A 的其他未提交名額沒有受派者

#### Scenario: 後續處理失敗時停用不生效

- **WHEN** 停用標記員 A 時，標記員那一側的後續處理已把他未提交的名額退回、草稿作廢，之後同一個動作裡的另一個後續處理失敗
- **THEN** 回 `500 INTERNAL_ERROR`，那一列仍是啟用，任務的 `revision` 沒變
- **AND** A 受派的名額仍指派給他，他的草稿仍是草稿、沒有作廢時間

#### Scenario: 被拒的停用與移除不動任何作業

- **WHEN** 標記員 A 在未關閉週期受派一個名額並存過草稿，依序發出：(1) 未登入停用 A；(2) 以同任務審核員的身分停用 A；(3) 以專案負責人的身分停用另一個任務的成員資格 ID；(4) 以同任務審核員的身分移除 A
- **THEN** 依序回 `401 AUTH_REQUIRED`、`403 PERMISSION_DENIED`、`404 NOT_FOUND`、`403 PERMISSION_DENIED`
- **AND** A 那一列仍是啟用，名額仍指派給 A，草稿仍是草稿

#### Scenario: 確認視窗的未送出作業數讀真實資料

- **WHEN** 標記員 A 在未關閉週期受派三個名額（一個已提交、兩個未提交），同任務的審核員 R 沒有受派任何標記名額；專案負責人讀 A 與 R 的試算
- **THEN** A 的 `openAnnotations` 是 `2`、`pendingReviews` 是 `0`；R 的 `openAnnotations` 是 `0`、`pendingReviews` 是 `0`
- **AND** 回應欄位與 `getTaskMembershipImpact` 原本的形狀相同，沒有多出或少了欄位

#### Scenario: 審核負荷的已指派是推導值

- **WHEN** 以準備好的審核紀錄，某審核員待審 2 個；目前這一輪的兩個試標回合他各送出過 1 個與 2 個審核，上一輪另外送出過 4 個
- **THEN** 他那一列的 `reviewLoad` 是 `pending` 2、`completed` 3、`assigned` 5

#### Scenario: 任務完成後審核負荷仍在

- **WHEN** 以準備好的審核紀錄，某審核員送出過 3 個審核、沒有待審，專案負責人把任務標記完成；另一個任務在等待 IAA 確認時退回草稿
- **THEN** 完成的任務他的 `completed` 仍是 3；退回草稿的任務每位審核員三個數與未指派都是 0

### Requirement: 審核指派區塊恆為唯讀

成員管理的「審核指派」SHALL 顯示唯讀說明、「未指派 {count} 筆」、每位啟用中審核員的已指派、待審、已完成三欄（被勾為仲裁者的有「仲裁」標籤），以及底部依序「爭議池 {count} 項待仲裁」「最終例外池 {count} 項待處置」兩列；MUST NOT 有任何指派或分派按鈕。數字與成員清單的審核負荷同一組；沒有啟用中的審核員時表格一列「還沒有啟用中的審核員。」。審核設定儲存成功後，回到成員管理時審核指派 SHALL 依新的名冊重讀。

來源：規格 03-03 §成員管理 第 26–31 條、§最終例外池；Scenario 03-03-S184、S185、S186、S187、S188（待仲裁與待處置的真實數字由 #1350 驗）；api-contract §getTaskMemberOverview；ui-design §元件樹 `ReviewAssignmentPanel`、W8；clarification Q11。本次修改來源：issue #1327；`annotation-review-assignment` clarification Q6。

#### Scenario: 審核指派區塊恆為唯讀

- **WHEN** 任務有兩位啟用中審核員，標記員送出 3 筆，專案負責人在成員管理查看審核指派
- **THEN** 有兩列，每列有已指派、待審、已完成三欄，待審是 2 與 1、已完成都是 0；「未指派 0 筆」；區塊裡沒有任何按鈕

#### Scenario: 仲裁者有標籤

- **WHEN** 某審核員被勾為仲裁者
- **THEN** 審核指派區塊他那一列有「仲裁」標籤，`reviewAssignments.reviewers` 他那一項 `arbiter` 為 `true`

#### Scenario: 審核指派與成員清單一致

- **WHEN** 承上，專案負責人比對審核指派區塊與成員清單的審核負荷
- **THEN** 每位審核員兩邊的已指派與待審數字相同，而且不是 0

#### Scenario: 改了審核員名冊負荷即時反映

- **WHEN** 專案負責人在設定分頁把仲裁者從 R1 改成 R2 並儲存，再回到成員管理
- **THEN** 審核指派區塊 R2 那一列有「仲裁」標籤、R1 沒有，沒有重新整理瀏覽器

#### Scenario: 爭議池與例外池兩列唯讀

- **WHEN** 專案負責人查看審核指派區塊底部
- **THEN** 依序是「爭議池 0 項待仲裁」與「最終例外池 0 項待處置」，兩列都沒有按鈕

#### Scenario: 沒有啟用中的審核員

- **WHEN** 任務沒有任何啟用中的審核員
- **THEN** 審核指派的表格只有一列「還沒有啟用中的審核員。」，池子兩列仍顯示 0

#### Scenario: 名冊變了之後負荷只在接工作的人身上

- **WHEN** 草稿任務的名冊由 R1 改成 R2 並儲存，發布後標記員送出 2 筆；接著專案負責人停用 R2，再加入 R3
- **THEN** 回到成員管理時負荷依序是：R2 待審 2、R1 是 0；未指派 2；R3 待審 2、未指派 0，都不必重新整理瀏覽器

### Requirement: 成員管理的載入中、載入失敗與沒有未儲存變更

第一次切到成員管理、讀取還沒回來時 SHALL 顯示三張卡片的骨架並播報一次「載入中」；換頁時保留上一頁內容直到新頁回來。讀取失敗（不是失去權限）時只有成員管理的內容區寫「這個分頁載入失敗」「其他分頁仍然可以使用。重試會重新載入整個頁面。」與「重試」，審核指派沒有自己的失敗或重試。讀取遇到失去權限時交給任務詳情的無權限或找不到處理。搜尋關鍵字與邀請欄的內容 MUST NOT 算未儲存變更，離開分頁或關頁籤不問。

來源：規格 03-03 §載入中、空的與載入失敗 第 1、4、5 條；ui-design §畫面狀態「成員管理分頁」、U12；clarification Q8。

#### Scenario: 成員管理載入中顯示骨架

- **WHEN** 第一次切到成員管理，讀取成員管理還沒回來
- **THEN** 內容區有三張卡片的骨架與一個內容為「載入中」的 `role="status"`，沒有任何成員資料

#### Scenario: 載入失敗顯示重試

- **WHEN** 讀取成員管理回 `500`，專案負責人在成員管理分頁按「重試」，下一次讀取成功
- **THEN** 先顯示「這個分頁載入失敗」「其他分頁仍然可以使用。重試會重新載入整個頁面。」與「重試」，標頭與分頁列都在；按下後顯示三張卡片，瀏覽器沒有重新整理

#### Scenario: 填了搜尋與邀請也不問就離開

- **WHEN** 專案負責人在搜尋框輸入 `小明`、邀請欄輸入 `a@example.com`，再切到概覽並關閉這個工作頁籤
- **THEN** 兩次都沒有出現「放棄未儲存的變更？」

#### Scenario: 讀取成員管理時失去權限

- **WHEN** 已經顯示過任務的頁籤切到成員管理時，讀取回 `403 PERMISSION_DENIED`
- **THEN** 內容區換成任務詳情的無權限面板，沒有成員管理的「重試」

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

下列情況 SHALL NOT 寫成員異動的稽核事件：寄出邀請；重寄邀請；邀請滿 7 天過期；移除一筆還沒接受的邀請；在停用或移除的確認視窗按取消；繞過畫面對已經停用的成員再停用一次、對已啟用的再啟用、對已移除的再移除（`404`）；最後一位專案負責人被擋下（`409 TASK_LAST_LEADER`）。

來源：規格 03-03 §成員異動的稽核 第 4 條；Scenario 03-03-S411；clarification P2。

#### Scenario: 不算成員異動的事不寫稽核事件

- **WHEN** 分六種，各做一個操作或等時間過去：(1) 專案負責人寄出邀請；(2) 重寄邀請；(3) 邀請滿 7 天過期，之後讀取成員管理並以那個連結接受一次；(4) 專案負責人移除一筆還沒接受的邀請；(5) 專案負責人按「停用」後在確認視窗取消；(6) 繞過畫面，對已經停用的成員再停用一次
- **THEN** 從資料庫查核，六種都沒有多出成員異動的稽核事件；(6) 回 `200` 與那一列、狀態仍是 `disabled`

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

### Requirement: 成員管理分頁由上而下是加入成員、成員清單與審核指派

專案負責人的成員管理分頁 SHALL 由上而下顯示「加入成員」「目前成員清單」「審核指派」。「加入成員」只有「搜尋平台成員」與「電子郵件邀請」兩個入口，MUST NOT 有可瀏覽全部候選成員的名單。成員清單的表頭見 Scenario；同一人兩個角色各自一列；還沒接受的邀請那一列姓名欄一律顯示受邀的 Email，狀態是「邀請中」或「邀請已過期」，兩種標籤同一種中性樣式；審核負荷只有審核員有值，其餘與沒有值的最後活動寫 `—`。任務角色唯讀，MUST NOT 有改角色的入口。操作欄左「移除」右「停用」或「啟用」；還沒接受的邀請左「移除」右「重寄邀請」。

來源：規格 03-03 §成員管理 第 1、2、12–18、21–23 條、§卡控機制；Scenario 03-03-S161、S168、S172、S173、S175、S176、S177、S324、S403；ui-design §元件樹、§文案；clarification Q11；規格 03-03 §成員管理 第 15、19、29 條、Q111、Q116。

#### Scenario: 加入成員只有兩個入口

- **WHEN** 專案負責人開啟成員管理
- **THEN** 「加入成員」卡片只有「搜尋平台成員」與「電子郵件邀請」兩個入口，畫面上沒有任何候選成員名單

#### Scenario: 成員清單欄位

- **WHEN** 專案負責人在成員管理查看成員清單表頭
- **THEN** 依序是姓名、電子郵件、任務角色、審核負荷、狀態、加入時間、最後活動、操作

#### Scenario: 審核負荷對標記員顯示破折號

- **WHEN** 清單裡有一位標記員與一位審核員
- **THEN** 標記員的審核負荷是 `—`；審核員的審核負荷是「0 筆 · 0 待審」；兩人的最後活動都是 `—`

#### Scenario: 既有成員的角色改不了

- **WHEN** 專案負責人在成員清單找改角色的入口
- **THEN** 任務角色那一欄是文字標籤，整張清單沒有任何可以改角色的選單或按鈕

#### Scenario: 邀請中的人只能重寄或移除

- **WHEN** 清單裡有一位「邀請中」與一位「邀請已過期」的人，介面分中文與英文
- **THEN** 兩人的操作欄左右依序都是「移除」與「重寄邀請」（英文 `Remove` 與 `Resend invite`），沒有「停用」或「啟用」；姓名欄顯示受邀的 Email
- **AND** 狀態依序是「邀請中」「邀請已過期」（英文 `Invited`、`Invitation expired`），標籤的底色、框與字色相同

#### Scenario: 操作欄的順序固定

- **WHEN** 清單裡有一位啟用中的標記員
- **THEN** 他的操作欄依序是「移除」與「停用」

#### Scenario: 同一人兩個角色各一列

- **WHEN** 某人同時被加成本任務的審核員與標記員，專案負責人查看成員清單
- **THEN** 他有兩列，各自有任務角色、狀態與「移除」「停用」

### Requirement: 成員的狀態已經改變時以警告通知

移除、停用、啟用、重寄邀請或停用與移除前的試算收到那一列的 `404 NOT_FOUND` 時，畫面 SHALL 重讀成員清單，並以警告的通知顯示「這位成員的狀態已經改變，清單已更新。」（英文 `This member's status has changed. The list has been refreshed.`），MUST NOT 用錯誤的樣式。

來源：規格 03-03 §邀請的期限與重寄 第 7 條；ui-design §按下「重寄邀請」；invitation-expiry clarification Q17。

#### Scenario: 移除一筆剛被接受的邀請

- **WHEN** 成員清單開著，某人已接受邀請，專案負責人在他那一列按「移除」並確認，平台回 `404 NOT_FOUND`
- **THEN** 出現警告樣式的那一句，清單重讀後他是「啟用」，焦點在清單標題
