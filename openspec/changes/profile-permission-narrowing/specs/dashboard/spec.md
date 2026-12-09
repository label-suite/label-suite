# Spec Delta

## ADDED Requirements

### Requirement: 權限設定關掉建立新任務或檢視任務列表時不顯示卡 A

還沒有任務角色的平台成員，其系統角色的「建立新任務」（`task.create`）或「檢視任務列表」（`task.list.view`）任一格關掉時，行動入口 SHALL 只顯示卡 B「進行資料標記」與卡 C「進行標記審核」，MUST NOT 顯示卡 A「建立標記專案」；副標改成「從兩個行動入口開始，快速達成第一個可交付成果」。兩張卡的內容與按鈕與三張時相同；寬度 768px 以上兩欄均分，767px 以下一欄一張。

來源：規格 02-01 §還沒有任務角色的人看到什麼 第 1、2、9 條、§業務流程 A1、§卡控機制、§邊界情況、Q21、Q22；Ready gate 核可的 artifact（#1004）；Scenario 02-01-S91–S94。

#### Scenario: 建立新任務關掉時不顯示卡 A

- **WHEN** 登入者是平台成員，沒有任何任務角色；權限設定關掉平台成員的 `task.create`，`task.list.view` 仍開著；他進入 `/dashboard/dashboard`
- **THEN** 行動入口只顯示卡 B「進行資料標記」與卡 C「進行標記審核」，沒有卡 A「建立標記專案」，也沒有「開始建立任務」

#### Scenario: 檢視任務列表關掉時不顯示卡 A

- **WHEN** 登入者是平台成員，沒有任何任務角色；權限設定關掉平台成員的 `task.list.view`，`task.create` 仍開著；他進入 `/dashboard/dashboard`
- **THEN** 行動入口只顯示卡 B「進行資料標記」與卡 C「進行標記審核」，沒有卡 A「建立標記專案」

#### Scenario: 只剩兩張卡時副標寫兩個

- **WHEN** 介面語言為繁體中文，沒有任務角色的平台成員進入儀表板，權限設定關掉平台成員的 `task.create`
- **THEN** 區塊標題仍是「開始你的第一個工作流程」，副標是「從兩個行動入口開始，快速達成第一個可交付成果」

#### Scenario: 英文介面只剩兩張卡時的副標

- **WHEN** 介面是英文，沒有任務角色的平台成員進入儀表板，權限設定關掉平台成員的 `task.list.view`
- **THEN** 副標是 `Use these two action entry points to reach your first success quickly.`

#### Scenario: 只剩兩張卡時兩欄均分

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員在寬度 1470px 的視窗進入儀表板
- **THEN** 卡 B 在左、卡 C 在右，位在同一列，兩張卡的寬度相同，合起來占滿行動入口區塊的寬度，沒有留下空欄
- **AND** 兩張卡的標題、說明、三個步驟與按鈕，和三張都顯示時的卡 B、卡 C 相同

#### Scenario: 手機寬度只剩兩張卡時一欄一張

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員在寬度 390px 的視窗進入儀表板
- **THEN** 卡 B 在上、卡 C 在下，各自占滿內容寬度，文件寬度不大於視窗寬度

### Requirement: 儀表板入口權限只回呼叫者自己的兩格

`GET /api/v1/dashboard-entry-access` SHALL 對已登入的平台成員、系統管理員與 Seeder 管理員回 `200`、`Cache-Control: private, no-store`，`data` 恰好是 `canCreateTask` 與 `canViewTaskList` 兩個布林，分別是呼叫者自己的系統角色在「建立新任務」「檢視任務列表」那一格是否開著；這兩格關掉 MUST NOT 讓讀取被拒絕。回應 MUST NOT 含其他格、角色、矩陣版本、任務角色、任務識別碼或標準答案。沒有可通行登入狀態時回 `401 AUTH_REQUIRED`。

來源：本 change `api-contract.md` §getDashboardEntryAccess；規格 02-01 §還沒有任務角色的人看到什麼 第 9 條、Q21；PRD §權限矩陣「02 儀表板」；`AGENTS.md` Hard Rule 6；`clarification.md` 待決 2、T1。

#### Scenario: 入口權限回報自己的兩格

- **WHEN** 矩陣為初始狀態，平台成員送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `200`，`Cache-Control` 為 `private, no-store`，`data` 恰好是 `{"canCreateTask": true, "canViewTaskList": true}`

#### Scenario: 關掉一格後回報為關而不拒絕

- **WHEN** 權限設定關掉平台成員的 `task.list.view`，平台成員送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"canCreateTask": true, "canViewTaskList": false}`

#### Scenario: 管理員讀入口權限

- **WHEN** 權限設定關掉系統管理員（`super_admin`）的 `task.create`，系統管理員與 Seeder 管理員各送出一次 `GET /api/v1/dashboard-entry-access`
- **THEN** 兩次都回覆 `200`，`data` 都恰好是 `{"canCreateTask": false, "canViewTaskList": true}`

#### Scenario: 未登入讀入口權限回 401

- **WHEN** 沒有任何 cookie 的呼叫端送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`

#### Scenario: 標記員讀入口權限的回應不含任何答案

- **WHEN** 被指派為某個任務標記員的平台成員送出 `GET /api/v1/dashboard-entry-access?taskId=<那個任務的識別碼>&role=annotator`
- **THEN** 系統回覆 `200`，`data` 只有 `canCreateTask` 與 `canViewTaskList` 兩個鍵，與不帶 query 時相同
- **AND** 回應 body 序列化後不含 `answer`、`groundTruth`、`isTestItem`、那個任務的識別碼、`version` 或任何權限鍵的名稱

### Requirement: 只有還沒有任務角色的平台成員才讀卡 A 的兩格

儀表板 SHALL 只在系統角色是平台成員、任務角色來源已回答「任何任務都沒有任務角色」時讀 `GET /api/v1/dashboard-entry-access`，每次進入儀表板讀一次；系統管理員，以及任務角色來源還在讀取或讀取失敗時，MUST NOT 送出它。瀏覽器視窗重新取得焦點 MUST NOT 讓它重讀。

來源：本 change `ui-design.md` §資料來源「儀表板行動入口兩格」、`system-design.md` §前端落點 `features/dashboard/`；規格 02-01 §這一頁顯示哪一種版面 第 1、2 條。

#### Scenario: 系統管理員不讀卡 A 的兩格

- **WHEN** 沒有自訂頭像的系統管理員到達 `/dashboard/dashboard`，畫面顯示「平台使用者統計」
- **THEN** 頁面送出的 `/api/v1/` 請求只有 `GET /api/v1/current-session`，沒有 `GET /api/v1/dashboard-entry-access`

#### Scenario: 沒有任務角色的平台成員只讀一次

- **WHEN** 沒有自訂頭像、沒有任務角色的平台成員到達 `/dashboard/dashboard`，看到行動入口卡之後，讓瀏覽器視窗失去焦點再取得焦點
- **THEN** 頁面送出的 `/api/v1/` 請求依序是 `GET /api/v1/current-session` 與 `GET /api/v1/dashboard-entry-access` 各一次，回焦之後沒有再送

#### Scenario: 任務角色還沒讀到時不讀兩格

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色來源還在讀取中
- **THEN** 沒有送出 `GET /api/v1/dashboard-entry-access`，版面區是骨架

### Requirement: 卡 A 的兩格讀不到時顯示錯誤與重試

還沒有任務角色的平台成員讀卡 A 的兩格失敗（連不上、逾時、`5xx`，或不預期的 `403`）時，版面區 SHALL 結束骨架，顯示與任務角色讀取失敗相同的標題「儀表板載入失敗」、說明與「重試」；MUST NOT 改成顯示兩張或三張卡，MUST NOT 結束登入狀態或導向登入頁。按「重試」SHALL 回到骨架並再讀一次。收到 `401` 時依登入狀態處理。

來源：規格 02-01 §這一頁顯示哪一種版面 第 9、13–15 條、§業務流程「讀取任務角色時的載入與失敗」E1 的同一套處理；本 change `ui-design.md` §畫面狀態「儀表板行動入口」的 error 與無權限；本 change `api-contract.md` §getDashboardEntryAccess 錯誤。

#### Scenario: 卡 A 的兩格讀不到時顯示錯誤與重試

- **WHEN** 沒有任務角色的平台成員到達 `/dashboard/dashboard`，`GET /api/v1/dashboard-entry-access` 回覆 `503`
- **THEN** 骨架不在畫面上，版面區顯示「儀表板載入失敗」、「無法載入任務成員資格資料，請稍後再試。」與「重試」，畫面上沒有任何行動入口卡
- **AND** 沒有送出 `DELETE /api/v1/current-session`，網址一直是 `/dashboard/dashboard`

#### Scenario: 重試後讀到兩格就顯示對應的卡

- **WHEN** 上一個 Scenario 的錯誤畫面上，使用者按「重試」，這一次 `GET /api/v1/dashboard-entry-access` 回覆 `{"canCreateTask": true, "canViewTaskList": true}`
- **THEN** 回應之前版面區是骨架；回應之後顯示三張行動入口卡

#### Scenario: 不預期的 403 也當成讀取失敗

- **WHEN** 沒有任務角色的平台成員到達 `/dashboard/dashboard`，`GET /api/v1/dashboard-entry-access` 回覆 `403 PERMISSION_DENIED`
- **THEN** 版面區顯示與讀取失敗相同的「儀表板載入失敗」與「重試」，畫面上沒有無權限畫面，也沒有說明是哪一格

## MODIFIED Requirements

### Requirement: 版面依系統角色與任務角色決定且只有一種

系統管理員 SHALL 拿到全平台版面，版面 MUST NOT 依任務角色決定、也 MUST NOT 等待任務角色的讀取。平台成員 SHALL 依自己在任何任務擁有的任務角色拿到一種版面；一個任務角色都沒有時是還沒有任務角色的版面（行動入口卡，卡 A 顯示與否見「權限設定關掉建立新任務或檢視任務列表時不顯示卡 A」），MUST NOT 是空的任務列表。使用者 MUST NOT 能以網址參數或任何控制項指定版面。

來源：02-01 沒有任務角色的人拿到行動入口；02-01 §這一頁顯示哪一種版面 第 1、2 條與註（場景模式不是產品功能）、§卡控機制「系統管理員進入這一頁」、§邊界情況「平台成員一個任務角色都沒有，權限設定的「建立新任務」與「檢視任務列表」都開著」、§業務流程 A1；PRD §權限矩陣「02 儀表板」。擁有任務角色的三種版面與優先序的驗收不在本次，見 clarification「移出本次的驗收標準」。

#### Scenario: 沒有任務角色的人拿到行動入口

- **WHEN** 平台成員（在任何任務都沒有任務角色，「建立新任務」與「檢視任務列表」兩格都開著）登入後到達 `/dashboard/dashboard`
- **THEN** 頁面顯示區塊標題「開始你的第一個工作流程」與三張行動入口卡，每張卡有標題、說明、3 個步驟與一個按鈕
- **AND** 頁面沒有任務列表、沒有「平台使用者統計」

#### Scenario: 系統管理員不讀任務角色

- **WHEN** 系統管理員到達 `/dashboard/dashboard`，任務角色來源分別處於讀取中與讀取失敗
- **THEN** 兩種情況下頁面都直接顯示「平台使用者統計」區塊
- **AND** 頁面沒有骨架佔位、沒有「儀表板載入失敗」、沒有「開始你的第一個工作流程」

#### Scenario: 網址參數不能指定版面

- **WHEN** 平台成員（沒有任務角色，兩格都開著）開啟 `/dashboard/dashboard?scenario=admin&view=empty`
- **THEN** 頁面與開啟 `/dashboard/dashboard` 時相同，是三張行動入口卡，沒有「平台使用者統計」
- **AND** 畫面上沒有切換版面的控制項

### Requirement: 讀取任務角色時顯示骨架並直接換成版面

平台成員的任務角色還沒讀到，或讀到「沒有任何任務角色」但卡 A 的兩格還沒讀到時，版面區 SHALL 顯示「指標卡加任務列表」佈局的骨架佔位：頁首照常顯示，資料位置是灰色佔位塊，MUST NOT 出現空白頁、沒有樣式的裸畫面或任何一種版面。讀完時 SHALL 直接換成對應的版面，中間 MUST NOT 有空白；骨架與最終版面長得不同時也直接換，MUST NOT 先畫三張卡再縮成兩張，或先畫兩張再長出第三張。

來源：02-01 讀取任務角色時顯示骨架、讀完無縫換成實際內容、骨架與最終版面不同也直接切換；02-01 §這一頁顯示哪一種版面 第 9–12 條、§卡控機制「讀取任務角色還沒回來」、§邊界情況「讀取任務角色很慢」「骨架用的佈局和最後的版面不一樣」；clarification Q1；02-01 §還沒有任務角色的人看到什麼 第 9 條；本 change `ui-design.md` §畫面狀態「儀表板行動入口」loading。

#### Scenario: 讀取任務角色時顯示骨架

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色來源處於讀取中
- **THEN** 頁首照常顯示；版面區有一個標示忙碌、可存取名稱為「載入中」的骨架區域，內含一個有四格指標的佔位區塊與一個有三列的佔位區塊
- **AND** 畫面上沒有三張行動入口卡、沒有「儀表板載入失敗」

#### Scenario: 讀完無縫換成實際內容

- **WHEN** 骨架正在顯示，任務角色來源由讀取中變成完成
- **THEN** 從骨架到版面之間的每一次畫面更新，版面區都是骨架或版面其中之一，沒有一次兩者都不在
- **AND** 換成版面後骨架區域不在畫面上，焦點沒有移動

#### Scenario: 骨架與最終版面不同也直接切換

- **WHEN** 骨架正在顯示，任務角色來源完成，回答是「任何任務都沒有任務角色」，卡 A 的兩格讀回來兩格都開著
- **THEN** 版面區直接換成「開始你的第一個工作流程」與三張行動入口卡，沒有先出現指標卡或任務列表

#### Scenario: 卡 A 的兩格回來之前仍是骨架

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色來源回答「任何任務都沒有任務角色」，`GET /api/v1/dashboard-entry-access` 還沒回應
- **THEN** 版面區仍是標示忙碌、可存取名稱為「載入中」的骨架，畫面上沒有任何行動入口卡
- **AND** 回應 `{"canCreateTask": false, "canViewTaskList": true}` 到了之後，版面區直接換成卡 B、C 兩張，過程中沒有出現過卡 A

### Requirement: 還沒有任務角色的人看到三張行動入口卡

「建立新任務」與「檢視任務列表」兩格都開著時，還沒有任務角色的版面 SHALL 依序顯示區塊標題「開始你的第一個工作流程」、副標「從三個行動入口開始，快速達成第一個可交付成果」與卡 A、B、C 三張行動入口卡；每張卡有標題、說明、三個依序排列的步驟（各有名稱與說明）與一個行動按鈕，文字見 Scenario。卡 B 的說明、第 3 步名稱與第 3 步說明用「送出」。切換語言時這些文字 SHALL 一起換。任一格關掉時的呈現見「權限設定關掉建立新任務或檢視任務列表時不顯示卡 A」。

來源：02-01 沒有任務角色的人拿到行動入口、行動入口卡文案與步驟、行動入口卡切換語言；02-01 §還沒有任務角色的人看到什麼 第 1–5、9 條、§已確認決議 Q16、Q21；clarification Q12（卡 B 用「送出」，取代 Q6、Q10 與 Issue #722 維護者 2026-11-28 對卡 B 用「提交」的決定）。

#### Scenario: 行動入口卡文案與步驟

- **WHEN** 介面語言為繁體中文，平台成員（沒有任務角色，兩格都開著）檢視三張行動入口卡
- **THEN** 卡 A 標題「建立標記專案」、說明「上傳資料、設定標籤規則、指派團隊成員。」、三步依序「建立任務」「上傳資料」「指派人員」、按鈕「開始建立任務」
- **AND** 卡 B 標題「進行資料標記」、說明「查看待辦任務，完成資料標記並送出結果。」、三步依序「開啟任務」「進行標記」「送出標記」、第 3 步說明「自我檢查標記一致性，送出標記結果」、按鈕「開始標記」
- **AND** 卡 C 標題「進行標記審核」、說明「逐標記員獨立審核，直接修正結果，歧異交付仲裁。」、三步依序「審核標記」「修正或仲裁」「完成審核」、按鈕「開始審核」
- **AND** 每張卡的三個步驟是一個有三個項目的有序清單

#### Scenario: 行動入口卡切換語言

- **WHEN** 上一個 Scenario 的畫面上，使用者從側欄把語言切換為英文
- **THEN** 不重新載入頁面，區塊標題變成「Start Your First Workflow」，副標變成「Use these three action entry points to reach your first success quickly.」
- **AND** 三張卡的標題依序是「Create Labeling Project」「Conduct Data Labeling」「Conduct Labeling Review」，按鈕依序是「Start Creating Task」「Start Annotating」「Start Reviewing」
- **AND** 三步名稱依序是「Create Task」「Upload Data」「Assign Team」、「Open Task」「Annotate」「Submit Annotation」、「Review Annotations」「Correct or Arbitrate」「Complete Review」，三張卡的說明也都沒有中文字

### Requirement: 行動入口卡的按鈕連到各模組入口頁且不經側欄擋下

畫面上的每一個行動按鈕 SHALL 是導覽連結，去處見 Scenario；連結 MUST NOT 帶任務、任務類型、輸出類型或答案相關的值，顯示中的卡的按鈕不停用、不隱藏（卡 A 整張不顯示時沒有它的按鈕）。從這些按鈕離開 MUST NOT 經過側欄的擋下判斷，所以不會出現擋下說明。

來源：02-01 三張卡的按鈕都走到模組入口頁、07-01 從儀表板行動入口卡進入不被擋下（兩條都是本次部分：連結去處與不出現擋下說明；實際到達入口頁移交，見 clarification「移出本次的驗收標準」）；02-01 §還沒有任務角色的人看到什麼 第 3、7、8 條；`02-dashboard/index.mdx` §Logic Flow 分段一 第 4–6 條；07-01 §進入模組的條件 第 4 條、Q13；04-01 §路由上下文與回退 第 1、11 條；clarification Q3；02-01 §還沒有任務角色的人看到什麼 第 9 條、Q21。

#### Scenario: 三張卡的按鈕都走到模組入口頁

- **WHEN** 平台成員（沒有任務角色，兩格都開著）檢視三張行動入口卡的按鈕
- **THEN** 三個按鈕都是連結，`href` 依序為 `/task-management/task-list`、`/annotation/annotation-list?entry=nav&role=annotator`、`/annotation/annotation-list?entry=nav&role=reviewer`，沒有一個是停用的
- **AND** 三個 `href` 都不含 `task`、`task_id`、`task_type`、`output_type`、`view` 參數

#### Scenario: 從儀表板行動入口卡進入不被擋下

- **WHEN** 平台成員（沒有任務角色）在 `/dashboard/dashboard` 一般點擊卡 B 的「開始標記」，接著再回到 `/dashboard/dashboard` 點卡 C 的「開始審核」
- **THEN** 每次點擊後瀏覽器前往的第一個網址是該卡連結的 `href`，不是 `/dashboard/dashboard`
- **AND** 兩次點擊之後，畫面上都沒有出現「你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。」

#### Scenario: 只剩兩張卡時按鈕的去處不變

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員檢視行動入口卡的按鈕
- **THEN** 畫面上恰有兩個行動連結「開始標記」「開始審核」，`href` 依序為 `/annotation/annotation-list?entry=nav&role=annotator` 與 `/annotation/annotation-list?entry=nav&role=reviewer`
- **AND** 畫面上沒有「開始建立任務」，也沒有指向 `/task-management/task-list` 的行動連結

### Requirement: 儀表板碰不到標準答案與測試集

儀表板能接觸到的一切——頁首、行動入口卡、平台使用者統計、骨架、錯誤畫面、擋下說明、頁面送出的請求與收到的回應，以及卡片連結交給下一頁的網址——MUST NOT 含標準答案、參考答案、測試集標記或任何任務、資料集、項目的資料。頁面用於判斷身分的後端查詢 SHALL 只有讀取目前登入者自己身分的那一個（不含收到 `401 AUTH_REQUIRED` 時為延續登入狀態送出的那一次請求）。還沒有任務角色的平台成員另讀一次 `GET /api/v1/dashboard-entry-access`，回應只有兩個布林，同樣受上面的限制。只有桌面展開使用者區且本人有圖片時，外殼另可讀該版本的私有圖片；首頁不查個人資料。

來源：01-04「上傳頭像後側欄立刻更新」、07-01 §不同螢幕寬度的呈現、02-01 儀表板不出現標準答案（本次部分：頁首、行動入口卡、區塊 A、骨架、錯誤畫面與它們的請求；任務列移交）；02-01 §這一頁看不到標準答案 第 1–3 條、§卡控機制「這一頁要用的資料」；`AGENTS.md` Hard Rule 6；PRD §權限矩陣 附註；`api-contract.md` §getCurrentSession；02-01 §還沒有任務角色的人看到什麼 第 9 條；本 change `api-contract.md` §getDashboardEntryAccess。

#### Scenario: 儀表板不出現標準答案

- **WHEN** 記錄平台成員（沒有任務角色）與系統管理員各自開啟 `/dashboard/dashboard` 期間頁面送出的所有後端請求與回應、頁面上的文字與每個連結的 `href`
- **THEN** 身分查詢只有 `GET /api/v1/current-session`（這個請求數不含 `frontend-api-client` 在收到 `401 AUTH_REQUIRED` 時送出的那一次延續請求 `POST /api/v1/session-refreshes`），它的 `data` 恰好是 `{"user": {"id", "name", "email", "role", "avatarUrl"}}` 五欄，沒有任何任務、資料集或項目的欄位
- **AND** 平台成員另外只有一次 `GET /api/v1/dashboard-entry-access`，它的 `data` 恰好是 `canCreateTask` 與 `canViewTaskList` 兩個布林；系統管理員沒有這一次
- **AND** 回應（含入口權限讀取的回應）、頁面文字與連結中都沒有名稱含 `answer`、`groundTruth`、`ground_truth`、`gold`、`isTest`、`is_test` 的欄位或參數，也沒有任何任務或資料集的識別碼

#### Scenario: 骨架與錯誤畫面不帶任何資料

- **WHEN** 平台成員分別在任務角色來源讀取中與讀取失敗時檢視 `/dashboard/dashboard`
- **THEN** 骨架只有灰色佔位塊與「載入中」，錯誤畫面只有固定的標題、說明與「重試」；兩者都沒有任務名稱、任務數或任何後端訊息

#### Scenario: 首頁只在顯示本人自訂頭像時讀圖片

- **WHEN** 同一個有自訂圖的帳號分別以展開側欄、收合側欄與手機寬度開啟儀表板，另以沒有自訂圖的帳號開啟展開側欄的儀表板；兩個帳號都是沒有任務角色的平台成員
- **THEN** 只有第一種在本人身分查詢之外讀取一次該身分提供的版本圖檔；四種都另有一次 `GET /api/v1/dashboard-entry-access`，這幾個請求完成的先後不拘。四種均未查個人設定或新增任務、資料集、項目、答案的資料請求；圖檔回應只有本人已提交的位元組。
